'use client'
// Under every course dropdown: the picked course's duration and fee in small text (from Courses), so whoever picks it
// sees what they are offering. One place for it: CourseHint for a dropdown the form already controls, CourseSelect
// for a plain one (it keeps track of the pick itself and still posts `name` with the form).
import { useState } from 'react'

export type CourseLite = { id: string; title: string; baseFee: number; durationWeeks?: number | null; durationValue?: number | null; durationUnit?: string | null }

const UNIT: Record<string, [string, string]> = { hours: ['hour', 'hours'], days: ['day', 'days'], weeks: ['week', 'weeks'], months: ['month', 'months'] }

/** "3 months", "45 days"… as head office set it; else the length in weeks; '' when the course has none. */
export function courseDuration(c: Pick<CourseLite, 'durationValue' | 'durationUnit' | 'durationWeeks'>): string {
  if (c.durationValue && c.durationUnit && UNIT[c.durationUnit]) return `${c.durationValue} ${UNIT[c.durationUnit][c.durationValue === 1 ? 0 : 1]}`
  if (c.durationWeeks) return `${c.durationWeeks} ${c.durationWeeks === 1 ? 'week' : 'weeks'}`
  return ''
}

/** The course fee, paise -> ₹ (Indian grouping). */
export const courseFee = (paise: number) => `₹${Math.round(paise / 100).toLocaleString('en-IN')}`

/** The small line under a course dropdown: "Duration 3 months · Fee ₹25,000". Nothing until a course is picked. */
export function CourseHint({ course }: { course: CourseLite | null | undefined }) {
  if (!course) return null
  const d = courseDuration(course)
  return (
    <small className="course-hint" style={{ display: 'block', marginTop: 4, fontSize: 11.5, color: '#64748b', fontWeight: 500 }}>
      {d ? <>Duration <strong style={{ color: '#334155' }}>{d}</strong></> : 'Duration not set'}
      {' · '}
      {course.baseFee > 0 ? <>Fee <strong style={{ color: '#334155' }}>{courseFee(course.baseFee)}</strong></> : 'Fee not set'}
    </small>
  )
}

/** A plain course dropdown (posted with its form by `name`) that shows the picked course's duration and fee under it. */
export function CourseSelect({ courses, name = 'courseId', defaultValue = '', placeholder = '—', required, disabledPlaceholder }: {
  courses: CourseLite[]; name?: string; defaultValue?: string; placeholder?: string; required?: boolean; disabledPlaceholder?: boolean
}) {
  const [picked, setValue] = useState(defaultValue)
  // a course no longer in the list (another category picked above) is not kept
  const value = courses.some((c) => c.id === picked) ? picked : ''
  return (
    <>
      <select name={name} value={value} required={required} onChange={(e) => setValue(e.target.value)}>
        <option value="" disabled={disabledPlaceholder}>{placeholder}</option>
        {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
      </select>
      <CourseHint course={courses.find((c) => c.id === value)} />
    </>
  )
}
