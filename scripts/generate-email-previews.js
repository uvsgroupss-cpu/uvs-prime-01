import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { previewOrderEmail, previewPasswordResetEmail } from '../server/email.js'

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url))
const projectDirectory = path.resolve(scriptDirectory, '..')
const previewOrigin = 'https://preview-assets.invalid'

const productImages = [
  {
    url: `${previewOrigin}/uploads/preview-product-one.webp`,
    file: path.join(projectDirectory, 'public', 'uploads', 'image', '5b5b3c39-1eff-4cd9-825b-d54705271722.webp'),
  },
  {
    url: `${previewOrigin}/uploads/preview-product-two.webp`,
    file: path.join(projectDirectory, 'public', 'uploads', 'image', '23abd92a-9734-441b-9cbb-b734e98fe144.webp'),
  },
]

const previewOrder = {
  orderNumber: `PREVIEW-ONLY-${'LONG-ORDER-ID-'.repeat(8)}`,
  createdAt: '2026-01-15T10:00:00.000Z',
  contactEmail: 'preview@example.invalid',
  paymentMethod: 'online',
  paymentStatus: 'processing',
  status: 'confirmed',
  subtotal: '2397.00',
  discount: '100.00',
  shipping: '99.00',
  total: '2396.00',
  shippingAddress: {
    fullName: 'Preview Customer',
    line1: 'Sample Street',
    locality: 'Preview District',
    city: 'Sample City',
    state: 'Sample State',
    pincode: '000000',
  },
  items: [
    {
      productName: 'Preview Product One',
      quantity: 1,
      unitPrice: '1299.00',
      lineTotal: '1299.00',
      image: productImages[0].url,
      gstRate: 18,
      taxableValue: '1100.85',
      gstAmount: '198.15',
    },
    {
      productName: `Preview Product Two With An Extra Long Name ${'VeryLongProductWord'.repeat(3)}`,
      quantity: 2,
      unitPrice: '499.00',
      lineTotal: '998.00',
      image: productImages[1].url,
      gstRate: 5,
      taxableValue: '950.48',
      gstAmount: '47.52',
    },
    {
      productName: 'Preview Product Without Photo',
      quantity: 1,
      unitPrice: '100.00',
      lineTotal: '100.00',
      gstRate: 0,
      taxableValue: '100.00',
      gstAmount: '0.00',
    },
  ],
  razorpayPaymentId: `PREVIEW-PAYMENT-REFERENCE-${'LONGREFERENCE'.repeat(6)}`,
}

function dataUri(content, mimeType) {
  return `data:${mimeType};base64,${content.toString('base64')}`
}

function replaceRequired(source, search, replacement) {
  if (!source.includes(search)) {
    throw new Error(`Preview template did not include expected local preview asset reference: ${search}`)
  }
  return source.replaceAll(search, replacement)
}

function makeStandalonePreview(html, { logoUri, productImageUris }) {
  let localHtml = replaceRequired(
    html,
    `${previewOrigin}/Brand/uvs-prime-logo.png`,
    logoUri,
  )
  for (const [index, productImage] of productImages.entries()) {
    if (localHtml.includes(productImage.url)) {
      localHtml = replaceRequired(localHtml, productImage.url, productImageUris[index])
    }
  }
  return localHtml.replace(/href="[^"]*"/g, 'href="#preview-action"')
}

function safeScriptJson(value) {
  return JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029')
}

