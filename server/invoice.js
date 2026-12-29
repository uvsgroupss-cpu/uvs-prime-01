import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { SUPPORTED_GST_RATES } from './gst.js'

const PAGE_WIDTH = 595.28
const PAGE_HEIGHT = 841.89
const MARGIN = 46
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2
const NAVY = rgb(0.08, 0.16, 0.27)
const MUTED = rgb(0.38, 0.44, 0.52)
const LINE = rgb(0.87, 0.90, 0.93)
const LIGHT = rgb(0.96, 0.97, 0.98)
const INK = rgb(0.12, 0.17, 0.23)

function text(value, fallback = '') {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback
}

function amount(value) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

function formatMoney(value) {
  const parsed = amount(value)
  if (parsed === null) return 'Not available'
  return `INR ${new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(parsed)}`
}

function formatDate(value) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return 'Not available'
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date)
}

export function mapInvoiceData(order) {
  if (!order || typeof order !== 'object' || !text(order.orderNumber)) {
    throw new TypeError('A valid order with an order number is required.')
  }
  const address = order.shippingAddress && typeof order.shippingAddress === 'object'
    ? order.shippingAddress
    : {}
  const items = Array.isArray(order.items) ? order.items.map((item) => {
    const hasGstRate = item.gstRate !== null && item.gstRate !== undefined && item.gstRate !== ''
    const gstRate = hasGstRate && SUPPORTED_GST_RATES.includes(Number(item.gstRate)) ? Number(item.gstRate) : null
    const taxableValue = gstRate === null ? null : amount(item.taxableValue)
    const gstAmount = gstRate === null ? null : amount(item.gstAmount)
    const hasGstSnapshot = taxableValue !== null && gstAmount !== null
    return {
      name: text(item.productName || item.name, 'Item'),
      quantity: Number.isInteger(Number(item.quantity)) && Number(item.quantity) >= 0 ? Number(item.quantity) : 0,
      unitPrice: amount(item.unitPrice ?? item.price),
      lineTotal: amount(item.lineTotal),
      freeDelivery: typeof item.freeDelivery === 'boolean' ? item.freeDelivery : null,
      gstRate: hasGstSnapshot ? gstRate : null,
      taxableValue: hasGstSnapshot ? taxableValue : null,
      gstAmount: hasGstSnapshot ? gstAmount : null,
      gstBreakdownAvailable: hasGstSnapshot,
    }
  }) : []

  return {
    brand: 'UVS Prime',
    orderNumber: text(order.orderNumber),
    orderDate: formatDate(order.createdAt),
    customerName: text(order.user?.name || address.fullName, 'Customer'),
    customerEmail: text(order.contactEmail, 'Not available'),
    customerPhone: text(order.contactPhone, 'Not available'),
    shippingAddress: [
      address.fullName,
      address.line1,
      address.locality,
      address.landmark,
      address.city,
      address.state,
      address.pincode,
    ].filter((part) => typeof part === 'string' && part.trim()).map((part) => part.trim()),
    items,
    subtotal: amount(order.subtotal),
    discount: amount(order.discount),
    shipping: amount(order.shipping),
    codFee: amount(order.codFee),
    total: amount(order.total),
    taxType: 'undetermined',
    paymentMethod: text(order.paymentMethod, 'Not available'),
    paymentStatus: text(order.paymentStatus, 'Not available'),
    shipmentStatus: text(order.shipmentStatus),
    courierName: text(order.courierName),
    awbCode: text(order.awbCode),
    trackingUrl: /^https:\/\//i.test(text(order.trackingUrl)) ? text(order.trackingUrl) : '',
  }
}

function splitLongWord(word, font, fontSize, maxWidth) {
  const segments = []
  let segment = ''
  for (const character of word) {
    const candidate = segment + character
    if (segment && font.widthOfTextAtSize(candidate, fontSize) > maxWidth) {
      segments.push(segment)
      segment = character
    } else segment = candidate
  }
  if (segment) segments.push(segment)
  return segments
}

