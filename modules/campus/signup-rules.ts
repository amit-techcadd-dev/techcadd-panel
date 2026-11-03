// What the open sign-up link accepts. Used by the form in the browser and again on the server, so both say the same thing.
import { z } from 'zod'
import { passwordProblem } from '@/lib/auth/validity'
import type { ContactType } from '@/lib/db/schema'
import { isValidPhone } from '@/modules/people/phone'
import { siteHostOf } from '@/modules/web-leads/site-host'

export const SIGNUP_TYPES = ['tpo', 'staff', 'hod', 'principal', 'coordinator', 'other'] as const satisfies readonly ContactType[]

const opt = (max: number) => z.preprocess((v) => (v == null ? null : String(v).trim() || null), z.string().max(max).nullable()).optional()
const NO_LINKS = (v: string | null | undefined) => !v || !/:\/\/|www\.|@|[<>{}]/i.test(v)

// Letters, plus what titles use: "Dr. (Mrs.) A. K. Sharma"
export const NAME = /^[\p{L}\p{M}(][\p{L}\p{M} .,'()-]*$/u
const signupInput = z.object({
  type: z.enum(SIGNUP_TYPES, { message: 'Choose what you are at the college' }),
  otherType: opt(80),
  name: z.string().trim().min(2, 'Write your full name').max(100, 'This name is too long').regex(NAME, 'Write your name in letters only'),
  designation: opt(100).refine(NO_LINKS, 'Write the designation only'),
  department: opt(100).refine(NO_LINKS, 'Write the department name only'),
  phone: z.string().trim().refine(isValidPhone, 'Enter a 10-digit mobile number'),
  email: z.string().trim().toLowerCase().email('Enter a valid e-mail (it is your login)').max(160, 'This e-mail is too long'),
  password: z.string().max(200),
  collegeName: z.string().trim().min(3, 'Write the college’s name').max(200, 'This name is too long').refine(NO_LINKS, 'Write the college’s name only'),
  website: z.preprocess((v) => (v == null ? '' : String(v).trim()), z.string().max(300)).refine((v) => !v || !!siteHostOf(v), 'Enter the college’s website, like abccollege.edu.in'),
  city: opt(100).refine(NO_LINKS, 'Write the city only'),
  state: opt(100).refine(NO_LINKS, 'Write the state only'),
  university: opt(200).refine(NO_LINKS, 'Write the university’s name only'),
})
export type SignupInput = z.input<typeof signupInput>
export type SignupField = keyof SignupInput

/** Every problem with what was typed, one message per field, in the order of the form. Empty when all is well. */
export function signupProblems(raw: SignupInput): Partial<Record<SignupField, string>> {
  const out: Partial<Record<SignupField, string>> = {}
  const parsed = signupInput.safeParse(raw)
  if (!parsed.success) for (const i of parsed.error.issues) { const k = i.path[0] as SignupField; out[k] ??= i.message }
  if (raw.type === 'other' && !String(raw.otherType ?? '').trim()) out.otherType ??= 'Write what you are at the college'
  const email = String(raw.email ?? '').trim().toLowerCase()
  const pw = passwordProblem(String(raw.password ?? ''), { email })
  if (pw) out.password ??= pw
  return out
}

/** The clean values, or the first problem as an error people can read. */
export function parseSignup(raw: SignupInput) {
  const first = Object.values(signupProblems(raw))[0]
  if (first) throw new Error(first)
  return signupInput.parse(raw)
}
