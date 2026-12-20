import { zonedTimeToUtc } from '@salon/shared';
import { type EngineInput, type EngineStaff, findSlots } from './availability-engine.js';

const TZ = 'Asia/Colombo';
const DAY = '2026-12-21';
/** Local wall time on DAY ("09:30") → instant. */
const at = (hhmm: string, date = DAY, tz = TZ) => {
  const [h, m] = hhmm.split(':').map(Number) as [number, number];
  return zonedTimeToUtc(date, h * 60 + m, tz);
};
const span = (from: string, to: string) => ({ start: at(from), end: at(to) });
const local = (d: Date) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(d);

const person = (id: string, overrides: Partial<EngineStaff> = {}): EngineStaff => ({
  id,
  serviceIds: new Set(),
  working: [span('09:00', '18:00')],
  busy: [],
  ...overrides,
});

const base = (overrides: Partial<EngineInput> = {}): EngineInput => ({
  open: [span('09:00', '18:00')],
  staff: [person('nimali')],
  resources: [],
  items: [{ serviceId: 'cut', durationMinutes: 60, employeeId: null, resourceIds: [] }],
  stepMinutes: 15,
  ...overrides,
});

describe('availability engine', () => {
  it('offers every 15-minute start that fits in the day, in local time', () => {
    const slots = findSlots(base());
    expect(local(slots[0]!.start)).toBe('09:00');
    expect(local(slots.at(-1)!.start)).toBe('17:00');
    expect(slots).toHaveLength(33);
    // Colombo is UTC+05:30: 09:00 local is 03:30Z.
    expect(slots[0]!.start.toISOString()).toBe('2026-12-21T03:30:00.000Z');
  });

  it('skips times when the employee is booked, and allows back-to-back', () => {
    const slots = findSlots(
      base({ staff: [person('nimali', { busy: [span('10:00', '11:00')] })] }),
    );
    const starts = slots.map((s) => local(s.start));
    expect(starts).toContain('09:00'); // ends 10:00, touching the booking
    expect(starts).not.toContain('09:15');
    expect(starts).not.toContain('10:30');
    expect(starts).toContain('11:00');
  });

  it('respects shifts and leave (working time) as well as opening hours', () => {
    const slots = findSlots(
      base({ staff: [person('nimali', { working: [span('13:00', '15:00')] })] }),
    );
    expect(slots.map((s) => local(s.start))).toEqual(['13:00', '13:15', '13:30', '13:45', '14:00']);
    expect(findSlots(base({ open: [] }))).toEqual([]); // closed day
  });

  it('only offers people who perform the service', () => {
    const slots = findSlots(
      base({ staff: [person('kasun', { serviceIds: new Set(['beard']) }), person('nimali')] }),
    );
    expect(new Set(slots.map((s) => s.items[0]!.employeeId))).toEqual(new Set(['nimali']));
  });

  it('books a requested employee only', () => {
    const slots = findSlots(
      base({
        staff: [person('nimali', { busy: [span('09:00', '12:00')] }), person('kasun')],
        items: [{ serviceId: 'cut', durationMinutes: 60, employeeId: 'nimali', resourceIds: [] }],
      }),
    );
    expect(local(slots[0]!.start)).toBe('12:00');
    expect(slots.every((s) => s.items[0]!.employeeId === 'nimali')).toBe(true);
  });

  it('chains services back to back, keeping one stylist when possible', () => {
    const slots = findSlots(
      base({
        staff: [person('kasun'), person('nimali')],
        items: [
          { serviceId: 'wash', durationMinutes: 15, employeeId: null, resourceIds: [] },
          { serviceId: 'cut', durationMinutes: 45, employeeId: null, resourceIds: [] },
        ],
      }),
    );
    const first = slots[0]!;
    expect(
      first.items.map((i) => [i.serviceId, local(i.start), local(i.end), i.employeeId]),
    ).toEqual([
      ['wash', '09:00', '09:15', 'kasun'],
      ['cut', '09:15', '10:00', 'kasun'],
    ]);
  });

  it('hands over to a second employee when the first is busy (multi-staff booking)', () => {
    const slots = findSlots(
      base({
        staff: [person('kasun', { busy: [span('09:30', '18:00')] }), person('nimali')],
        items: [
          { serviceId: 'colour', durationMinutes: 30, employeeId: 'kasun', resourceIds: [] },
          { serviceId: 'cut', durationMinutes: 30, employeeId: null, resourceIds: [] },
        ],
      }),
    );
    expect(slots[0]!.items.map((i) => i.employeeId)).toEqual(['kasun', 'nimali']);
    expect(local(slots[0]!.start)).toBe('09:00');
  });

  it('needs a free resource when the service uses one', () => {
    const input = base({
      staff: [person('nimali'), person('kasun')],
      resources: [
        { id: 'room-1', busy: [span('09:00', '12:00')] },
        { id: 'room-2', busy: [span('09:00', '10:00')] },
      ],
      items: [
        {
          serviceId: 'facial',
          durationMinutes: 60,
          employeeId: null,
          resourceIds: ['room-1', 'room-2'],
        },
      ],
    });
    const slots = findSlots(input);
    expect(local(slots[0]!.start)).toBe('10:00');
    expect(slots[0]!.items[0]!.resourceId).toBe('room-2');
    const noon = slots.find((s) => local(s.start) === '12:00')!;
    expect(noon.items[0]!.resourceId).toBe('room-1');
  });

  it('does not offer times in the past', () => {
    const slots = findSlots(base({ notBefore: at('16:20') }));
    expect(slots.map((s) => local(s.start))).toEqual(['16:30', '16:45', '17:00']);
  });

  it('keeps wall-clock hours on a daylight-saving day', () => {
    const london = (hhmm: string) => at(hhmm, '2026-03-29', 'Europe/London');
    const slots = findSlots(
      base({
        open: [{ start: london('09:00'), end: london('11:00') }],
        staff: [person('a', { working: [{ start: london('09:00'), end: london('11:00') }] })],
      }),
    );
    expect(slots[0]!.start.toISOString()).toBe('2026-03-29T08:00:00.000Z');
    expect(slots).toHaveLength(5);
  });
});
