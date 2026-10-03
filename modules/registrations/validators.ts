import { z } from 'zod'
import { occupationInput, personInput } from '../enquiries/validators'

const optUuid = z.string().uuid().optional().nullable()
const optText = z.string().trim().max(500).optional().nullable()
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const profileInput = z.object({
  fatherName: optText,
  motherName: optText,
  gender: z.enum(['male', 'female', 'other']).optional().nullable(),
  dob: isoDate.optional().nullable(),
  altPhone: optText,
  guardianPhone: optText,
  email: z.string().email().optional().nullable(),
  address: optText,
})

export const createRegistrationInput = z
  .object({
    enquiryId: optUuid,
    person: personInput.optional(), // required only when there is no enquiry (walk-in registration)
    profile: profileInput.optional(),
    occupation: occupationInput.optional(),
    departmentId: optUuid,
    courseId: optUuid,
    classModeId: optUuid,
    enrollmentDate: isoDate,
    totalFee: z.number().int().positive('Total fee is required').optional().nullable(),
    kind: z.enum(['new', 'upgrade']).default('new'),
    previousRegistrationId: optUuid,
  })
  .refine((v) => v.enquiryId || v.person, { message: 'Pick an enquiry or enter the student details' })
export type CreateRegistrationInput = z.input<typeof createRegistrationInput>

export const regTransitionInput = z.object({
  registrationId: z.string().uuid(),
  to: z.enum(['active', 'on_hold', 'discontinued']),
  note: optText,
})
export type RegTransitionInput = z.infer<typeof regTransitionInput>
