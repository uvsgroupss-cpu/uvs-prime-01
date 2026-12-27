import assert from 'node:assert/strict'
import test from 'node:test'
import { buildAnalyticsCsv } from '../src/admin-analytics-export.js'

test('analytics CSV exports only supplied metrics and period data', () => {
  const csv = buildAnalyticsCsv({
    period: { range: 'custom', startDate: '2026-10-01', endDate: '2026-10-03' },
    summary: {
      revenue: 1299,
      grossSales: 1499,
      revenueOrders: 1,
      totalOrders: 2,
      averageOrderValue: 1299,
      cancelledOrders: 1,
      paidOrders: 1,
      onlineOrders: 1,
      codOrders: 0,
      paidAmount: 1299,
      pendingAmount: 0,
      failedPayments: 0,
      newCustomers: 1,
      customersWithOrders: 1,
      repeatCustomers: 0,
      productsSold: 1,
      couponOrders: 0,
      couponDiscount: 0,
      mostUsedCoupon: null,
    },
    trend: [{ date: '2026-10-01', revenue: 1299, orders: 2 }],
    products: [{ name: 'Test product', revenue: 1299, units: 1 }],
    orderStatuses: [{ status: 'cancelled', count: 1 }],
  })

  assert.ok(csv.startsWith('\uFEFF"Section","Metric","Date","Value","Units","Orders"'))
  assert.ok(csv.includes('"Period","Start date (UTC)","","2026-10-01"'))
  assert.ok(csv.includes('"Summary","Recognized revenue (INR)","","1299"'))
  assert.ok(csv.includes('"Summary","Gross sales: eligible-order product subtotal before discount and shipping (INR)","","1499"'))
  assert.ok(csv.includes('"Summary","Average order value (INR)","","1299"'))
  assert.ok(csv.includes('"Daily trend","Recognized revenue (INR)","2026-10-01","1299","","2"'))
  assert.ok(csv.includes('"Top product item sales before order-level adjustments","Test product","","1299","1",""'))
  assert.ok(csv.includes('"Order status","cancelled","","1","",""'))
  assert.equal(csv.toLowerCase().includes('profit'), false)
  assert.equal(csv.includes('Test customer'), false)
})

test('analytics CSV escapes quotes and neutralizes formula-like text cells', () => {
  const csv = buildAnalyticsCsv({
    period: { range: 'custom', startDate: '2026-10-01', endDate: '2026-10-01' },
    summary: {
      revenue: 0,
      grossSales: 0,
      revenueOrders: 0,
      totalOrders: 0,
      averageOrderValue: 0,
      cancelledOrders: 0,
      paidOrders: 0,
      onlineOrders: 0,
      codOrders: 0,
      paidAmount: 0,
      pendingAmount: 0,
      failedPayments: 0,
      newCustomers: 0,
      customersWithOrders: 0,
      repeatCustomers: 0,
      productsSold: 0,
      couponOrders: 0,
      couponDiscount: 0,
      mostUsedCoupon: null,
    },
    trend: [],
    products: [{ name: '=HYPERLINK("https://example.test")', revenue: 0, units: 0 }],
    orderStatuses: [],
  })

  assert.ok(csv.includes('"Summary","Average order value (INR)","","Unavailable"'))
  assert.ok(csv.includes(`"'=HYPERLINK(""https://example.test"")"`))
})
