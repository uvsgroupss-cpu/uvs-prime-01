import { normalizeShipmentStatus } from './shipping-status.js'

function validDate(value, fallback) {
  if (!value) return fallback
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? fallback : parsed
}

function validProviderDate(value) {
  if (!value) return null
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

export function providerStatusTimestamp(payload, status) {
  const directTimestamp = [
    payload?.current_status_date,
    payload?.status_date,
    payload?.updated_at,
    payload?.event_time,
    payload?.timestamp,
  ].map(validProviderDate).find(Boolean)
  if (directTimestamp) return directTimestamp

  const expectedStatus = normalizeShipmentStatus(status)
  const scans = Array.isArray(payload?.scans) ? payload.scans : []
  for (const scan of scans) {
    const scanStatus = scan?.status || scan?.activity || scan?.description
    if (normalizeShipmentStatus(scanStatus) !== expectedStatus) continue
    const timestamp = [scan?.date, scan?.occurred_at, scan?.timestamp]
      .map(validProviderDate)
      .find(Boolean)
    if (timestamp) return timestamp
  }
  return null
}

export function trackingEventsFromPayload(payload, status, receivedAt) {
  const scans = Array.isArray(payload?.scans) ? payload.scans : []
  const values = [...scans, payload]
  const events = values.map((scan) => {
    const scanStatus = scan?.status || scan?.activity || scan?.description || status
    const description = scan?.activity || scan?.description || null
    const location = scan?.location || scan?.city || null
    const occurredAt = validDate(
      scan?.date || scan?.occurred_at || scan?.timestamp
        || payload?.current_status_date || payload?.status_date || payload?.updated_at
        || payload?.event_time || payload?.timestamp,
      receivedAt,
    )
    return {
      status: String(scanStatus).slice(0, 100),
      description: description ? String(description).slice(0, 2000) : null,
      location: location ? String(location).slice(0, 160) : null,
      occurredAt,
    }
  })
  return [...new Map(events.map((event) => [
    `${event.status}|${event.description || ''}|${event.location || ''}|${event.occurredAt.toISOString()}`,
    event,
  ])).values()]
}
