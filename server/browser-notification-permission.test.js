import assert from 'node:assert/strict'
import test from 'node:test'
import { getBrowserNotificationPermission, requestBrowserNotificationPermission } from '../src/notification-permission.js'

test('browser notification support and permission states are read without prompting', () => {
  let requested = false
  const api = {
    permission: 'default',
    requestPermission: async () => { requested = true; return 'granted' },
  }
  assert.equal(getBrowserNotificationPermission(undefined), 'unsupported')
  assert.equal(getBrowserNotificationPermission(api), 'default')
  assert.equal(requested, false)
  assert.equal(getBrowserNotificationPermission({ permission: 'granted' }), 'granted')
  assert.equal(getBrowserNotificationPermission({ permission: 'denied' }), 'denied')
})

test('browser permission is only requested through the explicit request helper', async () => {
  let calls = 0
  const api = {
    permission: 'default',
    requestPermission: async () => {
      calls += 1
      return 'granted'
    },
  }
  assert.equal(await requestBrowserNotificationPermission(api), 'granted')
  assert.equal(calls, 1)
  assert.equal(await requestBrowserNotificationPermission({ permission: 'denied', requestPermission: api.requestPermission }), 'denied')
  assert.equal(calls, 1)
  assert.equal(await requestBrowserNotificationPermission(undefined), 'unsupported')
})
