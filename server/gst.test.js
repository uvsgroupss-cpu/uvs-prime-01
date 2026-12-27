import assert from 'node:assert/strict'
import test from 'node:test'
import { calculateInclusiveGst } from './gst.js'

test('GST-inclusive amounts split into taxable value and tax at supported rates', () => {
  for (const [rate, inclusive, taxable, gst] of [
    [0, 100, 100, 0],
    [5, 105, 100, 5],
    [12, 112, 100, 12],
    [18, 1180, 1000, 180],
    [28, 128, 100, 28],
  ]) {
    const result = calculateInclusiveGst(inclusive, rate)
    assert.deepEqual(result, { gstRate: rate, taxableValue: taxable, gstAmount: gst })
    assert.equal(result.taxableValue + result.gstAmount, inclusive)
  }
})

test('unsupported or missing GST rate does not invent a tax breakdown', () => {
  assert.equal(calculateInclusiveGst(118, null), null)
  assert.equal(calculateInclusiveGst(118, 99), null)
})

test('GST-inclusive calculation rejects invalid amounts', () => {
  assert.throws(() => calculateInclusiveGst(-1, 18), RangeError)
  assert.throws(() => calculateInclusiveGst(Number.NaN, 18), RangeError)
})
