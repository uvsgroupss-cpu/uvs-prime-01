import nodemailer from 'nodemailer'
import { PROVIDER_OUTCOMES } from './provider-outcomes.js'

const DEFAULT_SMTP_HOST = 'smtp.hostinger.com'
const SMTP_HOST_PATTERN = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i

function resolveSmtpHost() {
  const raw = process.env.SMTP_HOST
  if (raw !== undefined && /[\r\n]/.test(raw)) return null
  const value = raw?.trim() || DEFAULT_SMTP_HOST
  if (!SMTP_HOST_PATTERN.test(value)) return null
  return value.toLowerCase()
}

function emailMode() {
  const mode = process.env.EMAIL_MODE?.trim().toLowerCase() || 'mock'
  if (!['mock', 'smtp'].includes(mode)) {
    const error = new Error('Email mode must be either mock or smtp.')
    error.status = 503
    throw error
  }
  return mode
}

function emailConfigurationAvailable() {
  const port = Number(process.env.SMTP_PORT)
  return Boolean(
    resolveSmtpHost()
    && process.env.SMTP_USER?.trim()
    && process.env.SMTP_PASS?.trim()
    && Number.isInteger(port)
    && port >= 1
    && port <= 65_535
    && process.env.EMAIL_FROM?.trim()
    && !/[\r\n]/.test(process.env.EMAIL_FROM),
  )
}

function isProductionDeliveryEnabled() {
  return process.env.NODE_ENV === 'production'
    && emailMode() === 'smtp'
    && emailConfigurationAvailable()
}

function serviceUnavailable(message, { outcome, code } = {}) {
  const error = new Error(message)
  error.status = 503
  if (outcome) error.outcome = outcome
  if (code) error.code = code
  return error
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character])
}

function safeUrl(value, { allowLocalHttp = false } = {}) {
  if (!value) return null
  try {
    const url = new URL(value)
    const isLocalHttp = allowLocalHttp
      && url.protocol === 'http:'
      && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    return !url.username && !url.password && (url.protocol === 'https:' || isLocalHttp) ? url : null
  } catch {
    return null
  }
}

function configuredSupportEmail() {
  const value = process.env.EMAIL_SUPPORT_EMAIL?.trim()
  return value && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : null
}

function configuredLogoUrl() {
  const siteUrl = safeUrl(process.env.PUBLIC_SITE_URL?.trim())
  // Local previews can refer to the bundled asset without a public storefront.
  if (process.env.NODE_ENV === 'development' && emailMode() === 'mock'
    && !process.env.PUBLIC_SITE_URL?.trim()) return '/Brand/uvs-prime-logo.png'
  if (!siteUrl || ['localhost', '127.0.0.1', '[::1]'].includes(siteUrl.hostname)) {
    throw new Error('A public HTTPS site URL is required to render the original email logo.')
  }
  return new URL('/Brand/uvs-prime-logo.png', siteUrl).href
}

function publicImageUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  let url
  try {
    const baseUrl = safeUrl(process.env.PUBLIC_SITE_URL?.trim())
    url = baseUrl ? new URL(value.trim(), baseUrl) : new URL(value.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.username || url.password
    || url.search || url.hash
    || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return null
  return url.href
}

function formatMoney(value) {
  const amount = Number(value)
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0)
}

function formatDate(value) {
  if (!value) return 'Not available'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Not available'
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(date)
}

function renderRows(rows = []) {
  if (!rows.length) return ''
  return rows.map(({ label, value }) => (
    `<tr><td width="40%" valign="top" style="width:40%;padding:7px 8px 7px 0;color:#607086;font-size:14px;vertical-align:top;overflow-wrap:anywhere;word-break:break-word">${escapeHtml(label)}</td>`
    + `<td width="60%" valign="top" align="right" style="width:60%;padding:7px 0;color:#182b45;font-size:14px;text-align:right;vertical-align:top;overflow-wrap:anywhere;word-break:break-word">${escapeHtml(value)}</td></tr>`
  )).join('')
}

