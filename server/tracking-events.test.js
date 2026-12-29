import assert from 'node:assert/strict'
import test from 'node:test'
import { providerStatusTimestamp, trackingEventsFromPayload } from './tracking-events.js'

test('Shiprocket scans and the current status retain provider occurrence timestamps', () => {
  const events = trackingEventsFromPayload({
    current_status: 'OUT FOR DELIVERY',
    current_status_date: '2026-03-10T12:30:00.000Z',
    scans: [{
      status: 'IN TRANSIT',
      activity: 'Shipment reached the destination hub.',
      location: 'Mock City',
      date: '2026-03-09T08:15:00.000Z',
    }],
  }, 'OUT FOR DELIVERY', new Date('2026-03-10T12:35:00.000Z'))

  assert.equal(events.length, 2)
  assert.equal(events[0].status, 'IN TRANSIT')
  assert.equal(events[0].description, 'Shipment reached the destination hub.')
  assert.equal(events[0].location, 'Mock City')
  assert.equal(events[0].occurredAt.toISOString(), '2026-03-09T08:15:00.000Z')
  assert.equal(events[1].status, 'OUT FOR DELIVERY')
  assert.equal(events[1].occurredAt.toISOString(), '2026-03-10T12:30:00.000Z')
})

test('duplicate current scan is emitted once and invalid provider dates use receipt time', () => {
  const receivedAt = new Date('2026-03-10T12:35:00.000Z')
  const duplicateEvents = trackingEventsFromPayload({
    current_status: 'delivered',
    current_status_date: '2026-03-10T12:30:00.000Z',
    scans: [{ status: 'delivered', date: '2026-03-10T12:30:00.000Z' }],
  }, 'delivered', receivedAt)
  assert.equal(duplicateEvents.length, 1)

  const fallbackEvents = trackingEventsFromPayload({
    current_status: 'in_transit',
    current_status_date: 'not-a-date',
  }, 'in_transit', receivedAt)
  assert.equal(fallbackEvents[0].occurredAt, receivedAt)
})

test('payout delivery evidence requires a valid provider timestamp, never webhook receipt time', () => {
  assert.equal(providerStatusTimestamp({
    current_status: 'delivered',
    current_status_date: 'not-a-date',
  }, 'delivered'), null)

  assert.equal(providerStatusTimestamp({
    current_status: 'delivered',
    scans: [{ status: 'delivered', date: '2026-03-10T12:30:00.000Z' }],
  }, 'delivered').toISOString(), '2026-03-10T12:30:00.000Z')
})
