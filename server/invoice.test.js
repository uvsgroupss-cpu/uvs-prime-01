import assert from 'node:assert/strict'
import test from 'node:test'
import { PDFDocument } from 'pdf-lib'
import { generateInvoicePdf, getInvoiceFilename, mapInvoiceData } from './invoice.js'

function invoiceOrder(overrides = {}) {
  return {
    orderNumber: 'UVS-20261008-AB12',
    createdAt: new Date('2026-10-08T10:00:00.000Z'),
    contactEmail: 'buyer@example.test',
    contactPhone: '+919876543210',
    paymentMethod: 'cod',
    paymentStatus: 'pending',
    shippingAddress: {
      fullName: 'Asha Buyer',
      line1: '12 Example Road',
      locality: 'Central',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411001',
    },
    subtotal: '2499.00',
    discount: '250.00',
    shipping: '0.00',
    total: '2249.00',
    items: [
      { productName: 'Everyday Lamp', quantity: 2, unitPrice: '1249.50', lineTotal: '2499.00', gstRate: null, taxableValue: null, gstAmount: null },
    ],
    user: { name: 'Asha Buyer', passwordHash: 'never-include-password' },
    razorpayOrderId: 'provider-order-secret',
    ...overrides,
  }
}

test('invoice PDF contains valid PDF bytes and maps stored order values without adding tax', async () => {
  const order = invoiceOrder()
  const mapped = mapInvoiceData(order)
  const pdf = await generateInvoicePdf(order)
  const document = await PDFDocument.load(pdf)
  assert.equal(pdf.subarray(0, 5).toString('ascii'), '%PDF-')
  assert.equal(document.getPageCount(), 1)
  assert.equal(mapped.orderNumber, order.orderNumber)
  assert.equal(mapped.customerName, 'Asha Buyer')
  assert.equal(mapped.customerEmail, 'buyer@example.test')
  assert.equal(mapped.customerPhone, '+919876543210')
  assert.equal(mapped.items[0].name, 'Everyday Lamp')
  assert.equal(mapped.items[0].quantity, 2)
  assert.equal(mapped.subtotal, 2499)
  assert.equal(mapped.discount, 250)
  assert.equal(mapped.shipping, 0)
  assert.equal(mapped.codFee, null)
  assert.equal(mapped.total, 2249)
  assert.equal(mapped.items[0].gstBreakdownAvailable, false)
  assert.equal(mapped.taxType, 'undetermined')
  const zeroRatedItem = mapInvoiceData(invoiceOrder({
    items: [{ productName: 'Zero-rated item', quantity: 1, unitPrice: 100, lineTotal: 100, gstRate: 0, taxableValue: 100, gstAmount: 0 }],
  })).items[0]
  assert.deepEqual({
    gstRate: zeroRatedItem.gstRate,
    taxableValue: zeroRatedItem.taxableValue,
    gstAmount: zeroRatedItem.gstAmount,
    available: zeroRatedItem.gstBreakdownAvailable,
  }, { gstRate: 0, taxableValue: 100, gstAmount: 0, available: true })
  assert.equal(mapped.subtotal - mapped.discount + mapped.shipping, mapped.total)
  assert.equal(pdf.toString('latin1').includes('never-include-password'), false)
  assert.equal(pdf.toString('latin1').includes('provider-order-secret'), false)
})

test('invoice uses persisted GST snapshots and keeps tax inside the stored product price', async () => {
  const order = invoiceOrder({
    subtotal: '1180.00',
    discount: '0.00',
    shipping: '99.00',
    total: '1279.00',
    items: [{
      productName: 'GST-inclusive desk lamp',
      quantity: 1,
      unitPrice: '1180.00',
      lineTotal: '1180.00',
      gstRate: 18,
      taxableValue: '1000.00',
      gstAmount: '180.00',
      product: { gstRate: 5 },
    }],
  })
  const mapped = mapInvoiceData(order)
  const pdf = await generateInvoicePdf(order)

  assert.deepEqual({
    gstRate: mapped.items[0].gstRate,
    taxableValue: mapped.items[0].taxableValue,
    gstAmount: mapped.items[0].gstAmount,
    available: mapped.items[0].gstBreakdownAvailable,
  }, { gstRate: 18, taxableValue: 1000, gstAmount: 180, available: true })
  assert.equal(mapped.items[0].unitPrice, 1180)
  assert.equal(mapped.items[0].lineTotal, 1180)
  assert.equal(mapped.subtotal + mapped.shipping, mapped.total)
  assert.equal(pdf.toString('latin1').includes('provider-order-secret'), false)
})

test('invoice preserves free and paid delivery snapshots without changing legacy unknown items', async () => {
  const order = invoiceOrder({
    items: [
      { productName: 'Free item', quantity: 1, unitPrice: 100, lineTotal: 100, freeDelivery: true },
      { productName: 'Paid item', quantity: 1, unitPrice: 200, lineTotal: 200, freeDelivery: false },
      { productName: 'Legacy item', quantity: 1, unitPrice: 300, lineTotal: 300 },
    ],
  })

  const mapped = mapInvoiceData(order)
  const pdf = await generateInvoicePdf(order)

  assert.deepEqual(mapped.items.map((item) => item.freeDelivery), [true, false, null])
  assert.ok((await PDFDocument.load(pdf)).getPageCount() >= 1)
})

test('COD invoice includes the persisted COD fee in the total breakdown', () => {
  const mapped = mapInvoiceData(invoiceOrder({
    codFee: '40.00',
    total: '2289.00',
  }))
  assert.equal(mapped.codFee, 40)
  assert.equal(mapped.subtotal - mapped.discount + mapped.shipping + mapped.codFee, mapped.total)
})

test('invoice generation handles multiple long item names and paginates cleanly', async () => {
  const items = Array.from({ length: 35 }, (_value, index) => ({
    productName: `Long product name ${index + 1} with a deliberately extended description ${'premium '.repeat(8)}`,
    quantity: index + 1,
    unitPrice: 12.5,
    lineTotal: 12.5 * (index + 1),
    freeDelivery: index % 2 === 0,
  }))
  const pdf = await generateInvoicePdf(invoiceOrder({ items }))
  const document = await PDFDocument.load(pdf)
  assert.ok(document.getPageCount() > 1)
  assert.ok(pdf.length > 1000)
})

test('invoice handles absent optional data and safely normalizes filenames', async () => {
  const order = invoiceOrder({
    contactEmail: null,
    contactPhone: null,
    shippingAddress: null,
    paymentMethod: null,
    paymentStatus: null,
    items: [],
    subtotal: null,
    discount: null,
    shipping: null,
    total: null,
    orderNumber: '../../private/customer/order 123',
  })
  const mapped = mapInvoiceData(order)
  const pdf = await generateInvoicePdf(order)
  const filename = getInvoiceFilename(order)
  assert.equal(mapped.customerEmail, 'Not available')
  assert.deepEqual(mapped.shippingAddress, [])
  assert.equal(mapped.items.length, 0)
  assert.equal((await PDFDocument.load(pdf)).getPageCount(), 1)
  assert.equal(filename.includes('/'), false)
  assert.equal(filename.includes('\\'), false)
  assert.match(filename, /^UVS-Prime-Invoice-[a-z0-9_-]+\.pdf$/i)
})