function renderSections(sections = []) {
  return sections.map((section) => {
    const heading = section.title
      ? `<tr><td style="padding:0 0 12px;color:#0B1F3A;font-size:17px;font-weight:bold;line-height:1.35">${escapeHtml(section.title)}</td></tr>`
      : ''
    const rows = renderRows(section.rows)
    const content = section.content
      ? `<tr><td style="padding:0;color:#52647b;font-size:14px;line-height:1.65">${escapeHtml(section.content)}</td></tr>`
      : ''
    const items = section.items?.length
      ? `<tr><td style="padding:0"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;table-layout:fixed;border-collapse:collapse">${section.items.map((item) => {
        const image = item.imageUrl
          ? `<img src="${escapeHtml(item.imageUrl)}" width="64" alt="${escapeHtml(`Product image: ${item.name}`)}" style="display:block;width:64px;max-width:100%;height:auto;max-height:72px;border:0">`
          : ''
        return `<tr><td width="72" valign="top" style="width:72px;padding:12px 8px 8px 0;border-bottom:1px solid #E2E8F0"><table role="presentation" width="64" cellspacing="0" cellpadding="0" border="0" bgcolor="#F1F5F9" style="width:64px;max-width:100%;background:#F1F5F9;border-collapse:collapse"><tr><td align="center" valign="middle" bgcolor="#F1F5F9" style="background:#F1F5F9">${image}</td></tr></table></td>`
          + `<td valign="top" style="padding:12px 0 8px;border-bottom:1px solid #E2E8F0;color:#0B1F3A;font-size:14px;line-height:1.5;overflow-wrap:anywhere;word-break:break-word"><strong style="overflow-wrap:anywhere;word-break:break-word">${escapeHtml(item.name)}</strong><br><span style="color:#64748B;font-size:12px;overflow-wrap:anywhere;word-break:break-word">Qty ${escapeHtml(item.quantity)} · ${escapeHtml(formatMoney(item.unitPrice))} each${item.gstRate === undefined ? '' : ` · GST ${escapeHtml(item.gstRate)}%`}</span></td></tr>`
          + `<tr><td colspan="2" align="right" style="padding:0 0 12px;border-bottom:1px solid #E2E8F0;color:#0B1F3A;font-size:14px;text-align:right;overflow-wrap:anywhere;word-break:break-word">${escapeHtml(formatMoney(item.lineTotal))}</td></tr>`
      }).join('')}</table></td></tr>`
      : ''
    const rowTable = rows
      ? `<tr><td style="padding:0"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse">${rows}</table></td></tr>`
      : ''
    return `<tr><td style="padding:18px 16px;border:1px solid #E2E8F0;background:#FFFFFF"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-collapse:collapse">${heading}${content}${rowTable}${items}</table></td></tr><tr><td height="14" style="height:14px;font-size:1px;line-height:14px">&nbsp;</td></tr>`
  }).join('')
}

function renderCta(cta) {
  const url = safeUrl(cta?.url, { allowLocalHttp: true })
  if (!url || !cta?.label) return ''
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;margin:12px 0 8px;border-collapse:collapse"><tr><td align="center" style="padding:0"><a href="${escapeHtml(url.href)}" style="display:inline-block;max-width:100%;box-sizing:border-box;padding:14px 20px;background:#0B1F3A;color:#FFFFFF;font-size:14px;font-weight:bold;line-height:1.3;text-align:center;text-decoration:none;overflow-wrap:anywhere;word-break:break-word">${escapeHtml(cta.label)}</a></td></tr></table>`
}

