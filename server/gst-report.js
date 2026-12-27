import ExcelJS from 'exceljs'
import { SUPPORTED_GST_RATES } from './gst.js'

const SALES_REGISTER_COLUMNS = [
  'Invoice Number',
  'Invoice Date',
  'Order ID',
  'Customer Name',
  'Customer GSTIN',
  'Billing State',
  'Place of Supply',
  'HSN/SAC',
  'Product/Item',
  'Quantity',
  'Inclusive Unit Price',
  'Taxable Value',
  'GST Rate',
  'CGST',
  'SGST',
  'IGST',
  'Total GST',
  'Discount',
  'Shipping',
  'Invoice Total',
  'Payment Status',
  'Order Status',
]

const SUMMARY_COLUMNS = [
  'GST Rate',
  'Taxable Value',
  'CGST',
  'SGST',
  'IGST',
  'Total GST',
  'Total Invoice Value',
]

function money(value) {
  if (value === null || value === undefined || value === '') return null
  const numeric = Number(value)
  return Number.isFinite(numeric) ? Math.round(numeric * 100) / 100 : null
}

function sumMoney(values) {
  return Math.round(values.reduce((total, value) => total + Math.round(value * 100), 0)) / 100
}

function safeAddressValue(address, key) {
  return address && typeof address === 'object' && typeof address[key] === 'string'
    ? address[key].trim() || null
    : null
}

function lineTaxSnapshot(item) {
  if (item.gstRate === null || item.gstRate === undefined || item.gstRate === '') return null
  if (!SUPPORTED_GST_RATES.includes(Number(item.gstRate))) return null
  const taxableValue = money(item.taxableValue)
  const gstAmount = money(item.gstAmount)
  if (taxableValue === null || gstAmount === null) return null
  return { gstRate: Number(item.gstRate), taxableValue, gstAmount }
}

function reportLine(order, item, isFirstItem) {
  const address = order.shippingAddress
  const tax = item ? lineTaxSnapshot(item) : null
  return {
    invoiceNumber: order.orderNumber,
    invoiceDate: order.createdAt.toISOString(),
    orderId: order.id,
    customerName: order.user?.name || safeAddressValue(address, 'fullName') || 'Not Available',
    customerGstin: null,
    billingState: null,
    placeOfSupply: safeAddressValue(address, 'state'),
    hsnSac: null,
    itemName: item?.productName || null,
    quantity: item?.quantity ?? null,
    inclusiveUnitPrice: item ? money(item.unitPrice) : null,
    taxableValue: tax?.taxableValue ?? null,
    gstRate: tax?.gstRate ?? null,
    cgst: null,
    sgst: null,
    igst: null,
    totalGst: tax?.gstAmount ?? null,
    discount: isFirstItem ? money(order.discount) : null,
    shipping: isFirstItem ? money(order.shipping) : null,
    invoiceTotal: isFirstItem ? money(order.total) : null,
    paymentStatus: order.paymentStatus,
    orderStatus: order.status,
  }
}

