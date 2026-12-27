export const SUPPORTED_GST_RATES = Object.freeze([0, 5, 12, 18, 28])

export function calculateInclusiveGst(inclusiveAmount, gstRate) {
  if (gstRate === null || gstRate === undefined || gstRate === '') return null
  if (!SUPPORTED_GST_RATES.includes(Number(gstRate))) return null
  const amount = Number(inclusiveAmount)
  if (!Number.isFinite(amount) || amount < 0) {
    throw new RangeError('GST-inclusive amount must be a finite non-negative number.')
  }

  const inclusivePaise = Math.round(amount * 100)
  const taxablePaise = Math.round(inclusivePaise * 100 / (100 + Number(gstRate)))
  const gstPaise = inclusivePaise - taxablePaise
  return {
    gstRate: Number(gstRate),
    taxableValue: taxablePaise / 100,
    gstAmount: gstPaise / 100,
  }
}
