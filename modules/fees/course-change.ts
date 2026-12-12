// Changing a registration's course: the new course's fee, with the same GST rate and the same discount (rupees off)
// the student was given. What was already paid stays paid, so the balance is the new total less that.
// The discount is cut, never the payment: when the student has paid more than the new course costs after the discount,
// only as much discount is kept as brings the new total down to what was paid (balance 0). A course can be changed to
// whenever what was paid is no more than its full fee.
// Shared by the Edit popup (to show the new fees before saving) and the server (which saves them). Paise throughout.

export type CourseFeeNow = { listFee: number | null; totalFee: number; courseFee: number | null; gstAmount: number | null; paid: number }

export function courseChangeFees(now: CourseFeeNow, baseFee: number) {
  // the GST rate as it was set at registration (course fee + GST = total); none when it was not split
  const rate = now.courseFee && now.gstAmount != null && now.courseFee > 0 ? now.gstAmount / now.courseFee : 0
  const newList = Math.round(baseFee * (1 + rate))
  const oldDiscount = Math.max(0, (now.listFee ?? now.totalFee) - now.totalFee)
  // the same discount, but never so much that the new total falls below what was already paid
  const discount = Math.min(oldDiscount, Math.max(0, newList - now.paid))
  const newTotal = Math.max(0, newList - discount)
  const newGst = now.gstAmount != null ? Math.round(newTotal * rate / (1 + rate)) : null
  return {
    rate, newList, oldDiscount, discount, newTotal, newGst, newCourseFee: newGst != null ? newTotal - newGst : null,
    paid: now.paid, newBalance: newTotal - now.paid,
    /** the part of the old discount dropped so that what was paid fits the new course */
    discountCut: oldDiscount - discount,
    /** already paid more than the new course's full fee: it cannot be changed to this course */
    paidTooMuch: now.paid > newList,
  }
}
