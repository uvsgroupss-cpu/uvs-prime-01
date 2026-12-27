function csvCell(value) {
  let text = String(value ?? '')
  if (typeof value === 'string' && /^[\s\uFEFF]*[=+\-@]/.test(value)) text = `'${text}`
  return `"${text.replaceAll('"', '""')}"`
}

export function buildAnalyticsCsv({ period, summary, trend, products, orderStatuses }) {
  const rows = [
    ['Section', 'Metric', 'Date', 'Value', 'Units', 'Orders'],
    ['Period', 'Range', '', period.range, '', ''],
    ['Period', 'Start date (UTC)', '', period.startDate, '', ''],
    ['Period', 'End date (UTC)', '', period.endDate, '', ''],
    ['Summary', 'Recognized revenue (INR)', '', summary.revenue, '', ''],
    ['Summary', 'Revenue-eligible orders', '', summary.revenueOrders, '', ''],
    ['Summary', 'Gross sales: eligible-order product subtotal before discount and shipping (INR)', '', summary.grossSales ?? 'Unavailable', '', ''],
    ['Summary', 'Orders placed', '', summary.totalOrders, '', ''],
    ['Summary', 'Average order value (INR)', '', summary.revenueOrders ? summary.averageOrderValue : 'Unavailable', '', ''],
    ['Summary', 'Cancelled orders', '', summary.cancelledOrders, '', ''],
    ['Summary', 'Paid orders', '', summary.paidOrders, '', ''],
    ['Summary', 'Online orders', '', summary.onlineOrders, '', ''],
    ['Summary', 'Cash on delivery orders', '', summary.codOrders, '', ''],
    ['Summary', 'Paid amount (INR)', '', summary.paidAmount, '', ''],
    ['Summary', 'Pending amount (INR)', '', summary.pendingAmount, '', ''],
    ['Summary', 'Orders with failed payment status', '', summary.failedPayments, '', ''],
    ['Summary', 'New customer registrations', '', summary.newCustomers, '', ''],
    ['Summary', 'Customers with orders in period', '', summary.customersWithOrders, '', ''],
    ['Summary', 'Repeat customers in period', '', summary.repeatCustomers, '', ''],
    ['Summary', 'Products sold', '', summary.productsSold, '', ''],
    ['Summary', 'Orders with a coupon', '', summary.couponOrders, '', ''],
    ['Summary', 'Coupon discount applied (INR)', '', summary.couponDiscount, '', ''],
    ['Summary', 'Most used coupon', '', summary.mostUsedCoupon ? `${summary.mostUsedCoupon.code} (${summary.mostUsedCoupon.orders} orders)` : 'No coupon use', '', ''],
    ...trend.map((point) => ['Daily trend', 'Recognized revenue (INR)', point.date, point.revenue, '', point.orders]),
    ...products.map((product) => ['Top product item sales before order-level adjustments', product.name, '', product.revenue, product.units, '']),
    ...orderStatuses.map((item) => ['Order status', item.status, '', item.count, '', '']),
  ]

  return `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}`
}