function renderPlainText({ title, greeting, paragraphs = [], sections = [], cta }) {
  const lines = [title, '', greeting, ...paragraphs, '']
  for (const section of sections) {
    if (section.title) lines.push(section.title)
    if (section.content) lines.push(section.content)
    for (const row of section.rows || []) lines.push(`${row.label}: ${row.value}`)
    for (const item of section.items || []) {
      lines.push(`${item.name} · Qty ${item.quantity} · ${formatMoney(item.unitPrice)} each · ${formatMoney(item.lineTotal)}`)
    }
    lines.push('')
  }
  if (cta?.url && safeUrl(cta.url, { allowLocalHttp: true })) lines.push(`${cta.label}: ${cta.url}`)
  lines.push('', 'Thank you.')
  const supportEmail = configuredSupportEmail()
  lines.push(`Need help? ${supportEmail || 'support@uvsprime.in'}`)
  return lines.join('\n')
}

export function renderBrandedEmail({ title, greeting = 'Hello,', paragraphs = [], sections = [], cta } = {}) {
  if (!title || !Array.isArray(paragraphs) || !Array.isArray(sections)) {
    throw new TypeError('A title and valid email content are required.')
  }
  const logoUrl = configuredLogoUrl()
  const supportEmail = configuredSupportEmail() || 'support@uvsprime.in'
  const brand = `<img src="${escapeHtml(logoUrl)}" width="160" height="107" alt="Original brand logo" style="display:block;width:160px;max-width:100%;height:auto;margin:0 auto;border:0">`
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escapeHtml(title)}</title><style>@media only screen and (max-width:600px){.email-card{padding:0 16px!important}.email-outer-cell{padding:8px 0!important}.email-heading{font-size:26px!important}}</style></head><body style="margin:0;padding:0;width:100%;background:#F8FAFC;color:#0B1F3A;font-family:Arial,Helvetica,sans-serif"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#F8FAFC" style="width:100%;max-width:100%;table-layout:fixed;border-collapse:collapse;background:#F8FAFC"><tr><td align="center" class="email-outer-cell" style="padding:24px 12px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" bgcolor="#FFFFFF" class="email-card" style="width:100%;max-width:600px;box-sizing:border-box;border:1px solid #E2E8F0;background:#FFFFFF"><tr><td align="center" style="padding:24px 16px 18px;border-bottom:1px solid #E2E8F0">${brand}</td></tr><tr><td class="email-heading" style="padding:26px 16px 12px;color:#0B1F3A;font-family:Georgia,serif;font-size:30px;font-weight:normal;line-height:1.2;overflow-wrap:anywhere;word-break:break-word">${escapeHtml(title)}</td></tr><tr><td style="padding:0 16px 10px;color:#334155;font-size:15px;line-height:1.65;overflow-wrap:anywhere;word-break:break-word">${escapeHtml(greeting)}</td></tr>${paragraphs.map((paragraph) => `<tr><td style="padding:0 16px 12px;color:#475569;font-size:14px;line-height:1.7;overflow-wrap:anywhere;word-break:break-word">${escapeHtml(paragraph)}</td></tr>`).join('')}<tr><td style="padding:8px 16px 0"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="width:100%;table-layout:fixed;border-collapse:collapse">${renderSections(sections)}</table></td></tr><tr><td style="padding:14px 16px 0">${renderCta(cta)}</td></tr><tr><td style="padding:22px 16px 24px;border-top:1px solid #E2E8F0;color:#64748B;font-size:12px;line-height:1.6;overflow-wrap:anywhere;word-break:break-word"><p style="margin:0">Thank you.</p><p style="margin:8px 0 0">Need a hand? <a href="mailto:${escapeHtml(supportEmail)}" style="color:#2563EB;text-decoration:underline;overflow-wrap:anywhere;word-break:break-word">${escapeHtml(supportEmail)}</a></p><p style="margin:10px 0 0;color:#94A3B8;font-size:11px">This is an automated account or order message.</p></td></tr></table></td></tr></table></body></html>`
  return {
    html,
    text: renderPlainText({ title, greeting, paragraphs, sections, cta }),
  }
}

