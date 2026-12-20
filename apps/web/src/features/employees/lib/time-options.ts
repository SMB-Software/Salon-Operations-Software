import { minutesToTime } from '@salon/shared';

/** Times of day in 15-minute steps, 00:00 to 24:00, as select options. */
export const TIME_OPTIONS: { value: number; label: string }[] = Array.from(
  { length: 24 * 4 + 1 },
  (_, i) => ({ value: i * 15, label: minutesToTime(i * 15) }),
);

export const WEEKDAYS: { value: number; short: string; long: string }[] = [
  { value: 1, short: 'Mon', long: 'Monday' },
  { value: 2, short: 'Tue', long: 'Tuesday' },
  { value: 3, short: 'Wed', long: 'Wednesday' },
  { value: 4, short: 'Thu', long: 'Thursday' },
  { value: 5, short: 'Fri', long: 'Friday' },
  { value: 6, short: 'Sat', long: 'Saturday' },
  { value: 7, short: 'Sun', long: 'Sunday' },
];
