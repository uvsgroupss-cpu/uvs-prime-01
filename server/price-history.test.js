import assert from 'node:assert/strict'
import test from 'node:test'
import { buildPriceChartPoints, filterPriceHistory, normalizePriceHistory, summarizePriceHistory } from '../src/data/priceHistory.js'

const now = new Date('2026-10-09T12:00:00.000Z').getTime()
const day = 24 * 60 * 60 * 1000
const history = [
  { id: 'old', price: 1400, recordedAt: new Date(now - 120 * day).toISOString() },
  { id: 'three-months', price: 1200, recordedAt: new Date(now - 89 * day).toISOString() },
  { id: 'thirty-days', price: 1000, recordedAt: new Date(now - 30 * day).toISOString() },
  { id: 'seven-days', price: 900, recordedAt: new Date(now - 7 * day).toISOString() },
  { id: 'latest', price: 1100, recordedAt: new Date(now).toISOString() },
]

test('price history date filters select genuine records within each inclusive period', () => {
  assert.deepEqual(filterPriceHistory(history, '7d', now).map(({ id }) => id), ['seven-days', 'latest'])
  assert.deepEqual(filterPriceHistory(history, '30d', now).map(({ id }) => id), ['thirty-days', 'seven-days', 'latest'])
  assert.deepEqual(filterPriceHistory(history, '3m', now).map(({ id }) => id), ['three-months', 'thirty-days', 'seven-days', 'latest'])
  assert.deepEqual(filterPriceHistory(history, 'all', now).map(({ id }) => id), history.map(({ id }) => id))
})

test('three-month filter uses calendar months and clamps end-of-month dates', () => {
  const endOfMay = new Date('2026-05-31T12:00:00.000Z').getTime()
  const entries = [
    { id: 'before-calendar-cutoff', price: 100, recordedAt: '2026-02-27T12:00:00.000Z' },
    { id: 'at-calendar-cutoff', price: 90, recordedAt: '2026-02-28T12:00:00.000Z' },
  ]
  assert.deepEqual(filterPriceHistory(entries, '3m', endOfMay).map(({ id }) => id), ['at-calendar-cutoff'])
})

test('price history normalizes and sorts valid recorded entries without inventing data', () => {
  const normalized = normalizePriceHistory([
    history[2],
    { id: 'invalid-price', price: 'NaN', recordedAt: new Date(now).toISOString() },
    { id: 'invalid-date', price: 500, recordedAt: 'not-a-date' },
    history[0],
  ])
  assert.deepEqual(normalized.map(({ id }) => id), ['old', 'thirty-days'])
  assert.equal(normalized[0].price, 1400)
})

test('price summary uses the selected records and chart points preserve observed values', () => {
  const selected = filterPriceHistory(history, '30d', now)
  assert.deepEqual(summarizePriceHistory(selected), {
    lowestPrice: 900,
    latestUpdate: new Date(now).toISOString(),
  })
  const points = buildPriceChartPoints(selected)
  assert.equal(points.length, 3)
  assert.deepEqual(points.map(({ price }) => price), [1000, 900, 1100])
  assert.ok(points.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y)))
})

test('empty or single-record history has no misleading summary or drawable price line', () => {
  assert.deepEqual(summarizePriceHistory([]), { lowestPrice: null, latestUpdate: null })
  assert.deepEqual(buildPriceChartPoints([]), [])
  assert.equal(buildPriceChartPoints([history[0]]).length, 1)
})