function createOrderEmailDetails(order, customerName, event) {
  if (!order || typeof order !== 'object') throw new TypeError('Order details are required.')
  const address = order.shippingAddress
  const addressLines = address && typeof address === 'object'
    ? [address.fullName, address.line1, address.locality, address.city, address.state, address.pincode]
      .filter((value) => typeof value === 'string' && value.trim())
    : []
  const name = customerName
    || order.user?.name
    || (typeof address?.fullName === 'string' ? address.fullName : '')
    || 'there'
  const items = Array.isArray(order.items) ? order.items : []
  const itemRows = items.map((item) => ({
    name: typeof item.productName === 'string' && item.productName.trim()
      ? item.productName
      : typeof item.name === 'string' && item.name.trim() ? item.name : 'Item',
    quantity: Number(item.quantity) || 0,
    unitPrice: item.unitPrice ?? item.price ?? 0,
    lineTotal: item.lineTotal ?? (Number(item.unitPrice ?? item.price ?? 0) * (Number(item.quantity) || 0)),
    imageUrl: publicImageUrl(item.image),
    gstRate: item.gstRate === null || item.gstRate === undefined || !Number.isFinite(Number(item.gstRate))
      ? undefined
      : Number(item.gstRate),
  }))
  const hasTaxableValue = items.some((item) => item.taxableValue !== null && item.taxableValue !== undefined)
  const hasGstAmount = items.some((item) => item.gstAmount !== null && item.gstAmount !== undefined)
  const taxableValue = items.reduce((sum, item) => {
    const value = Number(item.taxableValue)
    return Number.isFinite(value) ? sum + value : sum
  }, 0)
  const gstAmount = items.reduce((sum, item) => {
    const value = Number(item.gstAmount)
    return Number.isFinite(value) ? sum + value : sum
  }, 0)
  const sections = [
    {
      title: 'Order summary',
      rows: [
        { label: 'Order number', value: order.orderNumber || 'Not available' },
        { label: 'Order date', value: formatDate(order.createdAt) },
      ],
      items: itemRows,
    },
    {
      title: 'Payment and total',
      rows: [
        ...(order.paymentMethod ? [{ label: 'Payment method', value: order.paymentMethod === 'cod' ? 'Cash on Delivery' : order.paymentMethod }] : []),
        ...(order.paymentStatus ? [{ label: 'Payment status', value: order.paymentStatus }] : []),
        ...(event === 'payment_success' && order.total !== undefined
          ? [{ label: 'Payment amount', value: formatMoney(order.total) }]
          : []),
        ...(event === 'payment_success' && order.razorpayPaymentId
          ? [{ label: 'Payment reference', value: order.razorpayPaymentId }]
          : []),
        ...(order.subtotal !== undefined ? [{ label: 'Subtotal', value: formatMoney(order.subtotal) }] : []),
        ...(hasTaxableValue ? [{ label: 'Taxable value', value: formatMoney(taxableValue) }] : []),
        ...(hasGstAmount ? [{ label: 'GST', value: formatMoney(gstAmount) }] : []),
        ...(Number(order.discount) > 0 ? [{ label: 'Discount', value: `−${formatMoney(order.discount)}` }] : []),
        ...(order.shipping !== undefined ? [{ label: 'Shipping', value: Number(order.shipping) === 0 ? 'Complimentary' : formatMoney(order.shipping) }] : []),
        ...(order.paymentMethod === 'cod' && Number(order.codFee) > 0 ? [{ label: 'COD fee', value: formatMoney(order.codFee) }] : []),
        ...(order.total !== undefined ? [{ label: 'Order total', value: formatMoney(order.total) }] : []),
      ],
    },
    ...(addressLines.length ? [{ title: 'Delivery address', content: addressLines.join(', ') }] : []),
  ]
  return { name, sections }
}

function orderRecipient(order, to) {
  const recipient = to || order?.contactEmail
  if (typeof recipient !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    throw new TypeError('A valid customer email address is required.')
  }
  return recipient
}

