const PERIOD_DURATIONS = {
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000,
}

export function normalizePriceHistory(history) {
  if (!Array.isArray(history)) return []
  return history
    .filter((entry) => entry && Number.isFinite(Number(entry.price)) && Number(entry.price) >= 0)
    .map((entry) => ({ ...entry, price: Number(entry.price), timestamp: new Date(entry.recordedAt).getTime() }))
    .filter((entry) => Number.isFinite(entry.timestamp))
    .sort((a, b) => a.timestamp - b.timestamp)
}

export function filterPriceHistory(history, period, now = Date.now()) {
  const entries = normalizePriceHistory(history)
  if (period === 'all') return entries

  const nowTimestamp = new Date(now).getTime()
  let cutoff = nowTimestamp - PERIOD_DURATIONS[period]
  if (period === '3m') {
    const cutoffDate = new Date(nowTimestamp)
    const dayOfMonth = cutoffDate.getUTCDate()
    cutoffDate.setUTCDate(1)
    cutoffDate.setUTCMonth(cutoffDate.getUTCMonth() - 3)
    const lastDayOfMonth = new Date(Date.UTC(cutoffDate.getUTCFullYear(), cutoffDate.getUTCMonth() + 1, 0)).getUTCDate()
    cutoffDate.setUTCDate(Math.min(dayOfMonth, lastDayOfMonth))
    cutoff = cutoffDate.getTime()
  }
  if (!Number.isFinite(cutoff) || !Number.isFinite(nowTimestamp)) return []
  if (period !== '7d' && period !== '30d' && period !== '3m') return []
  return entries.filter((entry) => entry.timestamp >= cutoff && entry.timestamp <= nowTimestamp)
}

export function summarizePriceHistory(history) {
  const entries = normalizePriceHistory(history)
  if (!entries.length) return { lowestPrice: null, latestUpdate: null }
  const lowestPrice = Math.min(...entries.map((entry) => entry.price))
  const latestUpdate = entries[entries.length - 1].recordedAt
  return { lowestPrice, latestUpdate }
}

export function buildPriceChartPoints(history, width = 720, height = 260) {
  const entries = normalizePriceHistory(history)
  if (!entries.length) return []

  const padding = { top: 24, right: 18, bottom: 38, left: 58 }
  const plotWidth = width - padding.left - padding.right
  const plotHeight = height - padding.top - padding.bottom
  const minTime = entries[0].timestamp
  const maxTime = entries[entries.length - 1].timestamp
  const minPrice = Math.min(...entries.map((entry) => entry.price))
  const maxPrice = Math.max(...entries.map((entry) => entry.price))

  return entries.map((entry, index) => ({
    ...entry,
    x: padding.left + (maxTime === minTime ? (entries.length === 1 ? plotWidth / 2 : (index / (entries.length - 1)) * plotWidth) : ((entry.timestamp - minTime) / (maxTime - minTime)) * plotWidth),
    y: padding.top + (maxPrice === minPrice ? plotHeight / 2 : ((maxPrice - entry.price) / (maxPrice - minPrice)) * plotHeight),
  }))
}
