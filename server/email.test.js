import assert from 'node:assert/strict'
import nodemailer from 'nodemailer'
import test from 'node:test'
import {
  passwordResetEmailConfigured,
  previewPasswordResetEmail,
  previewOrderEmail,
  sendCodOrderConfirmationEmail,
  sendDeliveryEmail,
  sendEmail,
  dispatchCommissionUpdateNotification,
  sendOrderCancellationEmail,
  sendOrderConfirmationEmail,
  sendPasswordResetEmail,
  sendPaymentFailureEmail,
  sendPaymentSuccessEmail,
  sendRefundEmail,
  sendShipmentEmail,
} from './email.js'
import { PROVIDER_OUTCOMES } from './provider-outcomes.js'

const ENVIRONMENT_KEYS = [
  'NODE_ENV',
  'VERCEL_ENV',
  'EMAIL_MODE',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_USER',
  'SMTP_PASS',
  'EMAIL_FROM',
  'PASSWORD_RESET_URL',
  'PUBLIC_SITE_URL',
  'EMAIL_LOGO_URL',
  'EMAIL_SUPPORT_EMAIL',
]

async function withEnvironment(values, operation) {
  const testValues = { PUBLIC_SITE_URL: 'https://shop.example.test', ...values }
  const original = new Map(ENVIRONMENT_KEYS.map((key) => [key, process.env[key]]))
  for (const key of ENVIRONMENT_KEYS) {
    if (Object.hasOwn(testValues, key)) {
      if (testValues[key] === undefined) delete process.env[key]
      else process.env[key] = testValues[key]
    }
  }
  try {
    return await operation()
  } finally {
    for (const [key, value] of original) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
}

async function withTransport(createTransport, operation) {
  const originalCreateTransport = nodemailer.createTransport
  nodemailer.createTransport = createTransport
  try {
    return await operation()
  } finally {
    nodemailer.createTransport = originalCreateTransport
  }
}

test('SMTP submission on port 587 requires STARTTLS before authentication', async () => {
  await withEnvironment({
    NODE_ENV: 'production', EMAIL_MODE: 'smtp', SMTP_PORT: '587',
    SMTP_USER: 'mailer@example.test', SMTP_PASS: 'test-only', EMAIL_FROM: 'store@example.test',
  }, () => withTransport((options) => {
    assert.equal(options.host, 'smtp.hostinger.com')
    assert.equal(options.port, 587)
    assert.equal(options.secure, false)
    assert.equal(options.requireTLS, true)
    return { sendMail: async (mail) => ({ accepted: [mail.to], rejected: [] }) }
  }, async () => {
    const result = await sendEmail({ to: 'buyer@example.test', subject: 'Order confirmed', html: '<p>Confirmed</p>', text: 'Confirmed' })
    assert.equal(result.delivered, true)
  }))
})

test('SMTP_HOST supports Gmail, Brevo, and Resend and rejects invalid hostnames', async () => {
  const providers = [
    { host: 'smtp.gmail.com', port: '465', secure: true, requireTLS: undefined, user: 'owner@gmail.com' },
    { host: 'smtp-relay.brevo.com', port: '587', secure: false, requireTLS: true, user: 'brevo-login@example.test' },
    { host: 'smtp.resend.com', port: '465', secure: true, requireTLS: undefined, user: 'resend' },
  ]
  for (const provider of providers) {
    await withEnvironment({
      NODE_ENV: 'production',
      EMAIL_MODE: 'smtp',
      SMTP_HOST: provider.host,
      SMTP_PORT: provider.port,
      SMTP_USER: provider.user,
      SMTP_PASS: 'synthetic-app-password',
      EMAIL_FROM: 'UVS Prime <no-reply@example.test>',
      PASSWORD_RESET_URL: 'https://uvs-frontend-preview.vercel.app/reset-password',
    }, () => withTransport((options) => {
      assert.equal(options.host, provider.host)
      assert.equal(options.port, Number(provider.port))
      assert.equal(options.secure, provider.secure)
      assert.equal(options.requireTLS, provider.requireTLS)
      assert.equal(options.auth.user, provider.user)
      return { sendMail: async (mail) => ({ accepted: [mail.to], rejected: [] }) }
    }, async () => {
      assert.equal(passwordResetEmailConfigured(), true)
      const result = await sendEmail({ to: 'buyer@example.test', subject: 'SMTP test', html: '<p>OK</p>', text: 'OK' })
      assert.equal(result.delivered, true)
    }))
  }

  for (const badHost of ['https://smtp.gmail.com', 'smtp.gmail.com:465', 'smtp gmail.com', 'smtp.gmail.com\r\n']) {
    await withEnvironment({
      NODE_ENV: 'production',
      EMAIL_MODE: 'smtp',
      SMTP_HOST: badHost,
      SMTP_PORT: '465',
      SMTP_USER: 'owner@gmail.com',
      SMTP_PASS: 'synthetic-app-password',
      EMAIL_FROM: 'UVS Prime <no-reply@example.test>',
      PASSWORD_RESET_URL: 'https://uvs-frontend-preview.vercel.app/reset-password',
    }, async () => {
      assert.equal(passwordResetEmailConfigured(), false)
    })
  }
})

const sampleOrder = {
  orderNumber: 'UVS-20261008-TEST',
  createdAt: '2026-10-08T10:00:00.000Z',
  contactEmail: 'buyer@example.test',
  paymentMethod: 'online',
  paymentStatus: 'processing',
  status: 'confirmed',
  subtotal: '2499.00',
  discount: '250.00',
  shipping: '0.00',
  total: '2249.00',
  shippingAddress: {
    fullName: 'Asha Buyer',
    line1: '12 Example Road',
    locality: 'Central',
    city: 'Pune',
    state: 'Maharashtra',
    pincode: '411001',
    phone: '+919999999999',
  },
  items: [{
    productName: 'Everyday Lamp',
    quantity: 2,
    unitPrice: '1249.50',
    lineTotal: '2499.00',
    productId: 'private-product-id',
    image: '/uploads/image/everyday-lamp.webp',
    gstRate: 18,
    taxableValue: '2117.80',
    gstAmount: '381.20',
  }],
  razorpayOrderId: 'provider-order-secret',
  razorpayPaymentId: 'payment-reference-123',
  user: { name: 'Asha Buyer', passwordHash: 'never-include-this' },
}

async function capturePreview(operation) {
  const originalInfo = console.info
  const logLines = []
  console.info = (...args) => logLines.push(args.join(' '))
  try {
    const result = await operation()
    return { result, logLines: logLines.join('\n') }
  } finally {
    console.info = originalInfo
  }
}

test('unconfigured and mock email safely produce previews without calling a provider', async () => {
  await withEnvironment({
    NODE_ENV: 'development',
    EMAIL_MODE: 'mock',
    SMTP_PORT: undefined,
    SMTP_USER: undefined,
    SMTP_PASS: undefined,
    EMAIL_FROM: undefined,
  }, async () => {
    await withTransport(() => {
      throw new Error('Mock mode must not create an SMTP transport.')
    }, async () => {
      assert.equal(passwordResetEmailConfigured(), false)
      const { result, logLines } = await capturePreview(() => sendEmail({
        to: 'buyer@example.test',
        subject: 'Preview only',
        html: '<p>Preview</p>',
        text: 'Preview',
      }))
      assert.equal(result.delivered, false)
      assert.equal(result.preview, true)
      assert.equal(result.to, 'buyer@example.test')
      assert.match(result.html, /Preview/)
      assert.match(logLines, /no external email sent/)
      assert.doesNotMatch(logLines, /buyer@example\.test/)
    })
  })
})

test('email rendering refuses to replace the original logo with a text logo when no public site URL is available', async () => {
  await withEnvironment({ NODE_ENV: 'production', PUBLIC_SITE_URL: undefined }, async () => {
    assert.throws(
      () => previewOrderEmail({
        event: 'order_confirmation',
        order: { contactEmail: 'buyer@example.test' },
      }),
      /public HTTPS site URL is required to render the original email logo/,
    )
  })
})

test('development cancellation previews work offline without a public site URL', async () => {
  await withEnvironment({
    NODE_ENV: 'development', EMAIL_MODE: 'mock', PUBLIC_SITE_URL: undefined,
  }, () => withTransport(() => assert.fail('Preview tried to contact SMTP'), async () => {
    const { result } = await capturePreview(() => sendOrderCancellationEmail({
      order: { ...sampleOrder, status: 'cancelled' },
    }))
    assert.equal(result.preview, true)
    assert.equal(result.delivered, false)
    assert.match(result.html, /\/Brand\/uvs-prime-logo\.png/)
  }))
})

test('password reset email delivers a one-time code without putting it in the reset URL', async () => {
  const token = 'a'.repeat(64)
  let transportOptions
  let sentMessage
  await withEnvironment({
    NODE_ENV: 'production',
    EMAIL_MODE: 'smtp',
    SMTP_PORT: '465',
    SMTP_USER: 'mailer@example.test',
    SMTP_PASS: 'synthetic-smtp-password',
    EMAIL_FROM: 'UVS Prime <no-reply@example.test>',
    PASSWORD_RESET_URL: 'https://shop.example.test/reset-password?source=email',
    EMAIL_SUPPORT_EMAIL: 'help@example.test',
  }, () => withTransport((options) => {
    transportOptions = options
    return {
      async sendMail(mail) {
        sentMessage = mail
        return { accepted: [mail.to], rejected: [] }
      },
    }
  }, async () => {
    assert.equal(passwordResetEmailConfigured(), true)
    const result = await sendPasswordResetEmail({ to: 'buyer@example.test', token, isAdmin: true })
    assert.deepEqual(transportOptions, {
      host: 'smtp.hostinger.com',
      port: 465,
      secure: true,
      auth: {
        user: 'mailer@example.test',
        pass: 'synthetic-smtp-password',
      },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 10_000,
    })
    assert.equal(result.delivered, true)
    assert.equal(result.preview, false)
    assert.equal(result.outcome, PROVIDER_OUTCOMES.CONFIRMED_SUCCESS)
    assert.equal(sentMessage.from, 'UVS Prime <no-reply@example.test>')
    assert.equal(sentMessage.to, 'buyer@example.test')
    assert.equal(sentMessage.subject, 'Reset Your Password')
    assert.match(sentMessage.html, /UVS Prime/)
    assert.match(sentMessage.html, /Reset password/)
    assert.match(sentMessage.html, /expires in 1 hour/)
    assert.match(sentMessage.text, new RegExp(token))
    assert.match(sentMessage.text, /one-time reset code/)
    assert.match(sentMessage.html, /\/admin\/reset-password/)
    assert.doesNotMatch(sentMessage.html, new RegExp(`token=${token}`))
    assert.doesNotMatch(sentMessage.text, new RegExp(`token=${token}`))
    assert.equal(sentMessage.html.includes('synthetic-smtp-password'), false)
    assert.equal(sentMessage.text.includes('synthetic-smtp-password'), false)
  }))
})

test('password reset preview reuses the rendered template without invoking email delivery', async () => {
  await withEnvironment({
    NODE_ENV: 'production',
    EMAIL_MODE: 'smtp',
    SMTP_PORT: '465',
    SMTP_USER: 'mailer@example.test',
    SMTP_PASS: 'synthetic-smtp-password',
    EMAIL_FROM: 'Preview <no-reply@example.test>',
    PASSWORD_RESET_URL: 'https://shop.example.test/reset-password',
  }, () => withTransport(() => {
    throw new Error('Preview must not create an SMTP transport.')
  }, async () => {
    const preview = previewPasswordResetEmail({
      to: 'preview@example.invalid',
      token: '0'.repeat(64),
    })
    assert.equal(preview.delivered, false)
    assert.equal(preview.preview, true)
    assert.equal(preview.template, 'password-reset')
    assert.match(preview.html, /Reset Your Password/)
    assert.match(preview.html, /one-time reset code/)
    assert.match(preview.html, /overflow-wrap:anywhere;word-break:break-word/)
  }))
})

test('missing password-reset configuration fails safely without a provider call', async () => {
  await withEnvironment({
    NODE_ENV: 'production',
    VERCEL_ENV: undefined,
    EMAIL_MODE: 'mock',
    SMTP_PORT: undefined,
    SMTP_USER: undefined,
    SMTP_PASS: undefined,
    EMAIL_FROM: undefined,
    PASSWORD_RESET_URL: undefined,
  }, async () => {
    let called = false
    const originalFetch = globalThis.fetch
    globalThis.fetch = async () => { called = true; throw new Error('Unexpected provider call.') }
    try {
      await assert.rejects(
        sendPasswordResetEmail({ to: 'buyer@example.test', token: 'b'.repeat(64) }),
        { status: 503 },
      )
      assert.equal(called, false)
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})

test('preview environment allows mock password reset without sending email or logging token', async () => {
  const token = 'c'.repeat(64)
  await withEnvironment({
    NODE_ENV: 'production',
    VERCEL_ENV: 'preview',
    EMAIL_MODE: 'mock',
    SMTP_PORT: undefined,
    SMTP_USER: undefined,
    SMTP_PASS: undefined,
    EMAIL_FROM: undefined,
    PASSWORD_RESET_URL: 'https://uvs-frontend-preview.vercel.app/reset-password',
    PUBLIC_SITE_URL: 'https://uvs-frontend-preview.vercel.app',
  }, async () => {
    await withTransport(() => {
      throw new Error('Preview mock mode must not create an SMTP transport.')
    }, async () => {
      assert.equal(passwordResetEmailConfigured(), true)
      const { result, logLines } = await capturePreview(() =>
        sendPasswordResetEmail({ to: 'buyer@example.test', token }))
      assert.equal(result.delivered, false)
      assert.equal(result.preview, true)
      assert.equal(result.subject, 'Reset Your Password')
      assert.match(logLines, /no external email sent/)
      assert.doesNotMatch(logLines, /buyer@example\.test/)
      assert.doesNotMatch(logLines, new RegExp(token))
    })
  })
})

test('production environment never enables mock password reset', async () => {
  await withEnvironment({
    NODE_ENV: 'production',
    VERCEL_ENV: 'production',
    EMAIL_MODE: 'mock',
    SMTP_PORT: undefined,
    SMTP_USER: undefined,
    SMTP_PASS: undefined,
    EMAIL_FROM: undefined,
    PASSWORD_RESET_URL: 'https://uvsprime.example.test/reset-password',
  }, async () => {
    assert.equal(passwordResetEmailConfigured(), false)
    await assert.rejects(
      sendPasswordResetEmail({ to: 'buyer@example.test', token: 'd'.repeat(64) }),
      { status: 503 },
    )
  })
})

test('order confirmation preview includes the original logo, recipient, order details, totals, and address', async () => {
  await withEnvironment({ NODE_ENV: 'test', EMAIL_MODE: 'mock', PUBLIC_SITE_URL: 'https://shop.example.test' }, async () => {
    const { result } = await capturePreview(() => sendOrderConfirmationEmail({ order: sampleOrder }))
    assert.equal(result.to, 'buyer@example.test')
    assert.equal(result.delivered, false)
    assert.equal(result.subject, 'Your Order Has Been Confirmed')
    assert.match(result.html, /src="https:\/\/shop\.example\.test\/Brand\/uvs-prime-logo\.png"/)
    assert.match(result.html, /<img src="https:\/\/shop\.example\.test\/Brand\/uvs-prime-logo\.png" width="160" height="107" alt="Original brand logo"/)
    assert.doesNotMatch(result.html, /<(?:span|strong)[^>]*>\s*UVS Prime\s*<\/(?:span|strong)>/i)
    assert.match(result.html, /src="https:\/\/shop\.example\.test\/uploads\/image\/everyday-lamp\.webp"/)
    assert.match(result.html, /role="presentation"/)
    assert.doesNotMatch(result.html, /<(?:div|section)\b/i)
    for (const expected of [
      'UVS Prime',
      'Asha Buyer',
      'UVS-20261008-TEST',
      'Everyday Lamp',
      'Qty 2',
      '₹1,249.50',
      '₹2,499.00',
      '₹250.00',
      'Complimentary',
      '₹2,249.00',
      '₹2,117.80',
      '₹381.20',
      'GST 18%',
      'online',
      '12 Example Road',
      'Pune',
    ]) assert.ok(result.html.includes(expected), `Expected email HTML to include ${expected}`)
    assert.equal(result.html.includes('passwordHash'), false)
    assert.equal(result.html.includes('never-include-this'), false)
    assert.equal(result.html.includes('provider-order-secret'), false)
    assert.equal(result.html.includes('private-product-id'), false)
    assert.match(result.html, /View your orders/)
  })
})

test('order email renders each ordered image and uses neutral fallbacks for unavailable images', async () => {
  await withEnvironment({ NODE_ENV: 'test', EMAIL_MODE: 'mock' }, async () => {
    const order = {
      ...sampleOrder,
      items: [
        sampleOrder.items[0],
        {
          productName: 'Second Product',
          quantity: 1,
          unitPrice: 500,
          lineTotal: 500,
          image: 'https://images.example.test/second-product.webp',
        },
        { productName: 'Local-only image', quantity: 1, unitPrice: 20, lineTotal: 20, image: 'http://localhost:4001/uploads/local.webp' },
        { productName: 'Signed image', quantity: 1, unitPrice: 30, lineTotal: 30, image: 'https://images.example.test/photo.webp?token=private-image-token' },
        { productName: '', quantity: 1, unitPrice: 30, lineTotal: 30 },
      ],
    }
    const preview = previewOrderEmail({ event: 'order_confirmation', order })
    assert.match(preview.html, /src="https:\/\/shop\.example\.test\/uploads\/image\/everyday-lamp\.webp"/)
    assert.match(preview.html, /src="https:\/\/images\.example\.test\/second-product\.webp"/)
    assert.match(preview.html, /Second Product/)
    assert.match(preview.html, /Local-only image/)
    assert.match(preview.html, /Signed image/)
    assert.match(preview.html, /<strong[^>]*>Item<\/strong>/)
    assert.doesNotMatch(preview.html, /src="http:\/\/localhost/)
    assert.doesNotMatch(preview.html, /private-image-token/)
    assert.match(preview.html, /bgcolor="#F1F5F9"/)
    assert.equal((preview.html.match(/<img src=/g) || []).length, 3)
  })
})

test('dedicated order preview matches the existing email template output', async () => {
  await withEnvironment({ NODE_ENV: 'test', EMAIL_MODE: 'mock', PUBLIC_SITE_URL: 'https://shop.example.test' }, async () => {
    const preview = previewOrderEmail({ event: 'order_confirmation', order: sampleOrder })
    const { result: existingPreview } = await capturePreview(() => sendOrderConfirmationEmail({ order: sampleOrder }))
    assert.deepEqual(preview, existingPreview)
    assert.equal(preview.delivered, false)
    assert.equal(preview.preview, true)
    assert.equal(preview.subject, 'Your Order Has Been Confirmed')
  })
})

test('dedicated order preview safely renders missing optional data', async () => {
  await withEnvironment({ NODE_ENV: 'test', EMAIL_MODE: undefined }, async () => {
    const preview = previewOrderEmail({
      event: 'order_confirmation',
      order: { contactEmail: 'buyer@example.test' },
    })
    assert.equal(preview.to, 'buyer@example.test')
    assert.match(preview.html, /Hello there,/)
    assert.match(preview.html, /Order number/)
    assert.match(preview.html, /Not available/)
    assert.deepEqual(preview.attachments, [])
  })
})

test('dedicated preview never calls an email provider under production delivery configuration', async () => {
  await withEnvironment({
    NODE_ENV: 'production',
    EMAIL_MODE: 'smtp',
    SMTP_PORT: '465',
    SMTP_USER: 'mailer@example.test',
    SMTP_PASS: 'synthetic-smtp-password',
    EMAIL_FROM: 'UVS Prime <no-reply@example.test>',
  }, () => withTransport(() => {
    throw new Error('Preview must not create an SMTP transport.')
  }, async () => {
      const preview = previewOrderEmail({
        event: 'payment_success',
        order: { ...sampleOrder, paymentStatus: 'paid' },
      })
      assert.equal(preview.preview, true)
      assert.equal(preview.delivered, false)
      assert.match(preview.html, /Payment Successful/)
  }))
})

test('order confirmation email preview includes a generated invoice attachment', async () => {
  await withEnvironment({ NODE_ENV: 'test', EMAIL_MODE: 'mock' }, async () => {
    const pdf = Buffer.from('%PDF-1.4 test invoice')
    const { result } = await capturePreview(() => sendOrderConfirmationEmail({
      order: sampleOrder,
      attachments: [{ filename: 'UVS-Prime-Invoice-UVS-TEST.pdf', content: pdf }],
    }))
    assert.equal(result.attachments.length, 1)
    assert.equal(result.attachments[0].filename, 'UVS-Prime-Invoice-UVS-TEST.pdf')
    assert.equal(Buffer.from(result.attachments[0].content, 'base64').toString(), pdf.toString())
    assert.equal(result.delivered, false)
  })
})

test('customer and product values are HTML-escaped in generated messages', async () => {
  await withEnvironment({ NODE_ENV: 'test', EMAIL_MODE: 'mock' }, async () => {
    const unsafeOrder = {
      ...sampleOrder,
      user: { name: '<script>alert("customer")</script>' },
      items: [{ ...sampleOrder.items[0], productName: '<img src=x onerror=alert(1)>' }],
    }
    const { result } = await capturePreview(() => sendOrderConfirmationEmail({ order: unsafeOrder }))
    assert.match(result.html, /&lt;script&gt;alert\(&quot;customer&quot;\)&lt;\/script&gt;/)
    assert.match(result.html, /&lt;img src=x onerror=alert\(1\)&gt;/)
    assert.doesNotMatch(result.html, /<script>|<img src=x/)
  })
})

test('payment success template renders payment status and order summary', async () => {
  await withEnvironment({ NODE_ENV: 'test', EMAIL_MODE: 'mock', PUBLIC_SITE_URL: 'https://shop.example.test' }, async () => {
    const { result } = await capturePreview(() => sendPaymentSuccessEmail({
      order: { ...sampleOrder, paymentStatus: 'paid' },
    }))
    assert.match(result.html, /Payment Successful/)
    assert.match(result.html, /paid/)
    assert.match(result.html, /UVS-20261008-TEST/)
    assert.match(result.html, /₹2,249\.00/)
    assert.match(result.html, /Payment amount/)
    assert.match(result.html, /Payment reference/)
    assert.match(result.html, /payment-reference-123/)
  })
})

test('payment failure template shows failure state and only uses the supported account retry destination', async () => {
  await withEnvironment({ NODE_ENV: 'test', EMAIL_MODE: 'mock', PUBLIC_SITE_URL: 'https://shop.example.test/base' }, async () => {
    const failedOrder = { ...sampleOrder, paymentStatus: 'failed' }
    const { result } = await capturePreview(() => sendPaymentFailureEmail({ order: failedOrder }))
    assert.match(result.html, /Payment Could Not Be Completed/)
    assert.match(result.html, /failed/)
    assert.match(result.html, /Review your order and payment options/)
    assert.match(result.html, /https:\/\/shop\.example\.test\/account/)
    assert.doesNotMatch(result.html, /razorpayOrderId|provider-order-secret/)
  })
})

test('COD confirmation states payment is due on delivery', async () => {
  await withEnvironment({ NODE_ENV: 'test', EMAIL_MODE: 'mock' }, async () => {
    const { result } = await capturePreview(() => sendCodOrderConfirmationEmail({
      order: { ...sampleOrder, paymentMethod: 'cod', codFee: '40.00', total: '2289.00' },
    }))
    assert.match(result.html, /Cash on Delivery Order Is Confirmed/)
    assert.match(result.html, /Payment method/)
    assert.match(result.html, /Cash on Delivery/)
    assert.match(result.html, /COD fee/)
    assert.match(result.html, /₹40\.00/)
    assert.match(result.text, /Payment is due when your order arrives/)
  })
})

test('shipment template includes available tracking data and rejects unsafe tracking URLs', async () => {
  await withEnvironment({ NODE_ENV: 'test', EMAIL_MODE: 'mock', PUBLIC_SITE_URL: 'https://shop.example.test' }, async () => {
    const shipmentOrder = {
      ...sampleOrder,
      shipmentStatus: 'in_transit',
      courierName: 'Example Carrier',
      awbCode: 'AWB-123',
      trackingUrl: 'https://tracking.example.test/AWB-123',
    }
    const { result } = await capturePreview(() => sendShipmentEmail({ order: shipmentOrder }))
    assert.match(result.html, /in_transit/)
    assert.match(result.html, /Example Carrier/)
    assert.match(result.html, /AWB-123/)
    assert.match(result.html, /https:\/\/tracking\.example\.test\/AWB-123/)
    const unsafeResult = await sendShipmentEmail({ order: { ...shipmentOrder, trackingUrl: 'javascript:alert(1)' } })
    assert.doesNotMatch(unsafeResult.html, /javascript:alert/)
    assert.match(unsafeResult.html, /View your orders/)
  })
})

test('delivery template states delivered and includes order summary', async () => {
  await withEnvironment({ NODE_ENV: 'test', EMAIL_MODE: 'mock' }, async () => {
    const { result } = await capturePreview(() => sendDeliveryEmail({
      order: { ...sampleOrder, status: 'delivered' },
    }))
    assert.match(result.html, /Your Order Has Been Delivered/)
    assert.match(result.html, /UVS-20261008-TEST/)
    assert.match(result.html, /Everyday Lamp/)
  })
})

test('cancellation and refund templates use only available order/payment state', async () => {
  await withEnvironment({ NODE_ENV: 'test', EMAIL_MODE: 'mock' }, async () => {
    const cancellation = await sendOrderCancellationEmail({
      order: { ...sampleOrder, status: 'cancelled' },
    })
    assert.match(cancellation.html, /current recorded order status is cancelled/)

    const refund = await sendRefundEmail({
      order: { ...sampleOrder, paymentStatus: 'refunded' },
    })
    assert.match(refund.html, /payment status currently recorded .* refunded/)
    assert.match(refund.html, /does not imply a refund amount or completion time/)
    assert.doesNotMatch(refund.html, /Refund amount<\/td>/)
  })
})

test('event-specific templates reject fabricated payment, cancellation, refund, delivery, and COD states', async () => {
  await withEnvironment({ NODE_ENV: 'test', EMAIL_MODE: 'mock' }, async () => {
    await assert.rejects(sendPaymentSuccessEmail({ order: sampleOrder }), /paid order is required/)
    await assert.rejects(sendPaymentFailureEmail({ order: sampleOrder }), /failed or cancelled payment is required/)
    await assert.rejects(sendCodOrderConfirmationEmail({ order: sampleOrder }), /Cash on Delivery order is required/)
    await assert.rejects(sendOrderCancellationEmail({ order: sampleOrder }), /cancelled order is required/)
    await assert.rejects(sendRefundEmail({ order: sampleOrder }), /refunded payment status is required/)
    await assert.rejects(sendDeliveryEmail({ order: sampleOrder }), /delivered order is required/)
  })
})

test('SMTP failures are masked and logs omit credentials, recipient, and message data', async () => {
  const originalError = console.error
  const logLines = []
  console.error = (...args) => logLines.push(args.join(' '))
  await withEnvironment({
    NODE_ENV: 'production',
    EMAIL_MODE: 'smtp',
    SMTP_PORT: '465',
    SMTP_USER: 'mailer@example.test',
    SMTP_PASS: 'provider-secret-password',
    EMAIL_FROM: 'UVS Prime <no-reply@example.test>',
  }, () => withTransport(() => ({
    async sendMail() {
      throw new Error('provider-secret-password buyer@example.test reset-token-value')
    },
  }), async () => {
    try {
      await assert.rejects(
        sendEmail({
          to: 'buyer@example.test',
          subject: 'Private order information',
          html: '<p>Private customer data</p>',
          text: 'Private customer data',
          template: 'test',
        }),
        (error) => error.status === 503 && error.message === 'Email delivery is temporarily unavailable.',
      )
      const logs = logLines.join('\n')
      assert.match(logs, /Email provider request failed/)
      assert.doesNotMatch(logs, /provider-secret-password|buyer@example\.test|reset-token-value|Private customer data/)
    } finally {
      console.error = originalError
    }
  }))
})

test('SMTP results distinguish accepted mail, rejected recipients, and uncertain outcomes', async () => {
  await withEnvironment({
    NODE_ENV: 'production',
    EMAIL_MODE: 'smtp',
    SMTP_PORT: '465',
    SMTP_USER: 'mailer@example.test',
    SMTP_PASS: 'synthetic-smtp-password',
    EMAIL_FROM: 'UVS Prime <no-reply@example.test>',
  }, () => withTransport(() => ({
    async sendMail() {
      return { accepted: ['buyer@example.test'], rejected: [] }
    },
  }), async () => {
    assert.deepEqual(await sendEmail({
      to: 'buyer@example.test',
      subject: 'SMTP success',
      html: '<p>Test</p>',
      text: 'Test',
    }), {
      delivered: true,
      preview: false,
      outcome: PROVIDER_OUTCOMES.CONFIRMED_SUCCESS,
    })
  }))

  const originalError = console.error
  console.error = () => {}
  try {
    await withEnvironment({
      NODE_ENV: 'production',
      EMAIL_MODE: 'smtp',
      SMTP_PORT: '465',
      SMTP_USER: 'mailer@example.test',
      SMTP_PASS: 'synthetic-smtp-password',
      EMAIL_FROM: 'UVS Prime <no-reply@example.test>',
    }, () => withTransport(() => ({
      async sendMail() {
        return { accepted: [], rejected: ['buyer@example.test'] }
      },
    }), async () => {
      await assert.rejects(sendEmail({
        to: 'buyer@example.test',
        subject: 'SMTP rejection',
        html: '<p>Test</p>',
        text: 'Test',
      }), (error) => error.outcome === PROVIDER_OUTCOMES.CONFIRMED_UNSUCCESSFUL
        && error.code === 'EMAIL_PROVIDER_REJECTED')
    }))

    await withEnvironment({
      NODE_ENV: 'production',
      EMAIL_MODE: 'smtp',
      SMTP_PORT: '465',
      SMTP_USER: 'mailer@example.test',
      SMTP_PASS: 'synthetic-smtp-password',
      EMAIL_FROM: 'UVS Prime <no-reply@example.test>',
    }, () => withTransport(() => ({
      async sendMail() {
        throw Object.assign(new Error('SMTP rejected message'), { responseCode: 450 })
      },
    }), async () => {
      await assert.rejects(sendEmail({
        to: 'buyer@example.test',
        subject: 'SMTP temporary rejection',
        html: '<p>Test</p>',
        text: 'Test',
      }), (error) => error.outcome === PROVIDER_OUTCOMES.CONFIRMED_UNSUCCESSFUL
        && error.code === 'EMAIL_PROVIDER_REJECTED')
    }))

    for (const sendMail of [
      async () => { throw Object.assign(new Error('SMTP server error'), { responseCode: 550 }) },
      async () => { throw new Error('Connection interrupted') },
    ]) {
      await withEnvironment({
        NODE_ENV: 'production',
        EMAIL_MODE: 'smtp',
        SMTP_PORT: '465',
        SMTP_USER: 'mailer@example.test',
        SMTP_PASS: 'synthetic-smtp-password',
        EMAIL_FROM: 'UVS Prime <no-reply@example.test>',
      }, () => withTransport(() => ({ sendMail }), async () => {
        await assert.rejects(sendEmail({
          to: 'buyer@example.test',
          subject: 'Uncertain SMTP outcome',
          html: '<p>Test</p>',
          text: 'Test',
        }), (error) => error.outcome === PROVIDER_OUTCOMES.UNKNOWN
          && error.code === 'EMAIL_PROVIDER_OUTCOME_UNKNOWN')
      }))
    }
  } finally {
    console.error = originalError
  }
})

test('commission update notifications include distinct emails from active vendors only', async () => {
  let query
  const sent = []
  const prisma = {
    vendor: {
      async findMany(args) {
        query = args
        return [
          {
            memberships: [{ user: { email: 'owner@example.test' } }],
            applications: [{ applicationData: { contactDetails: { email: 'owner@example.test' } } }],
          },
          {
            memberships: [{ user: { email: 'second@example.test' } }],
            applications: [{ applicationData: { contactDetails: { email: 'contact@example.test' } } }],
          },
        ]
      },
    },
  }

  const result = await dispatchCommissionUpdateNotification('Home & Lighting', '15.50', {
    prisma,
    async send(message) { sent.push(message); return { delivered: true } },
  })

  assert.deepEqual(query.where, { status: 'ACTIVE' })
  assert.deepEqual(query.select.memberships.where, { status: 'ACTIVE', revokedAt: null })
  assert.equal(result.recipientCount, 3)
  assert.equal(result.deliveredCount, 3)
  assert.equal(result.previewCount, 0)
  assert.deepEqual(sent.map((message) => message.to).sort(), [
    'contact@example.test',
    'owner@example.test',
    'second@example.test',
  ])
  assert.equal(sent[0].subject, 'Commission rate updated for Home & Lighting')
  assert.match(sent[0].html, /Home &amp; Lighting/)
  assert.match(sent[0].text, /15\.50%/)
})

test('commission update notification reports partial delivery failures', async () => {
  const prisma = {
    vendor: {
      async findMany() {
        return [{
          memberships: [
            { user: { email: 'first@example.test' } },
            { user: { email: 'second@example.test' } },
          ],
          applications: [],
        }]
      },
    },
  }
  const originalError = console.error
  console.error = () => {}
  try {
    await assert.rejects(dispatchCommissionUpdateNotification('Home', 12, {
      prisma,
      async send({ to }) {
        if (to === 'second@example.test') throw new Error('test SMTP failure')
        return { delivered: true }
      },
    }), (error) => error.status === 503 && error.code === 'COMMISSION_NOTIFICATION_INCOMPLETE')
  } finally {
    console.error = originalError
  }
})

test('SMTP attachments are sent as binary buffers', async () => {
  const pdf = Buffer.from('%PDF-1.4 invoice')
  let sentMessage
  await withEnvironment({
    NODE_ENV: 'production',
    EMAIL_MODE: 'smtp',
    SMTP_PORT: '465',
    SMTP_USER: 'mailer@example.test',
    SMTP_PASS: 'synthetic-smtp-password',
    EMAIL_FROM: 'UVS Prime <no-reply@example.test>',
  }, () => withTransport(() => ({
    async sendMail(message) {
      sentMessage = message
      return { accepted: [message.to], rejected: [] }
    },
  }), async () => {
    await sendEmail({
      to: 'buyer@example.test',
      subject: 'Invoice',
      html: '<p>Invoice</p>',
      text: 'Invoice',
      attachments: [{ filename: 'invoice.pdf', content: pdf }],
    })
  }))
  assert.equal(sentMessage.attachments[0].filename, 'invoice.pdf')
  assert.ok(Buffer.isBuffer(sentMessage.attachments[0].content))
  assert.deepEqual(sentMessage.attachments[0].content, pdf)
})