function orderCta(path, label) {
  const baseUrl = safeUrl(process.env.PUBLIC_SITE_URL?.trim())
  return baseUrl ? { url: new URL(path, baseUrl).href, label } : undefined
}

function isPreviewMockPasswordResetEnabled() {
  return process.env.VERCEL_ENV === 'preview'
    && emailMode() === 'mock'
    && Boolean(process.env.PASSWORD_RESET_URL?.trim())
}

export function passwordResetEmailConfigured() {
  return (isProductionDeliveryEnabled() || isPreviewMockPasswordResetEnabled())
    && Boolean(process.env.PASSWORD_RESET_URL?.trim())
}

function encodeEmailAttachments(attachments) {
  if (!Array.isArray(attachments)) throw new TypeError('Email attachments must be an array.')
  return attachments.map((attachment) => {
    if (!attachment || typeof attachment.filename !== 'string'
      || !/^[a-z0-9][a-z0-9._-]{0,119}$/i.test(attachment.filename)
      || !(Buffer.isBuffer(attachment.content) || attachment.content instanceof Uint8Array)) {
      throw new TypeError('Email attachments must have a safe filename and binary content.')
    }
    return { filename: attachment.filename, content: Buffer.from(attachment.content).toString('base64') }
  })
}

export async function sendEmail({ to, subject, html, text, template = 'customer-email', attachments = [] }) {
  if (typeof to !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || /[\r\n]/.test(to)) {
    throw new TypeError('A valid email recipient is required.')
  }
  if (typeof subject !== 'string' || !subject.trim() || /[\r\n]/.test(subject) || typeof html !== 'string' || !html || typeof text !== 'string' || !text) {
    throw new TypeError('Email subject, HTML, and text content are required.')
  }
  const providerAttachments = encodeEmailAttachments(attachments)

  if (!isProductionDeliveryEnabled()) {
    const reason = process.env.NODE_ENV !== 'production'
      ? 'non-production'
      : emailMode() !== 'smtp' ? 'mock-mode' : 'missing-configuration'
    if (reason === 'missing-configuration') {
      throw serviceUnavailable('Email delivery is not configured.', {
        outcome: PROVIDER_OUTCOMES.CONFIRMED_UNSUCCESSFUL,
        code: 'EMAIL_DELIVERY_NOT_CONFIGURED',
      })
    }
    console.info('Email preview generated; no external email sent.', { template, reason })
    return {
      delivered: false,
      preview: true,
      outcome: PROVIDER_OUTCOMES.CONFIRMED_UNSUCCESSFUL,
      to,
      subject,
      html,
      text,
      attachments: providerAttachments,
    }
  }

  try {
    const port = Number(process.env.SMTP_PORT)
    const host = resolveSmtpHost()
    if (!host) {
      throw serviceUnavailable('Email delivery is not configured.', {
        outcome: PROVIDER_OUTCOMES.CONFIRMED_UNSUCCESSFUL,
        code: 'EMAIL_DELIVERY_NOT_CONFIGURED',
      })
    }
    const transporter = nodemailer.createTransport({
      host,
      port,
      ...(port === 587 ? { secure: false, requireTLS: true } : { secure: true }),
      auth: {
        user: process.env.SMTP_USER.trim(),
        pass: process.env.SMTP_PASS,
      },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 10_000,
    })
    const result = await transporter.sendMail({
      from: process.env.EMAIL_FROM.trim(),
      to,
      subject,
      html,
      text,
      attachments: providerAttachments.map(({ filename, content }) => ({
        filename,
        content: Buffer.from(content, 'base64'),
      })),
    })
    const accepted = Array.isArray(result.accepted)
      && result.accepted.some((recipient) => String(recipient).toLowerCase() === to.toLowerCase())
    if (!accepted) {
      console.error('Email provider rejected a message.', { template })
      throw serviceUnavailable('Email delivery failed.', {
        outcome: PROVIDER_OUTCOMES.CONFIRMED_UNSUCCESSFUL,
        code: 'EMAIL_PROVIDER_REJECTED',
      })
    }
    return { delivered: true, preview: false, outcome: PROVIDER_OUTCOMES.CONFIRMED_SUCCESS }
  } catch (error) {
    if (error.outcome) throw error
    const responseCode = Number(error.responseCode)
    const hasResponseCode = Number.isInteger(responseCode) && responseCode >= 400 && responseCode < 600
    const outcome = hasResponseCode && responseCode < 500
      ? PROVIDER_OUTCOMES.CONFIRMED_UNSUCCESSFUL
      : PROVIDER_OUTCOMES.UNKNOWN
    if (hasResponseCode) {
      console.error('Email provider rejected a message.', { template, responseCode })
    } else {
      console.error('Email provider request failed.', { template })
    }
    throw serviceUnavailable(
      outcome === PROVIDER_OUTCOMES.UNKNOWN
        ? 'Email delivery is temporarily unavailable.'
        : 'Email delivery failed.',
      {
        outcome,
        code: outcome === PROVIDER_OUTCOMES.UNKNOWN
          ? 'EMAIL_PROVIDER_OUTCOME_UNKNOWN'
          : 'EMAIL_PROVIDER_REJECTED',
      },
    )
  }
}

