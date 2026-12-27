export const RECENT_ORDER_LIMIT = 6
export const RECOGNIZED_REVENUE_WHERE = {
  status: { not: 'cancelled' },
  OR: [
    { paymentStatus: 'paid' },
    { paymentMethod: 'cod', status: 'delivered' },
  ],
}

export function orderValue(aggregate) {
  return Number(aggregate._sum.total || 0)
}

export function utcDayStart(date) {
  const start = new Date(date)
  start.setUTCHours(0, 0, 0, 0)
  return start
}
