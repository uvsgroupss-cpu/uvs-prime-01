import { z } from 'zod'

const STATE_CODES = new Set([
  'AN', 'AP', 'AR', 'AS', 'BR', 'CG', 'CH', 'DH', 'DL', 'GA', 'GJ', 'HP', 'HR', 'JH',
  'JK', 'KA', 'KL', 'LA', 'LD', 'MH', 'ML', 'MN', 'MP', 'MZ', 'NL', 'OD', 'PB', 'PY',
  'RJ', 'SK', 'TN', 'TR', 'TS', 'UK', 'UP', 'WB',
])
const shippingAmount = z.number().finite().min(0).max(99999999.99).refine(
  (value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-8,
  'Use no more than two decimal places.',
).nullable()
const shippingRegionCode = z.string().trim().toUpperCase().refine(
  (code) => code === 'IN:*'
    || /^PIN:[1-8]\d{5}$/.test(code)
    || STATE_CODES.has(code),
  'Use IN:*, a valid two-letter state/UT code, or PIN: followed by a valid six-digit PIN code.',
)

export const shippingPolicyRulesSchema = z.array(z.object({
  regionCode: shippingRegionCode,
  freeShippingThreshold: shippingAmount,
  standardFee: shippingAmount,
  expressFee: shippingAmount,
}).strict()).min(1).max(100).superRefine((rules, context) => {
  const seen = new Set()
  rules.forEach((rule, index) => {
    if (seen.has(rule.regionCode)) {
      context.addIssue({
        code: 'custom',
        path: [index, 'regionCode'],
        message: 'A shipping rule already exists for this region.',
      })
    }
    seen.add(rule.regionCode)
  })
})

export function serializeShippingPolicy(policy) {
  return {
    id: policy.id,
    version: policy.version,
    source: policy.source,
    effectiveAt: policy.effectiveAt,
    rules: policy.rules.map((rule) => ({
      regionCode: rule.regionCode,
      freeShippingThreshold: rule.freeShippingThreshold === null ? null : Number(rule.freeShippingThreshold),
      standardFee: rule.standardFee === null ? null : Number(rule.standardFee),
      expressFee: rule.expressFee === null ? null : Number(rule.expressFee),
    })),
  }
}