function createOrderEmailMessage({ event, order, customerName, to, attachments = [] }) {
  const { name, sections } = createOrderEmailDetails(order, customerName, event)
  let title
  let greeting = `Hello${name ? ` ${name}` : ''},`
  let paragraphs
  let subject
  let template
  let emailSections = sections
  let cta

  if (event === 'order_confirmation') {
    title = 'Your Order Has Been Confirmed'
    paragraphs = ['Thank you for shopping with UVS Prime. We have received your order and included its details below.']
    subject = 'Your Order Has Been Confirmed'
    template = 'order-confirmation'
    cta = orderCta('/account', 'View your orders')
  } else if (event === 'cod_confirmation') {
    if (order?.paymentMethod !== 'cod') throw new TypeError('A Cash on Delivery order is required.')
    title = 'Your Cash on Delivery Order Is Confirmed'
    paragraphs = ['Your Cash on Delivery order has been received. Payment is due when your order arrives.']
    subject = 'Your UVS Prime Cash on Delivery order'
    template = 'cod-order-confirmation'
    cta = orderCta('/account', 'View your orders')
  } else if (event === 'payment_success') {
    if (order?.paymentStatus !== 'paid') throw new TypeError('A paid order is required.')
    title = 'Payment Successful'
    paragraphs = ['Your payment has been recorded successfully. Thank you for your order.']
    subject = 'Payment Successful'
    template = 'payment-success'
    cta = orderCta('/account', 'View your orders')
  } else if (event === 'payment_failure') {
    if (!['failed', 'cancelled'].includes(order?.paymentStatus)) throw new TypeError('A failed or cancelled payment is required.')
    title = 'Payment Could Not Be Completed'
    paragraphs = ['We could not confirm payment for this order. The order details and current payment status are shown below.']
    subject = 'Payment Could Not Be Completed'
    template = 'payment-failure'
    cta = orderCta('/account', 'Review your order and payment options')
  } else if (event === 'cancellation') {
    if (order?.status !== 'cancelled') throw new TypeError('A cancelled order is required.')
    title = 'Your Order Has Been Cancelled'
    paragraphs = [`The current recorded order status is ${order.status || 'not available'}. Details available for this order are included below.`]
    subject = 'Your Order Has Been Cancelled'
    template = 'order-cancellation'
    cta = orderCta('/account', 'View your orders')
  } else if (event === 'refund') {
    if (order?.paymentStatus !== 'refunded') throw new TypeError('A refunded payment status is required.')
    paragraphs = [`The payment status currently recorded for your order is ${order.paymentStatus}. This message does not imply a refund amount or completion time.`]
    title = 'Refund Update for Your Order'
    subject = 'Refund Update for Your Order'
    template = 'refund-status'
    cta = orderCta('/account', 'View your orders')
  } else if (event === 'shipment') {
    const shipmentRows = [
      ...(order.shipmentStatus ? [{ label: 'Shipment status', value: order.shipmentStatus }] : []),
      ...(order.courierName ? [{ label: 'Carrier', value: order.courierName }] : []),
      ...(order.awbCode ? [{ label: 'Tracking number', value: order.awbCode }] : []),
    ]
    const trackingUrl = safeUrl(order.trackingUrl)
    title = 'A shipment update'
    paragraphs = ['Here is the latest shipment information available for your order.']
    subject = 'Shipment update from UVS Prime'
    template = 'shipment'
    emailSections = [...sections, ...(shipmentRows.length ? [{ title: 'Shipment details', rows: shipmentRows }] : [])]
    cta = trackingUrl ? { url: trackingUrl.href, label: 'Track your shipment' } : orderCta('/account', 'View your orders')
  } else if (event === 'delivery') {
    if (order?.status !== 'delivered') throw new TypeError('A delivered order is required.')
    title = 'Your Order Has Been Delivered'
    paragraphs = ['The order status is marked as delivered. We hope you enjoy your purchase.']
    subject = 'Your Order Has Been Delivered'
    template = 'delivery'
    cta = orderCta('/account', 'View your orders')
  } else {
    throw new TypeError('Unsupported order email event.')
  }

  const content = renderBrandedEmail({ title, greeting, paragraphs, sections: emailSections, cta })
  return {
    to: orderRecipient(order, to),
    subject,
    ...content,
    template,
    attachments,
  }
}

