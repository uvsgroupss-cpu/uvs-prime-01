import writeExcelFile from 'write-excel-file/node'
import { meta } from 'write-excel-file/features'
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

const CURRENCY_FORMAT = '₹#,##0.00;[Red]-₹#,##0.00;–'
const DATE_FORMAT = 'dd mmm yyyy'
const PERCENT_FORMAT = '0%'
const QUANTITY_FORMAT = '#,##0.00'
const ZEBRA_BG = '#F5F8FB'
const HEADER_BG = '#263B55'
const HEADER_BORDER = '#B9C6D5'
const TITLE_COLOR = '#192D46'
const SUBTITLE_COLOR = '#65758A'

function columnLetter(columnNumber) {
  let num = columnNumber
  let letter = ''
  while (num > 0) {
    const remainder = (num - 1) % 26
    letter = String.fromCharCode(65 + remainder) + letter
    num = Math.floor((num - 1) / 26)
  }
  return letter
}

function autoFilterFeature(rangesBySheetIndex) {
  return {
    files: {
      transform: {
        'xl/worksheets/sheet{id}.xml': {
          transform(xml, _sheetOptions, { sheetIndex }) {
            const ref = rangesBySheetIndex[sheetIndex]
            if (!ref || !xml.includes('</sheetData>')) return xml
            return xml.replace('</sheetData>', `</sheetData><autoFilter ref="${ref}"/>`)
          },
        },
      },
    },
  }
}

function emptyCell(extra = {}) {
  return { value: null, ...extra }
}

function titleRow(title, columnCount) {
  return [{
    value: title,
    type: String,
    columnSpan: columnCount,
    fontWeight: 'bold',
    fontSize: 16,
    textColor: TITLE_COLOR,
    height: 28,
    alignVertical: 'center',
  }]
}

function subtitleRow(period, columnCount) {
  return [{
    value: `Reporting period: ${period.startDate} to ${period.endDate} (UTC) · Internal accounting report; not an official GST return`,
    type: String,
    columnSpan: columnCount,
    fontStyle: 'italic',
    fontSize: 9,
    textColor: SUBTITLE_COLOR,
    height: 22,
    alignVertical: 'center',
  }]
}

function headerRow(labels) {
  return labels.map((label) => ({
    value: label,
    type: String,
    fontWeight: 'bold',
    fontSize: 10,
    textColor: '#FFFFFF',
    backgroundColor: HEADER_BG,
    alignVertical: 'center',
    wrap: true,
    height: 30,
    bottomBorderStyle: 'thin',
    bottomBorderColor: HEADER_BORDER,
  }))
}

function typedCell(value, options = {}) {
  if (value === null || value === undefined || value === '') {
    return emptyCell(options.backgroundColor ? { backgroundColor: options.backgroundColor } : {})
  }
  if (value instanceof Date) {
    return { value, type: Date, ...options }
  }
  if (typeof value === 'number') {
    return { value, type: Number, ...options }
  }
  return { value: String(value), type: String, ...options }
}