export function buildGstReport(orders, period, filters = {}) {
  const rows = []
  const rateSummary = new Map()
  let unavailableTaxItems = 0
  const hasGstRateFilter = filters.gstRate !== null && filters.gstRate !== undefined
  const reportOrders = orders.filter((order) => (
    !hasGstRateFilter || order.items.some((item) => item.gstRate !== null
      && item.gstRate !== undefined
      && Number(item.gstRate) === filters.gstRate)
  ))

  for (const order of reportOrders) {
    const matchingItems = hasGstRateFilter
      ? order.items.filter((item) => item.gstRate !== null
        && item.gstRate !== undefined
        && Number(item.gstRate) === filters.gstRate)
      : order.items
    const items = matchingItems.length ? matchingItems : [null]
    for (const [index, item] of items.entries()) {
      const row = reportLine(order, item, index === 0)
      rows.push(row)
      if (!item) continue
      const tax = lineTaxSnapshot(item)
      if (!tax) {
        unavailableTaxItems += 1
        continue
      }
      const current = rateSummary.get(tax.gstRate) || { taxableValues: [], gstAmounts: [] }
      current.taxableValues.push(tax.taxableValue)
      current.gstAmounts.push(tax.gstAmount)
      rateSummary.set(tax.gstRate, current)
    }
  }

  const knownTaxableValues = []
  const knownGstAmounts = []
  for (const totals of rateSummary.values()) {
    knownTaxableValues.push(...totals.taxableValues)
    knownGstAmounts.push(...totals.gstAmounts)
  }
  const rates = [...rateSummary.entries()]
    .sort(([left], [right]) => left - right)
    .map(([gstRate, totals]) => ({
      gstRate,
      taxableValue: sumMoney(totals.taxableValues),
      cgst: null,
      sgst: null,
      igst: null,
      totalGst: sumMoney(totals.gstAmounts),
      invoiceValue: null,
    }))
  const ordersById = new Map(reportOrders.map((order) => [order.id, order]))
  const orderTotals = [...ordersById.values()]

  return {
    period,
    filters,
    summary: {
      totalSales: sumMoney(orderTotals.map((order) => money(order.total) || 0)),
      taxableSales: sumMoney(knownTaxableValues),
      totalGst: sumMoney(knownGstAmounts),
      cgst: null,
      sgst: null,
      igst: null,
      orderCount: orderTotals.length,
      itemCount: rows.filter((row) => row.itemName !== null).length,
      unavailableTaxItems,
    },
    rates,
    rows,
    limitations: [
      'Customer GSTIN and HSN/SAC are not stored and are left blank.',
      'Place of Supply is shown only as the state recorded on the order shipping-address snapshot; no seller state or tax type is configured, so CGST, SGST, and IGST are not classified.',
      'Taxable value and GST use the stored order-item snapshots. Order-level discounts and shipping are not allocated to items; snapshots are not adjusted and customer totals are unchanged.',
      'Cancelled/refunded orders are included according to the selected filters. Refund amounts and dates are not stored, so no cancellation or refund adjustment is made.',
      'Invoice value by GST rate is not apportioned because discount and shipping allocation is not stored. Overall invoice totals remain exact.',
      'This is an internal GST sales/accounting report, not an official GST return filing format.',
    ],
  }
}

function styleHeader(row) {
  row.height = 30
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF263B55' } }
    cell.alignment = { vertical: 'middle', wrapText: true }
    cell.border = { bottom: { style: 'thin', color: { argb: 'FFB9C6D5' } } }
  })
}

function titleRows(sheet, title, period, finalColumn) {
  sheet.mergeCells(1, 1, 1, finalColumn)
  sheet.getCell(1, 1).value = title
  sheet.getCell(1, 1).font = { bold: true, size: 16, color: { argb: 'FF192D46' } }
  sheet.getRow(1).height = 28
  sheet.mergeCells(2, 1, 2, finalColumn)
  sheet.getCell(2, 1).value = `Reporting period: ${period.startDate} to ${period.endDate} (UTC) · Internal accounting report; not an official GST return`
  sheet.getCell(2, 1).font = { italic: true, size: 9, color: { argb: 'FF65758A' } }
  sheet.getRow(2).height = 22
}

function applyCurrencyFormat(sheet, columns, firstRow = 5) {
  for (const column of columns) {
    for (let row = firstRow; row <= sheet.rowCount; row += 1) {
      sheet.getCell(row, column).numFmt = '₹#,##0.00;[Red]-₹#,##0.00;–'
    }
  }
}

