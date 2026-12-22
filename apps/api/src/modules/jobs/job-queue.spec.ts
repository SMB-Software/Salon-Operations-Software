import { JOB_ATTEMPTS, LocalJobQueue, PermanentJobError, safeJobId } from './job-queue.js';

describe('LocalJobQueue (manual driver)', () => {
  it('runs jobs only when drained, deduplicating by job id', async () => {
    const queue = new LocalJobQueue(false);
    const seen: unknown[] = [];
    queue.handle('greet', (data) => {
      seen.push(data.who);
      return Promise.resolve();
    });
    await queue.add('greet', { who: 'a' }, { jobId: 'greet:a' });
    await queue.add('greet', { who: 'a-again' }, { jobId: 'greet:a' });
    await queue.add('greet', { who: 'b' });
    expect(seen).toEqual([]);
    expect(queue.size).toBe(2);
    expect(await queue.drain()).toBe(2);
    expect(seen).toEqual(['a', 'b']);
  });

  it('holds delayed jobs until they are due', async () => {
    const queue = new LocalJobQueue(false);
    const seen: string[] = [];
    queue.handle('later', () => {
      seen.push('ran');
      return Promise.resolve();
    });
    await queue.add('later', {}, { delayMs: 60_000 });
    expect(await queue.drain()).toBe(0);
    expect(await queue.drain({ ignoreDelays: true })).toBe(1);
    expect(seen).toEqual(['ran']);
  });

  it('retries failures with backoff, then gives up', async () => {
    const queue = new LocalJobQueue(false);
    let calls = 0;
    queue.handle('flaky', () => {
      calls++;
      return Promise.reject(new Error('down'));
    });
    await queue.add('flaky', {});
    await queue.drain({ ignoreDelays: true });
    expect(calls).toBe(JOB_ATTEMPTS);
    expect(queue.failed).toHaveLength(1);
  });

  it('does not retry permanent failures', async () => {
    const queue = new LocalJobQueue(false);
    let calls = 0;
    queue.handle('broken', () => {
      calls++;
      return Promise.reject(new PermanentJobError('bad data'));
    });
    await queue.add('broken', {});
    await queue.drain({ ignoreDelays: true });
    expect(calls).toBe(1);
    expect(queue.failed[0]?.error).toBe('bad data');
  });

  it('runs jobs that jobs add, in the same drain', async () => {
    const queue = new LocalJobQueue(false);
    const order: string[] = [];
    queue.handle('first', async () => {
      order.push('first');
      await queue.add('second', {});
    });
    queue.handle('second', () => {
      order.push('second');
      return Promise.resolve();
    });
    await queue.add('first', {});
    await queue.drain();
    expect(order).toEqual(['first', 'second']);
  });

  it('keeps job ids free of the Redis key separator', () => {
    expect(safeJobId('outbox:abc:notifications')).toBe('outbox_abc_notifications');
  });
});