export async function generateGstWorkbook(report) {
  const now = new Date()
  const registerKeys = [
    'invoiceNumber', 'invoiceDate', 'orderId', 'customerName', 'customerGstin', 'billingState',
    'placeOfSupply', 'hsnSac', 'itemName', 'quantity', 'inclusiveUnitPrice', 'taxableValue',
    'gstRate', 'cgst', 'sgst', 'igst', 'totalGst', 'discount', 'shipping', 'invoiceTotal',
    'paymentStatus', 'orderStatus',
  ]
  const currencyColumns = new Set([10, 11, 13, 14, 15, 16, 17, 18, 19])
  const registerData = [
    titleRow('UVS PRIME · GST SALES REGISTER', SALES_REGISTER_COLUMNS.length),
    subtitleRow(report.period, SALES_REGISTER_COLUMNS.length),
    [],
    headerRow(SALES_REGISTER_COLUMNS),
    ...report.rows.map((row, rowIndex) => {
      const rowNumber = rowIndex + 5
      const backgroundColor = rowNumber % 2 === 0 ? ZEBRA_BG : undefined
      return registerKeys.map((key, colIndex) => {
        const style = backgroundColor ? { backgroundColor } : {}
        if (key === 'invoiceDate') {
          return typedCell(new Date(row[key]), { format: DATE_FORMAT, ...style })
        }
        if (key === 'gstRate') {
          return typedCell(row[key] === null ? null : row[key] / 100, { format: PERCENT_FORMAT, ...style })
        }
        if (key === 'quantity') {
          return typedCell(row[key], { format: QUANTITY_FORMAT, ...style })
        }
        if (currencyColumns.has(colIndex)) {
          return typedCell(row[key], { format: CURRENCY_FORMAT, ...style })
        }
        return typedCell(row[key], style)
      })
    }),
  ]
  const registerWidths = [20, 14, 25, 22, 18, 18, 18, 14, 30, 10, 19, 17, 12, 15, 15, 15, 15, 15, 15, 16, 17, 17]
  const registerAutoFilter = `A4:${columnLetter(SALES_REGISTER_COLUMNS.length)}${Math.max(4, registerData.length)}`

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
  const summaryData = [
    titleRow('UVS PRIME · GST SUMMARY', SUMMARY_COLUMNS.length),
    subtitleRow(report.period, SUMMARY_COLUMNS.length),
    [],
    headerRow(['Overall Report Metric', 'Value']),
    ...overallValues.map(([label, value], index) => [
      typedCell(label),
      typedCell(value, index < 6 ? { format: CURRENCY_FORMAT } : {}),
    ]),
    [],
  ]
  const rateHeaderRow = summaryData.length + 1
  summaryData.push(headerRow(SUMMARY_COLUMNS))
  for (const rate of report.rates) {
    summaryData.push([
      typedCell(rate.gstRate / 100, { format: PERCENT_FORMAT }),
      typedCell(rate.taxableValue, { format: CURRENCY_FORMAT }),
      emptyCell(),
      emptyCell(),
      emptyCell(),
      typedCell(rate.totalGst, { format: CURRENCY_FORMAT }),
      emptyCell(),
    ])
  }
  const totalRowNumber = summaryData.length + 1
  summaryData.push([
    typedCell('Total', { fontWeight: 'bold' }),
    typedCell(report.summary.taxableSales, { fontWeight: 'bold', format: CURRENCY_FORMAT }),
    emptyCell(),
    emptyCell(),
    emptyCell(),
    typedCell(report.summary.totalGst, { fontWeight: 'bold', format: CURRENCY_FORMAT }),
    typedCell(report.summary.totalSales, { fontWeight: 'bold', format: CURRENCY_FORMAT }),
  ])
  summaryData.push([])
  summaryData.push([{
    value: 'Report limitations',
    type: String,
    fontWeight: 'bold',
    textColor: HEADER_BG,
  }])
  for (const limitation of report.limitations) {
    summaryData.push([{
      value: limitation,
      type: String,
      columnSpan: SUMMARY_COLUMNS.length,
      wrap: true,
      alignVertical: 'top',
    }])
  }
  const summaryAutoFilter = `A${rateHeaderRow}:G${Math.max(rateHeaderRow, totalRowNumber - 1)}`

  const buffer = await writeExcelFile([
    {
      sheet: 'GST Sales Register',
      data: registerData,
      columns: registerWidths.map((width) => ({ width })),
      stickyRowsCount: 4,
    },
    {
      sheet: 'GST Summary',
      data: summaryData,
      columns: [48, 22, 18, 18, 18, 20, 24].map((width) => ({ width })),
      stickyRowsCount: 4,
    },
  ], {
    features: [
      meta({
        creator: 'UVS Prime',
        subject: 'Internal GST sales and accounting report',
        title: `GST Sales Register ${report.period.startDate} to ${report.period.endDate}`,
        created: now,
        modified: now,
      }),
      autoFilterFeature([registerAutoFilter, summaryAutoFilter]),
    ],
  }).toBuffer()

  return Buffer.from(buffer)
}