function wrapText(value, font, fontSize, maxWidth) {
  const words = String(value).split(/\s+/).filter(Boolean)
  const lines = []
  let current = ''
  for (const word of words) {
    const parts = font.widthOfTextAtSize(word, fontSize) > maxWidth
      ? splitLongWord(word, font, fontSize, maxWidth)
      : [word]
    for (const part of parts) {
      const candidate = current ? `${current} ${part}` : part
      if (current && font.widthOfTextAtSize(candidate, fontSize) > maxWidth) {
        lines.push(current)
        current = part
      } else current = candidate
    }
  }
  if (current || !lines.length) lines.push(current)
  return lines
}

function drawWrapped(page, value, { x, y, width, font, size = 9, lineHeight = 13, color = INK }) {
  const lines = wrapText(value, font, size, width)
  for (const line of lines) {
    page.drawText(line, { x, y, size, font, color })
    y -= lineHeight
  }
  return { y, lines }
}

function drawRight(page, value, { right, y, font, size = 9, color = INK }) {
  const width = font.widthOfTextAtSize(value, size)
  page.drawText(value, { x: right - width, y, size, font, color })
}

function getInvoiceFilename(order) {
  const safeNumber = text(order?.orderNumber, 'order').replace(/[^a-z0-9_-]/gi, '-').replace(/-+/g, '-').slice(0, 80)
  return `UVS-Prime-Invoice-${safeNumber || 'order'}.pdf`
}

export { getInvoiceFilename }

