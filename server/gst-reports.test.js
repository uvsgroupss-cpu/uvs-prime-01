import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import ExcelJS from 'exceljs'
import express from 'express'
import test from 'node:test'
import { createAdminMiddleware, createAuthMiddleware, hashToken } from './auth.js'
import { createAdminRouter } from './admin-routes.js'

function bearer(token) {
  return { Authorization: `Bearer ${token}` }
}

const orders = [
  {
    id: 'order-october',
    orderNumber: 'UVS-20261008-AB12',
    createdAt: new Date('2026-10-08T10:00:00.000Z'),
    subtotal: '1285.00',
    discount: '205.00',
    shipping: '99.00',
    total: '1179.00',
    paymentStatus: 'paid',
    status: 'confirmed',
    shippingAddress: { fullName: 'Asha Buyer', state: 'Maharashtra' },
    user: { name: 'Asha Buyer' },
    items: [
      { productName: 'Desk lamp', quantity: 1, unitPrice: '1180.00', lineTotal: '1180.00', gstRate: 18, taxableValue: '1000.00', gstAmount: '180.00', product: { gstRate: 5 } },
      { productName: 'Cable organiser', quantity: 1, unitPrice: '105.00', lineTotal: '105.00', gstRate: 5, taxableValue: '100.00', gstAmount: '5.00' },
    ],
  },
  {
    id: 'order-legacy',
    orderNumber: 'UVS-20261004-CD34',
    createdAt: new Date('2026-10-04T11:00:00.000Z'),
    subtotal: '500.00',
    discount: '0.00',
    shipping: '0.00',
    total: '500.00',
    paymentStatus: 'refunded',
    status: 'cancelled',
    shippingAddress: { fullName: 'Legacy Buyer', state: 'Karnataka' },
    user: { name: 'Legacy Buyer' },
    items: [
      { productName: 'Legacy item', quantity: 1, unitPrice: '500.00', lineTotal: '500.00', gstRate: null, taxableValue: null, gstAmount: null },
    ],
  },
  {
    id: 'order-september',
    orderNumber: 'UVS-20260930-EF56',
    createdAt: new Date('2026-09-30T11:00:00.000Z'),
    subtotal: '1180.00',
    discount: '0.00',
    shipping: '0.00',
    total: '1180.00',
    paymentStatus: 'paid',
    status: 'delivered',
    shippingAddress: { state: 'Goa' },
    user: { name: 'September Buyer' },
    items: [
      { productName: 'Archived lamp', quantity: 1, unitPrice: '1180.00', lineTotal: '1180.00', gstRate: 18, taxableValue: '1000.00', gstAmount: '180.00' },
    ],
  },
]

async function startGstReportApi(t) {
  const admin = { id: 'gst-report-admin', name: 'GST Report Admin', email: 'gst-admin@example.test', role: 'admin' }
  const customer = { id: 'gst-report-customer', name: 'GST Report Customer', email: 'gst-customer@example.test', role: 'customer' }
  const adminToken = 'e'.repeat(64)
  const customerToken = 'f'.repeat(64)
  const sessions = new Map([
    [hashToken(adminToken), { id: 'gst-admin-session', userId: admin.id, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, user: admin }],
    [hashToken(customerToken), { id: 'gst-customer-session', userId: customer.id, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, user: customer }],
  ])
  const calls = []
  const prisma = {
    authSession: { findUnique: async ({ where }) => sessions.get(where.tokenHash) || null },
    order: {
      findMany: async (options) => {
        calls.push(options)
        const where = options.where
        return orders.filter((order) => (
          order.createdAt >= where.createdAt.gte
          && order.createdAt < where.createdAt.lt
          && (!where.paymentStatus || order.paymentStatus === where.paymentStatus)
          && (!where.status || order.status === where.status)
          && (!where.items?.some || order.items.some((item) => item.gstRate === where.items.some.gstRate))
        )).map((order) => structuredClone(order))
      },
    },
  }
  const app = express()
  app.use('/api/admin', createAuthMiddleware(prisma), createAdminMiddleware(), createAdminRouter({ prisma }))
  app.use((error, _request, response, _next) => response.status(error.status || (error.name === 'ZodError' ? 400 : 500)).json({ error: { message: error.message } }))
  const server = createServer(app)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())))
  return {
    url: `http://127.0.0.1:${server.address().port}/api/admin/gst-reports`,
    adminToken,
    customerToken,
    calls,
  }
}

test('GST reports require admin authorization and return accountant-safe order-time snapshot data', async (t) => {
  const api = await startGstReportApi(t)
  assert.equal((await fetch(api.url)).status, 401)
  assert.equal((await fetch(api.url, { headers: bearer(api.customerToken) })).status, 403)

  const response = await fetch(`${api.url}?range=custom&from=2026-10-01&to=2026-10-08`, { headers: bearer(api.adminToken) })
  assert.equal(response.status, 200, await response.clone().text())
  const { data } = await response.json()
  assert.equal(data.rows.length, 3)
  assert.equal(data.period.startDate, '2026-10-01')
  assert.equal(data.period.endDate, '2026-10-08')
  const deskLamp = data.rows.find((row) => row.itemName === 'Desk lamp')
  assert.equal(deskLamp.gstRate, 18)
  assert.equal(deskLamp.taxableValue, 1000)
  assert.equal(deskLamp.totalGst, 180)
  assert.equal(deskLamp.inclusiveUnitPrice, 1180)
  assert.equal(deskLamp.customerGstin, null)
  assert.equal(deskLamp.hsnSac, null)
  assert.equal(deskLamp.billingState, null)
  assert.equal(deskLamp.placeOfSupply, 'Maharashtra')
  assert.equal(deskLamp.cgst, null)
  assert.equal(deskLamp.sgst, null)
  assert.equal(deskLamp.igst, null)
  assert.equal(deskLamp.invoiceTotal, 1179)
  assert.equal(data.summary.totalSales, 1679)
  assert.equal(data.summary.taxableSales, 1100)
  assert.equal(data.summary.totalGst, 185)
  assert.equal(data.summary.cgst, null)
  assert.equal(data.summary.sgst, null)
  assert.equal(data.summary.igst, null)
  assert.equal(data.summary.unavailableTaxItems, 1)
  assert.equal(data.summary.totalSales, 1179 + 500)
  assert.equal(data.rows.find((row) => row.itemName === 'Legacy item').totalGst, null)
  assert.equal(JSON.stringify(data).includes('gst-customer@example.test'), false)
})

