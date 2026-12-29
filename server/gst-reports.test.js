import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { inflateRawSync } from 'node:zlib'
import express from 'express'
import test from 'node:test'
import { createAdminMiddleware, createAuthMiddleware, hashToken } from './auth.js'
import { createAdminRouter } from './admin-routes.js'

function readZipEntries(buffer) {
  const entries = new Map()
  // Locate End of Central Directory (handles streaming ZIPs with data descriptors)
  let eocdOffset = -1
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 65557); i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i
      break
    }
  }
  if (eocdOffset === -1) throw new Error('Invalid ZIP buffer: EOCD not found')
  const cdCount = buffer.readUInt16LE(eocdOffset + 10)
  let cdOffset = buffer.readUInt32LE(eocdOffset + 16)
  for (let entryIndex = 0; entryIndex < cdCount; entryIndex += 1) {
    if (buffer.readUInt32LE(cdOffset) !== 0x02014b50) break
    const compression = buffer.readUInt16LE(cdOffset + 10)
    const compressedSize = buffer.readUInt32LE(cdOffset + 20)
    const nameLength = buffer.readUInt16LE(cdOffset + 28)
    const extraLength = buffer.readUInt16LE(cdOffset + 30)
    const commentLength = buffer.readUInt16LE(cdOffset + 32)
    const localHeaderOffset = buffer.readUInt32LE(cdOffset + 42)
    const name = buffer.subarray(cdOffset + 46, cdOffset + 46 + nameLength).toString('utf8')
    const localNameLength = buffer.readUInt16LE(localHeaderOffset + 26)
    const localExtraLength = buffer.readUInt16LE(localHeaderOffset + 28)
    const dataStart = localHeaderOffset + 30 + localNameLength + localExtraLength
    const raw = buffer.subarray(dataStart, dataStart + compressedSize)
    const data = compression === 8 ? inflateRawSync(raw) : raw
    entries.set(name, data.toString('utf8'))
    cdOffset += 46 + nameLength + extraLength + commentLength
  }
  return entries
}

function unescapeXml(value) {
  return value
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&amp;', '&')
}

function parseSharedStrings(xml) {
  if (!xml) return []
  return [...xml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map(([, inner]) =>
    [...inner.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(([, text]) => unescapeXml(text)).join(''))
}

function parseSheetCells(xml, sharedStrings) {
  const cells = new Map()
  let maxRow = 0
  for (const [, attrs, body] of xml.matchAll(/<c\s+([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const ref = /\br="([A-Z]+)(\d+)"/.exec(attrs)
    if (!ref) continue
    const address = `${ref[1]}${ref[2]}`
    const rowNumber = Number(ref[2])
    if (rowNumber > maxRow) maxRow = rowNumber
    if (!body) continue
    const typeMatch = /\bt="([^"]+)"/.exec(attrs)
    const type = typeMatch?.[1] || 'n'
    let value = null
    if (type === 'inlineStr') {
      value = [...body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(([, t]) => unescapeXml(t)).join('')
    } else {
      const valueMatch = /<v>([\s\S]*?)<\/v>/.exec(body)
      if (valueMatch) {
        const raw = unescapeXml(valueMatch[1])
        if (type === 's') value = sharedStrings[Number(raw)] ?? null
        else if (type === 'str') value = raw
        else value = Number(raw)
      }
    }
    cells.set(address, value)
  }
  return { cells, maxRow }
}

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

  const entries = readZipEntries(Buffer.from(await response.arrayBuffer()))
  const workbookXml = entries.get('xl/workbook.xml')
  assert.ok(workbookXml)
  const sheetNames = [...workbookXml.matchAll(/<sheet\b[^>]*\bname="([^"]+)"/g)].map(([, name]) => unescapeXml(name))
  assert.deepEqual(sheetNames, ['GST Sales Register', 'GST Summary'])

  const sharedStrings = parseSharedStrings(entries.get('xl/sharedStrings.xml'))
  const registerXml = entries.get('xl/worksheets/sheet1.xml')
  const register = parseSheetCells(registerXml, sharedStrings)
  assert.equal(register.cells.get('A4'), 'Invoice Number')
  assert.equal(register.maxRow, apiData.rows.length + 4)
  for (const [index, row] of apiData.rows.entries()) {
    const excelRow = index + 5
    assert.equal(register.cells.get(`A${excelRow}`), row.invoiceNumber)
    assert.equal(register.cells.get(`C${excelRow}`), row.orderId)
    assert.equal(register.cells.get(`I${excelRow}`), row.itemName)
    assert.equal(register.cells.get(`L${excelRow}`) ?? null, row.taxableValue)
    const gstCell = register.cells.get(`M${excelRow}`) ?? null
    assert.equal(gstCell === null ? null : Math.round(gstCell * 100), row.gstRate)
    assert.equal(register.cells.get(`Q${excelRow}`) ?? null, row.totalGst)
    assert.equal(register.cells.get(`N${excelRow}`) ?? null, null)
  }
  assert.match(registerXml, /ySplit="4"/)
  assert.match(registerXml, /<autoFilter ref="A4:V\d+"\/>/)

  const summaryXml = entries.get('xl/worksheets/sheet2.xml')
  const summary = parseSheetCells(summaryXml, sharedStrings)
  const totalEntry = [...summary.cells.entries()].find(([ref, value]) => /^A\d+$/.test(ref) && value === 'Total')
  assert.ok(totalEntry)
  const totalRowNum = totalEntry[0].slice(1)
  assert.equal(summary.cells.get(`B${totalRowNum}`), apiData.summary.taxableSales)
  assert.equal(summary.cells.get(`F${totalRowNum}`), apiData.summary.totalGst)
  assert.equal(summary.cells.get(`G${totalRowNum}`), apiData.summary.totalSales)
  assert.equal(apiData.summary.totalSales, 1679)
  assert.equal(apiData.summary.totalGst, 185)
  assert.equal(apiData.summary.totalSales, 1179 + 500)
  assert.equal(summary.cells.get('C15') ?? null, null)
  assert.match(summaryXml, /<autoFilter ref="A\d+:G\d+"\/>/)
})
