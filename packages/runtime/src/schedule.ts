/**
 * A cron schedule in UTC, already read by pickle when it checked the shape file, so the runtime
 * never parses cron. Each list holds the values its field allows; an empty list allows any value.
 * Weekdays run from 0 (Sunday) to 6. When both days and weekdays are restricted, a day that
 * matches either counts, as in classic cron.
 */
export interface Schedule {
  readonly text: string;
  readonly seconds: readonly number[];
  readonly minutes: readonly number[];
  readonly hours: readonly number[];
  readonly days: readonly number[];
  readonly months: readonly number[];
  readonly weekdays: readonly number[];
}

const DAY = 86_400_000;
/** Far enough to find a 29 February that falls in a listed month, past the century years that skip one. */
const SEARCH_DAYS = 366 * 9;

function allows(values: readonly number[], value: number): boolean {
  return values.length === 0 || values.includes(value);
}

function dayAllowed(schedule: Schedule, date: Date): boolean {
  if (!allows(schedule.months, date.getUTCMonth() + 1)) {
    return false;
  }
  const byDay = schedule.days.includes(date.getUTCDate());
  const byWeekday = schedule.weekdays.includes(date.getUTCDay());
  if (schedule.days.length > 0 && schedule.weekdays.length > 0) {
    return byDay || byWeekday;
  }
  return allows(schedule.days, date.getUTCDate()) && allows(schedule.weekdays, date.getUTCDay());
}

function range(values: readonly number[], least: number, most: number): readonly number[] {
  return values.length > 0 ? [...values].sort((a, b) => a - b) : Array.from({ length: most - least + 1 }, (_, i) => least + i);
}

/**
 * The first whole second after `after` (milliseconds since the epoch) that the schedule allows, in
 * milliseconds; undefined when no second in the next nine years is allowed.
 */
export function nextSlot(schedule: Schedule, after: number): number | undefined {
  const start = Math.floor(after / 1000) * 1000 + 1000;
  const firstDay = Math.floor(start / DAY) * DAY;
  const hours = range(schedule.hours, 0, 23);
  const minutes = range(schedule.minutes, 0, 59);
  const seconds = range(schedule.seconds, 0, 59);
  for (let day = firstDay; day < firstDay + SEARCH_DAYS * DAY; day += DAY) {
    if (!dayAllowed(schedule, new Date(day))) {
      continue;
    }
    for (const hour of hours) {
      for (const minute of minutes) {
        for (const second of seconds) {
          const at = day + ((hour * 60 + minute) * 60 + second) * 1000;
          if (at >= start) {
            return at;
          }
        }
      }
    }
  }
  return undefined;
}
