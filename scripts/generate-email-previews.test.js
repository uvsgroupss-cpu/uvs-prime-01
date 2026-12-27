import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { generateEmailPreviewFile } from './generate-email-previews.js'

test('local email preview embeds only local images and exposes 600px and 320px views', async (t) => {
  const outputDirectory = await mkdtemp(join(tmpdir(), 'uvs-email-preview-'))
  t.after(() => rm(outputDirectory, { recursive: true, force: true }))
  const outputFile = await generateEmailPreviewFile({ outputDirectory })
  const html = await readFile(outputFile, 'utf8')
  const logo = await readFile(new URL('../public/Brand/uvs-prime-logo.png', import.meta.url))
  const firstProductImage = await readFile(new URL('../public/uploads/image/5b5b3c39-1eff-4cd9-825b-d54705271722.webp', import.meta.url))
  const secondProductImage = await readFile(new URL('../public/uploads/image/23abd92a-9734-441b-9cbb-b734e98fe144.webp', import.meta.url))
  const previewData = html.match(/<script type="application\/json" id="preview-data">([\s\S]*?)<\/script>/)
  assert.ok(previewData)
  const emails = JSON.parse(previewData[1])
  assert.match(emails['shipment-update'], /PREVIEW-12345/)
  assert.match(emails['shipment-update'], /Preview Courier/)
  assert.match(emails['delivery-confirmation'], /Delivered/)

  for (const template of [
    'order-confirmation',
    'cod-confirmation',
    'shipment-update',
    'delivery-confirmation',
    'payment-success',
    'payment-failure',
    'order-cancellation',
    'refund',
    'password-reset',
  ]) {
    assert.match(html, new RegExp(`"${template}":`))
  }
  assert.ok(Object.values(emails).every((email) => email.includes(`data:image/png;base64,${logo.toString('base64')}`)))
  assert.ok(emails['order-confirmation'].includes(`data:image/webp;base64,${firstProductImage.toString('base64')}`))
  assert.ok(emails['order-confirmation'].includes(`data:image/webp;base64,${secondProductImage.toString('base64')}`))
  assert.match(emails['order-confirmation'], /PREVIEW-ONLY-LONG-ORDER-ID/)
  assert.match(emails['payment-success'], /PREVIEW-PAYMENT-REFERENCE-LONGREFERENCE/)
  assert.match(html, /option value="320"/)
  assert.match(html, /option value="360"/)
  assert.match(html, /option value="375"/)
  assert.match(html, /option value="390"/)
  assert.match(html, /option value="430"/)
  assert.match(html, /option value="768"/)
  assert.match(html, /option value="1024"/)
  assert.match(html, /option value="1440"/)
  assert.match(html, /sandbox="allow-same-origin"/)
  assert.match(html, /Email actions are disabled/)
  assert.doesNotMatch(Object.values(emails).join(''), /https:\/\/preview-assets\.invalid/)
  assert.doesNotMatch(Object.values(emails).join(''), /href="https?:/)
  assert.match(emails['order-confirmation'], /Preview Product One/)
  assert.match(emails['order-confirmation'], /Preview Product Two With An Extra Long Name/)
  assert.match(emails['order-confirmation'], /Preview Product Without Photo/)
  assert.match(emails['order-confirmation'], /bgcolor="#F1F5F9"/)
})
