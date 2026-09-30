import { z } from 'zod'
import { isValidPhone } from '../people/phone'

const uuid = z.string().uuid()
const optUuid = z.string().uuid().optional().nullable()
const optText = z.string().trim().max(500).optional().nullable()
const paise = z.number().int().nonnegative().optional().nullable()
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const occupationInput = z.object({
  typeId: uuid,
  schoolOrCollege: optText,
  qualification: optText,
  semester: optText,
  jobRole: optText,
  company: optText,
  skills: optText,
  country: optText,
})

export const personInput = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: optText,
  phone: z.string().refine(isValidPhone, 'Enter a 10-digit phone number'),
  altPhone: optText,
  email: z.string().email().optional().nullable(),
})

export const createEnquiryInput = z.object({
  person: personInput,
  occupation: occupationInput.optional(),
  sourceId: optUuid,
  departmentId: optUuid,
  courseId: optUuid,
  classModeId: optUuid,
  proposedFee: paise,
  actualFee: paise,
  demoBy: optUuid,
  assignedTo: optUuid,
  expectedJoinDate: isoDate.optional().nullable(),
  followUpDate: isoDate.optional().nullable(),
  remarks: optText,
})
export type CreateEnquiryInput = z.infer<typeof createEnquiryInput>

export const transitionInput = z.object({
  enquiryId: uuid,
  to: z.enum(['contacted', 'follow_up', 'demo', 'joined', 'not_joined', 'dead']),
  followUpDate: isoDate.optional().nullable(),
  notJoinedReasonId: optUuid,
  note: optText,
})
export type TransitionInput = z.infer<typeof transitionInput>

export const logCallInput = z.object({
  person: personInput,
  qualification: optText,
  collegeName: optText,
  departmentId: optUuid,
  courseId: optUuid,
  proposedFee: paise,
  status: optText,
  remarks: optText,
  followUpDate: isoDate.optional().nullable(),
})
export type LogCallInput = z.infer<typeof logCallInput>