export async function generateGstWorkbook(report) {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'UVS Prime'
  workbook.subject = 'Internal GST sales and accounting report'
  workbook.title = `GST Sales Register ${report.period.startDate} to ${report.period.endDate}`
  workbook.created = new Date()
  workbook.modified = workbook.created

  const register = workbook.addWorksheet('GST Sales Register')
  register.views = [{ state: 'frozen', ySplit: 4 }]
  titleRows(register, 'UVS PRIME · GST SALES REGISTER', report.period, SALES_REGISTER_COLUMNS.length)
  register.addRow([])
  register.addRow(SALES_REGISTER_COLUMNS)
  styleHeader(register.getRow(4))
  const registerKeys = [
    'invoiceNumber', 'invoiceDate', 'orderId', 'customerName', 'customerGstin', 'billingState',
    'placeOfSupply', 'hsnSac', 'itemName', 'quantity', 'inclusiveUnitPrice', 'taxableValue',
    'gstRate', 'cgst', 'sgst', 'igst', 'totalGst', 'discount', 'shipping', 'invoiceTotal',
    'paymentStatus', 'orderStatus',
  ]
  for (const row of report.rows) {
    register.addRow(registerKeys.map((key) => {
      if (key === 'gstRate' && row[key] !== null) return row[key] / 100
      if (key === 'invoiceDate') return new Date(row[key])
      return row[key]
    }))
  }
  register.columns = SALES_REGISTER_COLUMNS.map((header, index) => ({
    header,
    key: registerKeys[index],
    width: [20, 14, 25, 22, 18, 18, 18, 14, 30, 10, 19, 17, 12, 15, 15, 15, 15, 15, 15, 16, 17, 17][index],
  }))
  register.autoFilter = {
    from: 'A4',
    to: `${register.getColumn(SALES_REGISTER_COLUMNS.length).letter}${Math.max(4, register.rowCount)}`,
  }
  register.getColumn(2).numFmt = 'dd mmm yyyy'
  register.getColumn(13).numFmt = '0%'
  register.getColumn(10).numFmt = '#,##0.00'
  applyCurrencyFormat(register, [11, 12, 14, 15, 16, 17, 18, 19, 20])
  register.eachRow((row, rowNumber) => {
    if (rowNumber > 4 && rowNumber % 2 === 0) {
      row.eachCell((cell) => { cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF5F8FB' } } })
    }
  })

  const summary = workbook.addWorksheet('GST Summary')
  summary.views = [{ state: 'frozen', ySplit: 4 }]
  titleRows(summary, 'UVS PRIME · GST SUMMARY', report.period, SUMMARY_COLUMNS.length)
  summary.addRow([])
  summary.addRow(['Metric', 'Value'])
  styleHeader(summary.getRow(4))
  const overallValues = [
    ['Total Sales / Invoice Value', report.summary.totalSales],
    ['Taxable Sales (stored snapshots)', report.summary.taxableSales],
    ['Total GST (stored snapshots)', report.summary.totalGst],
    ['CGST', null],
    ['SGST', null],
    ['IGST', null],
    ['Orders included', report.summary.orderCount],
    ['Items with unavailable GST snapshot', report.summary.unavailableTaxItems],
  ]
  for (const row of overallValues) summary.addRow(row)
  summary.getRow(4).getCell(1).value = 'Overall Report Metric'
  summary.getRow(4).getCell(2).value = 'Value'
  const rateHeaderRow = summary.rowCount + 2
  summary.addRow([])
  summary.addRow(SUMMARY_COLUMNS)
  styleHeader(summary.getRow(rateHeaderRow))
  for (const rate of report.rates) {
    summary.addRow([
      rate.gstRate / 100,
      rate.taxableValue,
      null,
      null,
      null,
      rate.totalGst,
      null,
    ])
  }
  const totalRow = summary.addRow([
    'Total',
    report.summary.taxableSales,
    null,
    null,
    null,
    report.summary.totalGst,
    report.summary.totalSales,
  ])
  totalRow.font = { bold: true }
  summary.autoFilter = { from: `A${rateHeaderRow}`, to: `G${totalRow.number - 1}` }
  const notesStart = summary.rowCount + 2
  summary.addRow([])
  summary.getCell(notesStart, 1).value = 'Report limitations'
  summary.getCell(notesStart, 1).font = { bold: true, color: { argb: 'FF263B55' } }
  for (const limitation of report.limitations) {
    summary.addRow([limitation])
    summary.mergeCells(summary.rowCount, 1, summary.rowCount, SUMMARY_COLUMNS.length)
    summary.getCell(summary.rowCount, 1).alignment = { wrapText: true, vertical: 'top' }
  }
  summary.columns = [
    { width: 48 },
    { width: 22 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 20 },
    { width: 24 },
  ]
  for (let row = 5; row <= summary.rowCount; row += 1) {
    for (let column = 2; column <= SUMMARY_COLUMNS.length; column += 1) {
      summary.getCell(row, column).numFmt = '₹#,##0.00;[Red]-₹#,##0.00;–'
    }
  }
  summary.getColumn(1).numFmt = '0%'
  summary.getCell(rateHeaderRow, 1).numFmt = '@'
  summary.getCell(totalRow.number, 1).numFmt = '@'
  summary.getRow(totalRow.number).getCell(1).value = 'Total'

  return Buffer.from(await workbook.xlsx.writeBuffer())
}
