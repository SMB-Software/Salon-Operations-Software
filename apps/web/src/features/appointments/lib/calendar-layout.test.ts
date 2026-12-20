import type { Appointment, AppointmentLine } from '@salon/shared';
import { describe, expect, it } from 'vitest';
import {
  dayWindow,
  dropStart,
  layoutColumn,
  minuteAt,
  minutesOnDate,
  PX_PER_MINUTE,
  snap,
} from './calendar-layout';

const TZ = 'Asia/Colombo';
const DATE = '2027-01-04'; // a Monday
// 09:00 in Colombo (+05:30) is 03:30 UTC.
const at = (hh: number, mm = 0) =>
  new Date(Date.UTC(2027, 0, 4, hh, mm) - 5.5 * 3_600_000).toISOString();

function line(
  id: string,
  start: string,
  end: string,
): { appointment: Appointment; line: AppointmentLine } {
  const l: AppointmentLine = {
    id,
    serviceId: 's',
    serviceName: 'Cut',
    employeeId: 'e',
    employeeName: 'Nimal',
    resourceId: null,
    resourceName: null,
    startsAt: start,
    endsAt: end,
    price: '1000.00',
  };
  return { appointment: { id: `a-${id}`, lines: [l] } as Appointment, line: l };
}

describe('calendar layout', () => {
  it('shows the opening hours of the weekday, in whole hours', () => {
    const hours = [{ weekday: 1, openMinute: 9 * 60 + 30, closeMinute: 18 * 60 + 15 }];
    expect(dayWindow(DATE, TZ, hours, [])).toEqual({ startMinute: 540, endMinute: 19 * 60 });
  });

  it('defaults to 08:00–20:00 and widens to bookings outside the hours', () => {
    expect(dayWindow(DATE, TZ, [], [])).toEqual({ startMinute: 480, endMinute: 1200 });
    const late = { startsAt: at(20, 30), endsAt: at(21, 15) };
    expect(dayWindow(DATE, TZ, [], [late]).endMinute).toBe(22 * 60);
  });

  it('clips a range to the local day', () => {
    expect(minutesOnDate({ startsAt: at(23), endsAt: at(25) }, DATE, TZ)).toEqual({
      start: 23 * 60,
      end: 24 * 60,
    });
    expect(minutesOnDate({ startsAt: at(25), endsAt: at(26) }, DATE, TZ)).toBeNull();
  });

  it('places lines by time and splits overlapping ones into lanes', () => {
    const window = { startMinute: 480, endMinute: 1200 };
    const placed = layoutColumn(
      [line('a', at(9), at(10)), line('b', at(9, 30), at(10, 30)), line('c', at(11), at(11, 30))],
      DATE,
      TZ,
      window,
    );
    const byId = Object.fromEntries(placed.map((p) => [p.line.id, p]));
    expect(byId.a).toMatchObject({
      top: 60 * PX_PER_MINUTE,
      height: 60 * PX_PER_MINUTE,
      lane: 0,
      lanes: 2,
    });
    expect(byId.b).toMatchObject({ lane: 1, lanes: 2 });
    expect(byId.c).toMatchObject({ lane: 0, lanes: 1 });
  });

  it('snaps pointer positions and drops to the quarter hour within the day', () => {
    const window = { startMinute: 480, endMinute: 1200 };
    expect(snap(547)).toBe(540);
    expect(snap(553)).toBe(555);
    expect(minuteAt(100 * PX_PER_MINUTE, window)).toBe(480 + 105);
    expect(minuteAt(-50, window)).toBe(480);
    // Grabbed 20 minutes into a 10:00 block and dropped at 11:07 → starts 10:45.
    expect(dropStart(600, 620, 667, window)).toBe(645);
    expect(dropStart(600, 600, 2000, window)).toBe(1200 - 15);
  });
});
