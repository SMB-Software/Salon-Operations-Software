import { TtlCache } from './ttl-cache.js';

describe('TtlCache', () => {
  it('expires entries after the TTL', () => {
    let now = 1_000;
    const cache = new TtlCache<string>(100, 10, () => now);
    cache.set('a', 'x');
    expect(cache.get('a')).toBe('x');
    now += 100;
    expect(cache.get('a')).toBeUndefined();
  });

  it('caches nothing with a TTL of 0', () => {
    const cache = new TtlCache<string>(0);
    cache.set('a', 'x');
    expect(cache.get('a')).toBeUndefined();
  });

  it('evicts the oldest entry at capacity', () => {
    const cache = new TtlCache<number>(1_000, 2);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('c', 3);
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('c')).toBe(3);
  });

  it('deletes by prefix', () => {
    const cache = new TtlCache<number>(1_000);
    cache.set('t1:u1', 1);
    cache.set('t1:u2', 2);
    cache.set('t2:u1', 3);
    cache.deleteByPrefix('t1:');
    expect([cache.get('t1:u1'), cache.get('t1:u2'), cache.get('t2:u1')]).toEqual([
      undefined,
      undefined,
      3,
    ]);
  });

  it('loads once and serves from cache', async () => {
    const cache = new TtlCache<string | null>(1_000);
    const load = vi.fn(() => Promise.resolve(null));
    expect(await cache.getOrLoad('k', load)).toBeNull();
    expect(await cache.getOrLoad('k', load)).toBeNull();
    expect(load).toHaveBeenCalledTimes(1);
  });
});