export async function generateInvoicePdf(order) {
  const invoice = mapInvoiceData(order)
  const document = await PDFDocument.create()
  document.setTitle(`UVS Prime invoice ${invoice.orderNumber}`)
  document.setAuthor('UVS Prime')
  document.setSubject(`Invoice for order ${invoice.orderNumber}`)
  document.setCreator('UVS Prime order invoice')

  const regular = await document.embedFont(StandardFonts.Helvetica)
  const bold = await document.embedFont(StandardFonts.HelveticaBold)
  const pages = []
  let page
  let y

  function addPage() {
    page = document.addPage([PAGE_WIDTH, PAGE_HEIGHT])
    pages.push(page)
    page.drawText('UVS PRIME', { x: MARGIN, y: PAGE_HEIGHT - 55, size: 18, font: bold, color: NAVY })
    page.drawText('ORDER INVOICE', { x: MARGIN, y: PAGE_HEIGHT - 78, size: 9, font: bold, color: MUTED })
    page.drawText(invoice.orderNumber, {
      x: MARGIN + 250,
      y: PAGE_HEIGHT - 58,
      size: 10,
      font: bold,
      color: NAVY,
      maxWidth: CONTENT_WIDTH - 250,
    })
    page.drawLine({
      start: { x: MARGIN, y: PAGE_HEIGHT - 94 },
      end: { x: PAGE_WIDTH - MARGIN, y: PAGE_HEIGHT - 94 },
      thickness: 1,
      color: LINE,
    })
    y = PAGE_HEIGHT - 119
  }

  function ensureSpace(height) {
    if (y - height < 78) addPage()
  }

  addPage()
  page.drawText('Invoice date', { x: MARGIN, y, size: 8, font: bold, color: MUTED })
  page.drawText(invoice.orderDate, { x: MARGIN, y: y - 14, size: 10, font: regular, color: INK })
  page.drawText('Payment', { x: MARGIN + 180, y, size: 8, font: bold, color: MUTED })
  page.drawText(`${invoice.paymentMethod} · ${invoice.paymentStatus}`, {
    x: MARGIN + 180,
    y: y - 14,
    size: 9,
    font: regular,
    color: INK,
    maxWidth: 170,
  })
  page.drawText('Billed to', { x: MARGIN + 365, y, size: 8, font: bold, color: MUTED })
  let customerY = y - 14
  for (const [index, value] of [invoice.customerName, invoice.customerEmail, invoice.customerPhone].entries()) {
    if (value === 'Not available') continue
    const result = drawWrapped(page, value, {
      x: MARGIN + 365,
      y: customerY,
      width: PAGE_WIDTH - MARGIN - (MARGIN + 365),
      font: index === 0 ? bold : regular,
      size: 8,
      lineHeight: 11,
    })
    customerY = result.y
  }
  y = Math.min(y - 42, customerY - 8)

  if (invoice.shippingAddress.length) {
    ensureSpace(60)
    page.drawText('SHIP TO', { x: MARGIN, y, size: 8, font: bold, color: MUTED })
    y -= 14
    const addressText = invoice.shippingAddress.join(', ')
    const address = drawWrapped(page, addressText, { x: MARGIN, y, width: 330, font: regular, size: 9, lineHeight: 12 })
    y = address.y - 13
  }

  ensureSpace(58)
  const tableX = MARGIN
  const nameWidth = 263
  const qtyWidth = 42
  const unitWidth = 95
  const nameX = tableX
  const qtyX = nameX + nameWidth
  const unitX = qtyX + qtyWidth
  const totalX = unitX + unitWidth
  function drawTableHeading() {
    page.drawRectangle({ x: tableX, y: y - 22, width: CONTENT_WIDTH, height: 24, color: LIGHT })
    page.drawText('ITEM', { x: nameX + 8, y: y - 14, size: 8, font: bold, color: NAVY })
    page.drawText('QTY', { x: qtyX, y: y - 14, size: 8, font: bold, color: NAVY })
    page.drawText('UNIT PRICE (INCL. GST)', { x: unitX, y: y - 14, size: 7, font: bold, color: NAVY, maxWidth: unitWidth - 4 })
    page.drawText('LINE TOTAL', { x: totalX, y: y - 14, size: 8, font: bold, color: NAVY })
    y -= 34
  }
  drawTableHeading()

  for (const item of invoice.items) {
    const nameLines = wrapText(item.name, regular, 9, nameWidth - 16)
    const details = [
      item.gstBreakdownAvailable
        ? `Taxable ${formatMoney(item.taxableValue)} · GST ${item.gstRate}% ${formatMoney(item.gstAmount)}`
        : 'GST breakdown unavailable for this item',
      ...(item.freeDelivery === null ? [] : [item.freeDelivery ? 'Free delivery' : 'Paid delivery']),
    ].flatMap((detail) => wrapText(detail, regular, 7, nameWidth - 16))
    const rowHeight = Math.max(30, (nameLines.length + details.length) * 10 + 18)
    const currentPage = page
    ensureSpace(rowHeight + 40)
    if (page !== currentPage) drawTableHeading()
    for (const [lineIndex, line] of nameLines.entries()) {
      page.drawText(line, { x: nameX + 8, y: y - lineIndex * 10, size: 9, font: regular, color: INK })
    }
    for (const [lineIndex, line] of details.entries()) {
      page.drawText(line, {
        x: nameX + 8,
        y: y - nameLines.length * 10 - 2 - lineIndex * 9,
        size: 7,
        font: regular,
        color: MUTED,
      })
    }
    page.drawText(String(item.quantity), { x: qtyX, y, size: 9, font: regular, color: INK })
    page.drawText(item.unitPrice === null ? 'Not available' : formatMoney(item.unitPrice), {
      x: unitX,
      y,
      size: 8,
      font: regular,
      color: INK,
      maxWidth: unitWidth - 4,
    })
    drawRight(page, item.lineTotal === null ? 'Not available' : formatMoney(item.lineTotal), {
      right: PAGE_WIDTH - MARGIN - 8,
      y,
      font: regular,
      size: 8,
    })
    y -= rowHeight
    page.drawLine({
      start: { x: tableX, y: y + 7 },
      end: { x: PAGE_WIDTH - MARGIN, y: y + 7 },
      thickness: 0.6,
      color: LINE,
    })
  }

  if (!invoice.items.length) {
    ensureSpace(36)
    page.drawText('No line items were stored for this order.', { x: MARGIN + 8, y, size: 9, font: regular, color: MUTED })
    y -= 30
  }

  ensureSpace(24)
  page.drawText('GST amounts are included in the product prices above and are not added again.', {
    x: MARGIN + 8,
    y: y - 2,
    size: 7,
    font: regular,
    color: MUTED,
    maxWidth: CONTENT_WIDTH - 16,
  })
  y -= 18
  page.drawText('CGST/SGST or IGST is not classified because the seller state is not configured.', {
    x: MARGIN + 8,
    y,
    size: 7,
    font: regular,
    color: MUTED,
    maxWidth: CONTENT_WIDTH - 16,
  })
  y -= 12

  const totals = [
    ['Subtotal', invoice.subtotal],
    ['Discount', invoice.discount],
    ['Shipping', invoice.shipping],
    ...(invoice.paymentMethod === 'cod' && invoice.codFee > 0 ? [['COD fee', invoice.codFee]] : []),
  ].filter(([, value]) => value !== null)
  const totalBlockHeight = (totals.length + 1) * 19 + 18
  ensureSpace(totalBlockHeight)
  const totalsX = PAGE_WIDTH - MARGIN - 235
  const totalsRight = PAGE_WIDTH - MARGIN - 8
  y -= 4
  for (const [label, value] of totals) {
    page.drawText(label, { x: totalsX, y, size: 9, font: regular, color: MUTED })
    drawRight(page, formatMoney(value), { right: totalsRight, y, font: regular, size: 9, color: INK })
    y -= 19
  }
  page.drawLine({
    start: { x: totalsX, y: y + 7 },
    end: { x: totalsRight, y: y + 7 },
    thickness: 1,
    color: NAVY,
  })
  page.drawText('TOTAL', { x: totalsX, y: y - 8, size: 10, font: bold, color: NAVY })
  if (invoice.total === null) {
    page.drawText('Not available', { x: totalsX + 100, y: y - 8, size: 9, font: bold, color: NAVY })
  } else {
    drawRight(page, formatMoney(invoice.total), { right: totalsRight, y: y - 8, font: bold, size: 10, color: NAVY })
  }

  if (invoice.shipmentStatus || invoice.courierName || invoice.awbCode || invoice.trackingUrl) {
    y -= 34
    ensureSpace(48)
    page.drawText('SHIPMENT', { x: MARGIN, y, size: 8, font: bold, color: MUTED })
    y -= 14
    const shipmentValues = [
      invoice.shipmentStatus && `Status: ${invoice.shipmentStatus}`,
      invoice.courierName && `Carrier: ${invoice.courierName}`,
      invoice.awbCode && `Tracking number: ${invoice.awbCode}`,
      invoice.trackingUrl && `Tracking URL: ${invoice.trackingUrl}`,
    ].filter(Boolean)
    for (const value of shipmentValues) {
      ensureSpace(20)
      const wrapped = drawWrapped(page, value, { x: MARGIN, y, width: CONTENT_WIDTH, font: regular, size: 8, lineHeight: 11, color: MUTED })
      y = wrapped.y
    }
  }

  for (const [index, invoicePage] of pages.entries()) {
    invoicePage.drawLine({
      start: { x: MARGIN, y: 48 },
      end: { x: PAGE_WIDTH - MARGIN, y: 48 },
      thickness: 0.6,
      color: LINE,
    })
    invoicePage.drawText('UVS Prime · Order invoice', { x: MARGIN, y: 32, size: 8, font: regular, color: MUTED })
    const pageText = `Page ${index + 1} of ${pages.length}`
    drawRight(invoicePage, pageText, { right: PAGE_WIDTH - MARGIN, y: 32, font: regular, size: 8, color: MUTED })
  }

  return Buffer.from(await document.save())
}