function buildViewer(previews) {
  const previewData = safeScriptJson(previews)
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>UVS Prime transactional email previews</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; background: #F1F5F9; color: #0B1F3A; font: 15px/1.5 Arial, Helvetica, sans-serif; }
    main { max-width: 1080px; margin: 0 auto; padding: 24px; }
    h1 { margin: 0 0 6px; font: 28px/1.2 Georgia, serif; }
    .notice { margin: 0 0 20px; color: #475569; }
    .toolbar { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 14px; }
    label { font-weight: bold; }
    select { min-height: 40px; max-width: 100%; padding: 8px 12px; border: 1px solid #CBD5E1; border-radius: 4px; background: #FFFFFF; color: #0B1F3A; font: inherit; }
    .frame-shell { overflow: auto; padding: 16px; border: 1px solid #CBD5E1; background: #FFFFFF; }
    iframe { display: block; width: 600px; max-width: none; height: 900px; margin: 0 auto; border: 0; background: #F8FAFC; }
    .caption { margin: 10px 0 0; color: #64748B; font-size: 13px; }
    @media (max-width: 480px) { main { padding: 16px 10px; } .frame-shell { padding: 6px; } h1 { font-size: 24px; } }
  </style>
</head>
<body>
  <main>
    <h1>Transactional email previews</h1>
    <p class="notice">Synthetic preview content only. The original logo and local sample product photos are embedded in this file. No email is sent and no external images or links are requested. Email actions are disabled.</p>
    <div class="toolbar">
      <label for="template">Template</label>
      <select id="template">
        <option value="order-confirmation">Order confirmation</option>
        <option value="payment-success">Payment success</option>
        <option value="payment-failure">Payment failure</option>
        <option value="order-cancellation">Order cancellation</option>
        <option value="refund">Refund</option>
        <option value="password-reset">Password reset</option>
      </select>
      <label for="viewport">Email viewport</label>
      <select id="viewport">
        <option value="320">320 px</option>
        <option value="360">360 px</option>
        <option value="375">375 px</option>
        <option value="390">390 px</option>
        <option value="430">430 px</option>
        <option value="768">768 px</option>
        <option value="1024">1024 px</option>
        <option value="1440" selected>1440 px</option>
      </select>
    </div>
    <div id="frame-shell" class="frame-shell">
      <iframe id="email" title="Selected transactional email preview" sandbox="allow-same-origin"></iframe>
    </div>
    <p class="caption">Select a target email viewport. The rendered email body is sized to that viewport while its content container remains capped at 600 px.</p>
  </main>
  <script type="application/json" id="preview-data">${previewData}</script>
  <script>
    const previews = JSON.parse(document.getElementById('preview-data').textContent);
    const template = document.getElementById('template');
    const frame = document.getElementById('email');
    const viewport = document.getElementById('viewport');
    function render() { frame.srcdoc = previews[template.value]; }
    function setViewport() { frame.style.width = viewport.value + 'px'; }
    template.addEventListener('change', render);
    viewport.addEventListener('change', setViewport);
    setViewport();
    render();
  </script>
</body>
</html>`
}

export async function generateEmailPreviewFile({ outputDirectory = path.join(projectDirectory, 'email-previews') } = {}) {
  process.env.PUBLIC_SITE_URL = previewOrigin
  process.env.PASSWORD_RESET_URL = `${previewOrigin}/reset-password`
  process.env.EMAIL_SUPPORT_EMAIL = 'support@uvsprime.in'

  const logo = await readFile(path.join(projectDirectory, 'public', 'Brand', 'uvs-prime-logo.png'))
  const localProductImages = await Promise.all(productImages.map(({ file }) => readFile(file)))
  const logoUri = dataUri(logo, 'image/png')
  const productImageUris = localProductImages.map((image) => dataUri(image, 'image/webp'))

  const templates = {
    'order-confirmation': previewOrderEmail({ event: 'order_confirmation', order: previewOrder }),
    'cod-confirmation': previewOrderEmail({
      event: 'cod_confirmation',
      order: { ...previewOrder, paymentMethod: 'cod', paymentStatus: 'pending' },
    }),
    'shipment-update': previewOrderEmail({
      event: 'shipment',
      order: { ...previewOrder, shipmentStatus: 'in_transit', courierName: 'Preview Courier', awbCode: 'PREVIEW-12345' },
    }),
    'delivery-confirmation': previewOrderEmail({
      event: 'delivery',
      order: { ...previewOrder, status: 'delivered' },
    }),
    'payment-success': previewOrderEmail({
      event: 'payment_success',
      order: { ...previewOrder, paymentStatus: 'paid' },
    }),
    'payment-failure': previewOrderEmail({
      event: 'payment_failure',
      order: { ...previewOrder, paymentStatus: 'failed' },
    }),
    'order-cancellation': previewOrderEmail({
      event: 'cancellation',
      order: { ...previewOrder, status: 'cancelled' },
    }),
    refund: previewOrderEmail({
      event: 'refund',
      order: { ...previewOrder, paymentStatus: 'refunded' },
    }),
    'password-reset': previewPasswordResetEmail({
      to: 'preview@example.invalid',
      token: '0'.repeat(64),
    }),
  }

  const rendered = Object.fromEntries(Object.entries(templates).map(([name, email]) => [
    name,
    makeStandalonePreview(email.html, { logoUri, productImageUris }),
  ]))
  const outputFile = path.join(outputDirectory, 'index.html')
  await mkdir(outputDirectory, { recursive: true })
  await writeFile(outputFile, buildViewer(rendered), 'utf8')
  return outputFile
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  generateEmailPreviewFile()
    .then((outputFile) => console.log(`Local email preview created: ${outputFile}`))
    .catch((error) => {
      console.error('Local email preview could not be generated.', error.message)
      process.exitCode = 1
    })
}