test('GST report date, rate, payment, and order filters are applied to authoritative order query', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-08T12:00:00.000Z') })
  const api = await startGstReportApi(t)
  const headers = bearer(api.adminToken)
  const september = await fetch(`${api.url}?range=lastMonth`, { headers })
  assert.equal(september.status, 200, await september.clone().text())
  const septemberData = (await september.json()).data
  assert.equal(septemberData.period.startDate, '2026-09-01')
  assert.equal(septemberData.period.endDate, '2026-09-30')
  assert.deepEqual(septemberData.rows.map((row) => row.invoiceNumber), ['UVS-20260930-EF56'])

  const rateResponse = await fetch(`${api.url}?range=custom&from=2026-10-01&to=2026-10-08&gstRate=18`, { headers })
  const rateData = (await rateResponse.json()).data
  assert.deepEqual(rateData.rows.map((row) => row.itemName), ['Desk lamp'])
  assert.deepEqual(rateData.rates.map((rate) => rate.gstRate), [18])
  assert.deepEqual(api.calls.at(-1).where.items, { some: { gstRate: 18 } })

  const paymentResponse = await fetch(`${api.url}?range=custom&from=2026-10-01&to=2026-10-08&paymentStatus=paid`, { headers })
  const paymentData = (await paymentResponse.json()).data
  assert.equal(paymentData.rows.every((row) => row.paymentStatus === 'paid'), true)
  assert.equal(api.calls.at(-1).where.paymentStatus, 'paid')

  const orderResponse = await fetch(`${api.url}?range=custom&from=2026-10-01&to=2026-10-08&orderStatus=cancelled`, { headers })
  const orderData = (await orderResponse.json()).data
  assert.deepEqual(orderData.rows.map((row) => row.orderStatus), ['cancelled'])
  assert.equal(orderData.summary.totalSales, 500)
  assert.equal(api.calls.at(-1).where.status, 'cancelled')

  assert.equal((await fetch(`${api.url}?range=custom&from=2026-10-08&to=2026-10-01`, { headers })).status, 400)
  assert.equal((await fetch(`${api.url}?gstRate=99`, { headers })).status, 400)
})

test('GST Excel download has exactly two sheets and reconciles with the report API without adding GST', async (t) => {
  const api = await startGstReportApi(t)
  const headers = bearer(api.adminToken)
  const query = '?range=custom&from=2026-10-01&to=2026-10-08'
  const apiData = (await (await fetch(`${api.url}${query}`, { headers })).json()).data
  const response = await fetch(`${api.url}.xlsx${query}`, { headers })
  assert.equal(response.status, 200, await response.clone().text())
  assert.match(response.headers.get('content-type'), /spreadsheetml\.sheet/)

  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(Buffer.from(await response.arrayBuffer()))
  assert.deepEqual(workbook.worksheets.map((sheet) => sheet.name), ['GST Sales Register', 'GST Summary'])
  const register = workbook.getWorksheet('GST Sales Register')
  assert.equal(register.getCell(4, 1).value, 'Invoice Number')
  assert.equal(register.rowCount, apiData.rows.length + 4)
  for (const [index, row] of apiData.rows.entries()) {
    const excelRow = index + 5
    assert.equal(register.getCell(excelRow, 1).value, row.invoiceNumber)
    assert.equal(register.getCell(excelRow, 3).value, row.orderId)
    assert.equal(register.getCell(excelRow, 9).value, row.itemName)
    assert.equal(Number(register.getCell(excelRow, 12).value) || null, row.taxableValue)
    assert.equal(register.getCell(excelRow, 13).value === null ? null : Number(register.getCell(excelRow, 13).value) * 100, row.gstRate)
    assert.equal(Number(register.getCell(excelRow, 17).value) || null, row.totalGst)
    assert.equal(register.getCell(excelRow, 14).value, null)
  }
  assert.equal(register.views[0].ySplit, 4)
  assert.ok(register.autoFilter)

  const summary = workbook.getWorksheet('GST Summary')
  const totalRow = summary.getRows(1, summary.rowCount).find((row) => row.getCell(1).value === 'Total')
  assert.ok(totalRow)
  assert.equal(Number(totalRow.getCell(2).value), apiData.summary.taxableSales)
  assert.equal(Number(totalRow.getCell(6).value), apiData.summary.totalGst)
  assert.equal(Number(totalRow.getCell(7).value), apiData.summary.totalSales)
  assert.equal(apiData.summary.totalSales, 1679)
  assert.equal(apiData.summary.totalGst, 185)
  assert.equal(apiData.summary.totalSales, 1179 + 500)
  assert.equal(summary.getCell(15, 3).value, null)
  assert.ok(summary.autoFilter)
})