export function previewOrderEmail(options) {
  const { to, subject, html, text, attachments } = createOrderEmailMessage(options)
  if (typeof subject !== 'string' || !subject.trim() || /[\r\n]/.test(subject)
    || typeof html !== 'string' || !html || typeof text !== 'string' || !text) {
    throw new TypeError('Email subject, HTML, and text content are required.')
  }
  return {
    delivered: false,
    preview: true,
    outcome: PROVIDER_OUTCOMES.CONFIRMED_UNSUCCESSFUL,
    to,
    subject,
    html,
    text,
    attachments: encodeEmailAttachments(attachments),
  }
}

function createPasswordResetEmailMessage({ to, token, isAdmin = false }) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/i.test(token)) {
    throw new TypeError('A valid password reset token is required.')
  }

  let resetUrl = safeUrl(process.env.PASSWORD_RESET_URL?.trim(), { allowLocalHttp: true })
  if (!resetUrl) throw serviceUnavailable('Password reset URL is invalid.')
  resetUrl.searchParams.delete('token')
  resetUrl.hash = ''
  if (isAdmin) {
    resetUrl.pathname = '/admin/reset-password'
    resetUrl.search = ''
    resetUrl.hash = ''
  }
  const content = renderBrandedEmail({
    title: 'Reset Your Password',
    greeting: 'Hello,',
    paragraphs: [
      'We received a request to reset your UVS Prime password.',
      `Enter this one-time reset code on the reset page: ${token}`,
      'This code expires in 1 hour and can only be used once. If you did not request a reset, you can ignore this email.',
    ],
    cta: { url: resetUrl.href, label: 'Reset password' },
  })
  return {
    to,
    subject: 'Reset Your Password',
    ...content,
    template: 'password-reset',
  }
}

export function previewPasswordResetEmail(options) {
  const message = createPasswordResetEmailMessage(options)
  return {
    delivered: false,
    preview: true,
    outcome: PROVIDER_OUTCOMES.CONFIRMED_UNSUCCESSFUL,
    ...message,
  }
}

export async function sendPasswordResetEmail(options) {
  if (!passwordResetEmailConfigured()) {
    throw serviceUnavailable('Password reset email delivery is not configured.')
  }
  return sendEmail(createPasswordResetEmailMessage(options))
}

