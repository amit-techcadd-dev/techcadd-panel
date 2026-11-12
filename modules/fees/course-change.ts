// Changing a registration's course: the new course's fee, with the same GST rate and the same discount (rupees off)
// the student was given. What was already paid stays paid, so the balance is the new total less that.
// Shared by the Edit popup (to show the new fees before saving) and the server (which saves them). Paise throughout.

export type CourseFeeNow = { listFee: number | null; totalFee: number; courseFee: number | null; gstAmount: number | null; paid: number }

export function courseChangeFees(now: CourseFeeNow, baseFee: number) {
  // the GST rate as it was set at registration (course fee + GST = total); none when it was not split
  const rate = now.courseFee && now.gstAmount != null && now.courseFee > 0 ? now.gstAmount / now.courseFee : 0
  const newList = Math.round(baseFee * (1 + rate))
  const discount = Math.max(0, (now.listFee ?? now.totalFee) - now.totalFee)
  const newTotal = Math.max(0, newList - discount)
  const newGst = now.gstAmount != null ? Math.round(newTotal * rate / (1 + rate)) : null
  return {
    rate, newList, discount, newTotal, newGst, newCourseFee: newGst != null ? newTotal - newGst : null,
    paid: now.paid, newBalance: newTotal - now.paid,
    /** already paid more than the new course costs: it cannot be changed this way */
    paidTooMuch: now.paid > newTotal,
  }
}
