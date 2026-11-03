// The words Campus Connect's two sides share. Plain data, so the browser does not load the server's service to get them
// (modules/campus/service.ts holds the same names, which its tests check).
import type { ActivityKind, BookingStatus, DocKind, SlotTime } from '@/lib/db/schema/campus'

export const ACTIVITY: Record<ActivityKind, { label: string; about: string }> = {
  technical_seminar: { label: 'Technical Seminar', about: 'AI, Machine Learning, Data Science, Cybersecurity, Robotics and more.' },
  workshop: { label: 'Workshop', about: 'Hands-on practical and technology-based workshops.' },
  industrial_visit: { label: 'Industrial Visit', about: 'Corporate exposure, factory visits and IT industry visits.' },
  college_event: { label: 'College Event', about: 'Technical fests, exhibitions, competitions and festivals.' },
  guest_lecture: { label: 'Guest Lecture', about: 'Industry experts, technical professionals and corporate speakers.' },
  placement_drive: { label: 'Placement Drive', about: 'Campus recruitment, pooled drives and walk-in interviews.' },
  career_guidance: { label: 'Career Guidance Session', about: 'Career counselling, skill gap analysis and future opportunities.' },
  tech_demo: { label: 'Technology Demonstration', about: 'AI-powered robots, new technologies, live demos and innovations.' },
}
export const STATUS: Record<BookingStatus, string> = { draft: 'Draft', submitted: 'Submitted', under_review: 'Under review', approved: 'Approved', confirmed: 'Confirmed', reschedule_requested: 'Rescheduling requested', completed: 'Completed', cancelled: 'Cancelled', rejected: 'Rejected' }
export const SLOT: Record<SlotTime, string> = { morning: 'Morning', afternoon: 'Afternoon', full_day: 'Full day' }
export const DOC_LABEL: Record<DocKind, string> = { certificate: 'Certificate', photo: 'Event photographs', report: 'Event report', attendance: 'Attendance sheet', placement: 'Placement report', feedback: 'Feedback summary', brochure: 'Programme brochure', other: 'Other' }
export const statusTone = (s: BookingStatus) => (s === 'confirmed' || s === 'completed' ? 'green' : s === 'approved' ? 'blue' : s === 'rejected' || s === 'cancelled' ? 'red' : s === 'draft' ? 'slate' : 'amber')
