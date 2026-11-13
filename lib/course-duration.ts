// A course's length as head office states it: a number and its unit ("3 months", "45 days", "120 hours", "8 weeks").
// The certificate and the verify page print it as it is; the class schedule on the registration form works in weeks.

export const DURATION_UNITS = ['months', 'weeks', 'days', 'hours'] as const
export type DurationUnit = (typeof DURATION_UNITS)[number]

/** Class hours in a week: 6 class days (Monday to Saturday) of 2 hours. */
export const HOURS_PER_WEEK = 12

export const isDurationUnit = (u: unknown): u is DurationUnit => typeof u === 'string' && (DURATION_UNITS as readonly string[]).includes(u)

/** The length in weeks (rounded up), for the schedule: 120 hours = 10 weeks, 45 days = 7 weeks, 3 months = 13 weeks. */
export function weeksOf(value: number, unit: DurationUnit): number {
  if (unit === 'hours') return Math.max(1, Math.ceil(value / HOURS_PER_WEEK))
  if (unit === 'days') return Math.max(1, Math.ceil(value / 7))
  if (unit === 'months') return Math.max(1, Math.round(value * 4.345))
  return value
}

/** The whole course in class hours: the hours as stated, else the weeks at 12 hours a week. */
export function courseHoursOf(c: { durationValue?: number | null; durationUnit?: string | null; durationWeeks?: number | null }): number {
  if (c.durationValue && c.durationUnit === 'hours') return c.durationValue
  return (c.durationWeeks ?? 0) * HOURS_PER_WEEK
}

/** "3 months", "1 month", "45 days", "120 hours"; null when not set. */
export function durationLabel(value: number | null | undefined, unit: string | null | undefined): string | null {
  if (!value || !isDurationUnit(unit)) return null
  return `${value} ${value === 1 ? unit.slice(0, -1) : unit}`
}

/** What a course list shows: the stated length, else the weeks kept from before. */
export const courseDurationText = (c: { durationValue?: number | null; durationUnit?: string | null; durationWeeks?: number | null }) =>
  durationLabel(c.durationValue, c.durationUnit) ?? (c.durationWeeks ? `${c.durationWeeks} week${c.durationWeeks === 1 ? '' : 's'}` : null)