export async function sendOrderConfirmationEmail(options) {
  return sendEmail(createOrderEmailMessage({ ...options, event: 'order_confirmation' }))
}

export async function sendCodOrderConfirmationEmail(options) {
  return sendEmail(createOrderEmailMessage({ ...options, event: 'cod_confirmation' }))
}

export async function sendPaymentSuccessEmail(options) {
  return sendEmail(createOrderEmailMessage({ ...options, event: 'payment_success' }))
}

export async function sendPaymentFailureEmail(options) {
  return sendEmail(createOrderEmailMessage({ ...options, event: 'payment_failure' }))
}

export async function sendOrderCancellationEmail(options) {
  return sendEmail(createOrderEmailMessage({ ...options, event: 'cancellation' }))
}

export async function sendRefundEmail(options) {
  return sendEmail(createOrderEmailMessage({ ...options, event: 'refund' }))
}

export async function sendShipmentEmail(options) {
  return sendEmail(createOrderEmailMessage({ ...options, event: 'shipment' }))
}

export async function sendDeliveryEmail(options) {
  return sendEmail(createOrderEmailMessage({ ...options, event: 'delivery' }))
}

export async function dispatchCommissionUpdateNotification(
  categoryName,
  newRate,
  options = {},
) {
  const { prisma: providedPrisma, send = sendEmail } = options
  const prisma = providedPrisma === undefined
    ? (await import('./db.js')).prisma
    : providedPrisma
  const rate = Number(newRate)
  if (typeof categoryName !== 'string' || !categoryName.trim()
    || !Number.isFinite(rate) || rate < 0 || rate > 100
    || Math.abs(rate * 100 - Math.round(rate * 100)) > 1e-8) {
    throw new TypeError('A category name and valid commission rate are required.')
  }
  if (!prisma) throw serviceUnavailable('Vendor notification data is unavailable.')

  const vendors = await prisma.vendor.findMany({
    where: { status: 'ACTIVE' },
    select: {
      memberships: {
        where: { status: 'ACTIVE', revokedAt: null },
        select: { user: { select: { email: true } } },
      },
      applications: {
        where: { status: 'APPROVED' },
        select: { applicationData: true },
      },
    },
  })
  const recipients = new Set()
  for (const vendor of vendors) {
    for (const membership of vendor.memberships) {
      const email = membership.user?.email
      if (typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        recipients.add(email.toLowerCase())
      }
    }
    for (const application of vendor.applications) {
      const email = application.applicationData?.contactDetails?.email
      if (typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        recipients.add(email.toLowerCase())
      }
    }
  }

  const formattedRate = rate.toFixed(2)
  const safeCategoryName = categoryName.trim().replace(/[\r\n]+/g, ' ')
  const results = await Promise.allSettled([...recipients].map((to) => send({
    to,
    subject: `Commission rate updated for ${safeCategoryName}`,
    html: `<p>The marketplace commission rate for <strong>${escapeHtml(safeCategoryName)}</strong> is now <strong>${formattedRate}%</strong>.</p>`,
    text: `The marketplace commission rate for ${safeCategoryName} is now ${formattedRate}%.`,
    template: 'vendor-commission-update',
  })))
  const failedCount = results.filter((result) => result.status === 'rejected').length
  if (failedCount) {
    console.error('Vendor commission notifications were not all accepted.', { failedCount, recipientCount: recipients.size })
    throw serviceUnavailable('Commission notification delivery failed for some vendors.', {
      outcome: PROVIDER_OUTCOMES.UNKNOWN,
      code: 'COMMISSION_NOTIFICATION_INCOMPLETE',
    })
  }
  const deliveredCount = results.filter((result) => result.value?.delivered === true).length
  const previewCount = results.filter((result) => result.value?.preview === true).length
  return { recipientCount: recipients.size, deliveredCount, previewCount }
}
