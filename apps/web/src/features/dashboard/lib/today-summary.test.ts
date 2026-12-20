import type {
  Appointment,
  AppointmentStatus,
  CalendarEmployee,
  CalendarResponse,
} from '@salon/shared';
import { describe, expect, it } from 'vitest';
import { summariseToday } from './today-summary';

const TODAY = '2027-01-04';
// Wall-clock time in Colombo (+05:30) on TODAY, as an ISO instant.
const at = (hh: number, mm = 0) =>
  new Date(Date.UTC(2027, 0, 4, hh, mm) - 5.5 * 3_600_000).toISOString();

let seq = 0;
function appointment(status: AppointmentStatus, start: number, total = '1000.00'): Appointment {
  seq += 1;
  return {
    id: `a${seq}`,
    status,
    startsAt: at(start),
    endsAt: at(start + 1),
    total,
    lines: [],
  } as unknown as Appointment;
}

function employee(working: [number, number][]): CalendarEmployee {
  return {
    working: working.map(([s, e]) => ({ startsAt: at(s), endsAt: at(e) })),
  } as CalendarEmployee;
}

function calendar(partial: Partial<CalendarResponse>): CalendarResponse {
  return {
    branchId: 'b',
    timezone: 'Asia/Colombo',
    from: TODAY,
    to: TODAY,
    businessHours: [],
    closures: [],
    employees: [],
    appointments: [],
    ...partial,
  };
}

describe('summariseToday', () => {
  it('counts the day without cancellations and no-shows', () => {
    const s = summariseToday(
      [
        {
          calendar: calendar({
            appointments: [
              appointment('COMPLETED', 9),
              appointment('IN_SERVICE', 11),
              appointment('CHECKED_IN', 11),
              appointment('BOOKED', 14),
              appointment('CONFIRMED', 15),
              appointment('CANCELLED', 16),
              appointment('NO_SHOW', 10),
            ],
          }),
          today: TODAY,
        },
      ],
      new Date(at(11, 15)),
    );
    expect(s).toMatchObject({ booked: 5, completed: 1, inSalon: 2, toCome: 2, dropped: 2 });
  });

  it('adds booked value in cents, leaving dropped appointments out', () => {
    const s = summariseToday(
      [
        {
          calendar: calendar({
            appointments: [
              appointment('BOOKED', 9, '0.10'),
              appointment('COMPLETED', 10, '0.20'),
              appointment('CANCELLED', 11, '5000.00'),
            ],
          }),
          today: TODAY,
        },
      ],
      new Date(at(9)),
    );
    expect(s.bookedValue).toBe(0.3);
  });

  it('lists clients in the salon first, then the rest by start time', () => {
    const later = appointment('BOOKED', 15);
    const sooner = appointment('CONFIRMED', 12);
    const inChair = appointment('IN_SERVICE', 11);
    const s = summariseToday(
      [
        {
          calendar: calendar({
            appointments: [later, appointment('COMPLETED', 9), sooner, inChair],
          }),
          today: TODAY,
        },
      ],
      new Date(at(11, 30)),
    );
    expect(s.schedule.map((a) => a.id)).toEqual([inChair.id, sooner.id, later.id]);
  });

  it('tells rostered staff from those on shift now, split shifts included', () => {
    const s = summariseToday(
      [
        {
          calendar: calendar({
            employees: [
              employee([[9, 18]]),
              employee([
                [9, 13],
                [14, 19],
              ]),
              employee([[15, 19]]),
              employee([]),
            ],
          }),
          today: TODAY,
        },
      ],
      new Date(at(13, 30)),
    );
    expect(s.rostered).toBe(3);
    expect(s.onShiftNow).toBe(1);
  });

  it('treats a shift end as off shift', () => {
    const s = summariseToday(
      [{ calendar: calendar({ employees: [employee([[9, 13]])] }), today: TODAY }],
      new Date(at(13)),
    );
    expect(s.onShiftNow).toBe(0);
  });

  it('adds branches together and lists their schedules as one day', () => {
    const colombo = appointment('BOOKED', 14, '2000.00');
    const kandy = appointment('CONFIRMED', 12, '3000.00');
    const s = summariseToday(
      [
        {
          calendar: calendar({ appointments: [colombo], employees: [employee([[9, 18]])] }),
          today: TODAY,
        },
        {
          calendar: calendar({ appointments: [kandy], employees: [employee([[13, 18]])] }),
          today: TODAY,
        },
      ],
      new Date(at(10)),
    );
    expect(s).toMatchObject({ booked: 2, bookedValue: 5000, rostered: 2, onShiftNow: 1 });
    expect(s.schedule.map((a) => a.id)).toEqual([kandy.id, colombo.id]);
  });

  it('is closed only when every branch in view is closed', () => {
    const closed = { calendar: calendar({ closures: [TODAY] }), today: TODAY };
    const open = { calendar: calendar({}), today: TODAY };
    const now = new Date(at(10));
    expect(summariseToday([closed], now).closed).toBe(true);
    expect(summariseToday([closed, open], now).closed).toBe(false);
    expect(summariseToday([], now).closed).toBe(false);
  });
});
