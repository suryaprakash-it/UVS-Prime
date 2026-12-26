import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import test from 'node:test'
import {
  createRazorpayOrder,
  fetchRazorpayTestOrder,
  razorpayEnabled,
  razorpayOrderExpiryDate,
  verifyRazorpayPayment,
  verifyRazorpayWebhook,
} from './payment.js'

const PAYMENT_CONFIGURATION_KEYS = [
  'NODE_ENV',
  'VERCEL_ENV',
  'RAZORPAY_ENV',
  'RAZORPAY_CAPTURE_MODE',
  'RAZORPAY_TEST_KEY_ID',
  'RAZORPAY_TEST_KEY_SECRET',
  'RAZORPAY_TEST_WEBHOOK_SECRET',
  'RAZORPAY_LIVE_KEY_ID',
  'RAZORPAY_LIVE_KEY_SECRET',
  'RAZORPAY_LIVE_WEBHOOK_SECRET',
  'RAZORPAY_KEY_ID',
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
]

function savePaymentConfiguration(context) {
  const originals = Object.fromEntries(PAYMENT_CONFIGURATION_KEYS.map((key) => [key, process.env[key]]))
  context.after(() => {
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  })
}

function configureTestRazorpay() {
  for (const key of PAYMENT_CONFIGURATION_KEYS) delete process.env[key]
  process.env.NODE_ENV = 'test'
  process.env.RAZORPAY_ENV = 'test'
  process.env.RAZORPAY_CAPTURE_MODE = 'automatic'
  process.env.RAZORPAY_TEST_KEY_ID = 'rzp_test_key'
  process.env.RAZORPAY_TEST_KEY_SECRET = 'test-secret'
  process.env.RAZORPAY_TEST_WEBHOOK_SECRET = 'webhook-secret-for-tests'
}

test('Razorpay signatures must be exactly 64 hexadecimal characters', async (context) => {
  savePaymentConfiguration(context)
  configureTestRazorpay()
  const body = Buffer.from('{"event":"payment.captured"}')
  const webhookSignature = createHmac('sha256', process.env.RAZORPAY_TEST_WEBHOOK_SECRET).update(body).digest('hex')
  assert.equal(verifyRazorpayWebhook(body, webhookSignature), true)
  for (const signature of [`${webhookSignature}z`, `${webhookSignature}0`, `${webhookSignature}\n`, ` ${webhookSignature}`, '', null]) {
    assert.equal(verifyRazorpayWebhook(body, signature), false)
  }

  const paymentSignature = createHmac('sha256', process.env.RAZORPAY_TEST_KEY_SECRET)
    .update('order_test|pay_test').digest('hex')
  const originalFetch = globalThis.fetch
  context.after(() => { globalThis.fetch = originalFetch })
  globalThis.fetch = async () => { throw new Error('Malformed signatures must not reach the provider') }
  for (const signature of [`${paymentSignature}z`, `${paymentSignature}0`, `${paymentSignature}\n`, '', null]) {
    assert.equal(await verifyRazorpayPayment({ gatewayOrderId: 'order_test', paymentId: 'pay_test', signature, expectedAmount: 100 }), false)
  }
})

test('local payment expiry remains configurable and order creation sends only supported fields', async (context) => {
  savePaymentConfiguration(context)
  const originalExpiry = process.env.RAZORPAY_ORDER_EXPIRY_SECONDS
  const originalFetch = globalThis.fetch
  context.after(() => {
    globalThis.fetch = originalFetch
    if (originalExpiry === undefined) delete process.env.RAZORPAY_ORDER_EXPIRY_SECONDS
    else process.env.RAZORPAY_ORDER_EXPIRY_SECONDS = originalExpiry
  })
  configureTestRazorpay()
  process.env.RAZORPAY_ORDER_EXPIRY_SECONDS = '1200'
  const expiry = razorpayOrderExpiryDate()
  const now = Date.now()
  assert.ok(expiry.getTime() >= now + 1199000)
  assert.ok(expiry.getTime() <= now + 1201000)

  let requestBody
  globalThis.fetch = async (_url, options) => {
    requestBody = JSON.parse(options.body)
    return new Response(JSON.stringify({
      id: 'order_test',
      amount: 15000,
      currency: 'INR',
      receipt: 'UVS-TEST',
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }
  await createRazorpayOrder({ orderNumber: 'UVS-TEST', amount: 15000 })
  assert.deepEqual(requestBody, {
    amount: 15000,
    currency: 'INR',
    receipt: 'UVS-TEST',
  })
})

test('Razorpay order creation quarantines network timeouts without leaking provider details', async (context) => {
  savePaymentConfiguration(context)
  configureTestRazorpay()
  const originalFetch = globalThis.fetch
  const originalConsoleError = console.error
  const messages = []
  context.after(() => {
    globalThis.fetch = originalFetch
    console.error = originalConsoleError
  })
  const privateDetail = 'synthetic-timeout-detail'
  globalThis.fetch = async (_url, options) => {
    assert.ok(options.signal)
    throw Object.assign(new Error(privateDetail), { name: 'TimeoutError' })
  }
  console.error = (...args) => messages.push(args.join(' '))

  await assert.rejects(
    createRazorpayOrder({ orderNumber: 'UVS-TEST', amount: 15000 }),
    (error) => error.code === 'RAZORPAY_PROVIDER_OUTCOME_UNKNOWN'
      && error.status === 503
      && !error.message.includes(privateDetail),
  )
  assert.equal(messages.join(' ').includes(privateDetail), false)
})

test('Test order lookup is read-only, verifies associated payments, and returns a sanitized snapshot', async (context) => {
  savePaymentConfiguration(context)
  configureTestRazorpay()
  const originalFetch = globalThis.fetch
  const requests = []
  context.after(() => { globalThis.fetch = originalFetch })
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url: String(url), options })
    const payload = String(url).endsWith('/payments')
      ? {
          items: [{
            id: 'pay_diagnostic',
            order_id: 'order_diagnostic',
            amount: 100,
            currency: 'INR',
            status: 'failed',
            captured: false,
            created_at: 1700000000,
            contact: 'must-not-be-returned',
          }],
        }
      : {
          id: 'order_diagnostic',
          amount: 100,
          currency: 'INR',
          status: 'attempted',
          amount_paid: 0,
          amount_due: 100,
          attempts: 1,
        }
    return new Response(JSON.stringify(payload), { status: 200 })
  }

  const snapshot = await fetchRazorpayTestOrder('order_diagnostic')

  assert.deepEqual(snapshot.order, {
    id: 'order_diagnostic',
    amountInr: 1,
    currency: 'INR',
    status: 'attempted',
    amountPaidInr: 0,
    amountDueInr: 1,
    attempts: 1,
  })
  assert.deepEqual(snapshot.paymentAttempts, [{
    id: 'pay_diagnostic',
    status: 'failed',
    amountInr: 1,
    currency: 'INR',
    captured: false,
    createdAt: 1700000000,
  }])
  assert.equal(JSON.stringify(snapshot).includes('must-not-be-returned'), false)
  assert.equal(requests.length, 2)
  assert.deepEqual(requests.map(({ options }) => options.method || 'GET'), ['GET', 'GET'])
})

test('Test order lookup rejects Live mode, malformed identifiers, and conflicting provider evidence', async (context) => {
  savePaymentConfiguration(context)
  configureTestRazorpay()
  const originalFetch = globalThis.fetch
  let providerCalls = 0
  context.after(() => { globalThis.fetch = originalFetch })
  globalThis.fetch = async () => {
    providerCalls += 1
    return new Response(JSON.stringify({}), { status: 200 })
  }

  await assert.rejects(fetchRazorpayTestOrder('not-an-order'), (error) => error.code === 'RAZORPAY_ORDER_ID_INVALID')
  assert.equal(providerCalls, 0)

  process.env.NODE_ENV = 'production'
  process.env.VERCEL_ENV = 'production'
  process.env.RAZORPAY_ENV = 'live'
  process.env.RAZORPAY_LIVE_KEY_ID = 'rzp_live_synthetic'
  process.env.RAZORPAY_LIVE_KEY_SECRET = 'synthetic-live-key'
  process.env.RAZORPAY_LIVE_WEBHOOK_SECRET = 'synthetic-live-webhook'
  delete process.env.RAZORPAY_TEST_KEY_ID
  delete process.env.RAZORPAY_TEST_KEY_SECRET
  delete process.env.RAZORPAY_TEST_WEBHOOK_SECRET
  await assert.rejects(fetchRazorpayTestOrder('order_diagnostic'), (error) => error.status === 503)
  assert.equal(providerCalls, 0)
})

test('Razorpay order creation classifies non-2xx responses as uncertain', async (context) => {
  savePaymentConfiguration(context)
  configureTestRazorpay()
  const originalFetch = globalThis.fetch
  const originalConsoleError = console.error
  const messages = []
  context.after(() => {
    globalThis.fetch = originalFetch
    console.error = originalConsoleError
  })
  const privateDetail = 'synthetic-provider-response-detail'
  console.error = (...args) => messages.push(args.join(' '))

  for (const status of [400, 503]) {
    globalThis.fetch = async () => new Response(JSON.stringify({
      error: { code: privateDetail, description: privateDetail },
    }), { status, headers: { 'Content-Type': 'application/json' } })
    await assert.rejects(
      createRazorpayOrder({ orderNumber: 'UVS-TEST', amount: 15000 }),
      (error) => error.code === 'RAZORPAY_PROVIDER_OUTCOME_UNKNOWN' && error.status === 503,
    )
  }
  assert.equal(messages.join(' ').includes(privateDetail), false)
})

test('Razorpay order creation quarantines malformed and mismatched provider responses', async (context) => {
  savePaymentConfiguration(context)
  configureTestRazorpay()
  const originalFetch = globalThis.fetch
  context.after(() => { globalThis.fetch = originalFetch })

  for (const response of [
    new Response('{not-json', { status: 200 }),
    new Response(JSON.stringify({ amount: 15000, currency: 'INR' }), { status: 200 }),
    new Response(JSON.stringify({ id: 12345, amount: 15000, currency: 'INR' }), { status: 200 }),
    new Response(JSON.stringify({ id: 'order_test', amount: 14999, currency: 'INR' }), { status: 200 }),
    new Response(JSON.stringify({ id: 'order_test', amount: 15000, currency: 'USD' }), { status: 200 }),
    new Response(JSON.stringify({ id: 'order_test', amount: 15000, currency: 'INR' }), { status: 200 }),
    new Response(JSON.stringify({
      id: 'order_test',
      amount: 15000,
      currency: 'INR',
      receipt: 'different-receipt',
    }), { status: 200 }),
  ]) {
    globalThis.fetch = async () => response.clone()
    await assert.rejects(
      createRazorpayOrder({ orderNumber: 'UVS-TEST', amount: 15000 }),
      (error) => error.code === 'RAZORPAY_PROVIDER_OUTCOME_UNKNOWN'
        && error.status === 503
        && !error.message.includes('order_test'),
    )
  }
})

test('rejects payment signatures that do not match the Razorpay order', async (context) => {
  savePaymentConfiguration(context)
  configureTestRazorpay()
  const result = await verifyRazorpayPayment({
    gatewayOrderId: 'order_expected',
    paymentId: 'pay_test',
    signature: '0'.repeat(64),
    expectedAmount: 15000,
  })
  assert.equal(result, false)
})

test('verifies a signed Razorpay webhook and rejects a tampered payload', (context) => {
  savePaymentConfiguration(context)
  configureTestRazorpay()
  const body = Buffer.from('{"event":"payment.captured"}')
  const signature = createHmac('sha256', process.env.RAZORPAY_TEST_WEBHOOK_SECRET).update(body).digest('hex')
  assert.equal(verifyRazorpayWebhook(body, signature), true)
  assert.equal(verifyRazorpayWebhook(Buffer.from('{"event":"payment.failed"}'), signature), false)
  assert.equal(verifyRazorpayWebhook(body, `${signature.slice(1)}0`), false)
})

test('Preview webhook verification uses the Test secret with production NODE_ENV', (context) => {
  savePaymentConfiguration(context)
  configureTestRazorpay()
  process.env.NODE_ENV = 'production'
  process.env.VERCEL_ENV = 'preview'
  const body = Buffer.from('{"event":"payment.captured"}')
  const signature = createHmac('sha256', process.env.RAZORPAY_TEST_WEBHOOK_SECRET).update(body).digest('hex')

  assert.equal(razorpayEnabled(), true)
  assert.equal(verifyRazorpayWebhook(body, signature), true)
})

test('Production webhook verification rejects Test credentials and signing secret', (context) => {
  savePaymentConfiguration(context)
  configureTestRazorpay()
  process.env.NODE_ENV = 'production'
  process.env.VERCEL_ENV = 'production'
  const body = Buffer.from('{"event":"payment.captured"}')
  const signature = createHmac('sha256', process.env.RAZORPAY_TEST_WEBHOOK_SECRET).update(body).digest('hex')

  assert.equal(razorpayEnabled(), false)
  assert.equal(verifyRazorpayWebhook(body, signature), false)
})

test('requires a captured payment with the exact server-calculated amount', async (context) => {
  savePaymentConfiguration(context)
  configureTestRazorpay()
  const orderId = 'order_test'
  const paymentId = 'pay_test'
  const signature = createHmac('sha256', process.env.RAZORPAY_TEST_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest('hex')
  const originalFetch = globalThis.fetch
  let providerPayment = {
    id: paymentId,
    order_id: orderId,
    amount: 15000,
    currency: 'INR',
    status: 'captured',
  }
  context.after(() => { globalThis.fetch = originalFetch })
  globalThis.fetch = async () => new Response(JSON.stringify(providerPayment), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })

  assert.equal(await verifyRazorpayPayment({
    gatewayOrderId: orderId,
    paymentId,
    signature,
    expectedAmount: 15000,
  }), true)
  await assert.rejects(verifyRazorpayPayment({
    gatewayOrderId: orderId,
    paymentId,
    signature,
    expectedAmount: 14999,
  }), (error) => error.code === 'RAZORPAY_PAYMENT_EVIDENCE_CONFLICT')
  providerPayment = { ...providerPayment, currency: 'USD' }
  await assert.rejects(verifyRazorpayPayment({
    gatewayOrderId: orderId,
    paymentId,
    signature,
    expectedAmount: 15000,
  }), (error) => error.code === 'RAZORPAY_PAYMENT_EVIDENCE_CONFLICT')
})

test('malformed provider payment lookup is treated as an unresolved outcome', async (context) => {
  savePaymentConfiguration(context)
  configureTestRazorpay()
  const originalFetch = globalThis.fetch
  context.after(() => { globalThis.fetch = originalFetch })
  const paymentId = 'pay_malformed'
  const signature = createHmac('sha256', process.env.RAZORPAY_TEST_KEY_SECRET)
    .update(`order_malformed|${paymentId}`)
    .digest('hex')
  globalThis.fetch = async () => new Response('{not-json', { status: 200 })

  await assert.rejects(
    verifyRazorpayPayment({
      gatewayOrderId: 'order_malformed',
      paymentId,
      signature,
      expectedAmount: 15000,
    }),
    (error) => error.code === 'RAZORPAY_PROVIDER_OUTCOME_UNKNOWN' && error.status === 503,
  )
})

test('a provider-confirmed failed payment is distinct from an invalid signature', async (context) => {
  savePaymentConfiguration(context)
  configureTestRazorpay()
  const orderId = 'order_failed'
  const paymentId = 'pay_failed'
  const signature = createHmac('sha256', process.env.RAZORPAY_TEST_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest('hex')
  const originalFetch = globalThis.fetch
  context.after(() => { globalThis.fetch = originalFetch })
  globalThis.fetch = async () => new Response(JSON.stringify({
    id: paymentId,
    order_id: orderId,
    amount: 15000,
    currency: 'INR',
    status: 'failed',
  }), { status: 200, headers: { 'Content-Type': 'application/json' } })

  await assert.rejects(
    verifyRazorpayPayment({
      gatewayOrderId: orderId,
      paymentId,
      signature,
      expectedAmount: 15000,
    }),
    (error) => error.code === 'RAZORPAY_PAYMENT_FAILED' && error.status === 409,
  )
})

test('does not capture an authorized payment until provider capture behavior is confirmed', async (context) => {
  savePaymentConfiguration(context)
  configureTestRazorpay()
  const orderId = 'order_authorized'
  const paymentId = 'pay_authorized'
  const expectedAmount = 25000
  const signature = createHmac('sha256', process.env.RAZORPAY_TEST_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest('hex')
  const originalFetch = globalThis.fetch
  const requests = []
  context.after(() => { globalThis.fetch = originalFetch })
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url: String(url), options })
    const payload = { id: paymentId, order_id: orderId, amount: expectedAmount, currency: 'INR', status: 'authorized' }
    return new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }

  await assert.rejects(
    verifyRazorpayPayment({ gatewayOrderId: orderId, paymentId, signature, expectedAmount }),
    (error) => error.code === 'RAZORPAY_CAPTURE_PENDING',
  )
  assert.equal(requests.length, 1)
  assert.equal(requests[0].options.method || 'GET', 'GET')
})

test('rejects captured payment evidence with a different payment ID, amount, or currency', async (context) => {
  savePaymentConfiguration(context)
  configureTestRazorpay()
  const orderId = 'order_capture_validation'
  const paymentId = 'pay_capture_validation'
  const expectedAmount = 25000
  const signature = createHmac('sha256', process.env.RAZORPAY_TEST_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest('hex')
  const originalFetch = globalThis.fetch
  context.after(() => { globalThis.fetch = originalFetch })

  for (const invalidPayment of [
    { id: 'pay_different', order_id: orderId, amount: expectedAmount, currency: 'INR', status: 'captured' },
    { id: paymentId, order_id: orderId, amount: expectedAmount + 1, currency: 'INR', status: 'captured' },
    { id: paymentId, order_id: orderId, amount: expectedAmount, currency: 'USD', status: 'captured' },
  ]) {
    globalThis.fetch = async () => new Response(JSON.stringify(invalidPayment), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })

    await assert.rejects(verifyRazorpayPayment({
      gatewayOrderId: orderId,
      paymentId,
      signature,
      expectedAmount,
    }), (error) => error.code === 'RAZORPAY_PAYMENT_EVIDENCE_CONFLICT')
  }
})

test('missing selected webhook secret disables Razorpay and rejects webhook verification', (context) => {
  savePaymentConfiguration(context)
  configureTestRazorpay()
  delete process.env.RAZORPAY_TEST_WEBHOOK_SECRET

  assert.equal(razorpayEnabled(), false)
  assert.equal(verifyRazorpayWebhook(Buffer.from('{}'), 'signature'), false)
})

test('a webhook endpoint URL is not accepted as the signing secret', (context) => {
  savePaymentConfiguration(context)
  configureTestRazorpay()
  process.env.RAZORPAY_TEST_WEBHOOK_SECRET = 'https://uvsprime.in/api/webhooks/razorpay'

  assert.equal(razorpayEnabled(), false)
  assert.equal(verifyRazorpayWebhook(Buffer.from('{}'), 'signature'), false)
})

test('network errors are sanitized from logs and returned errors', async (context) => {
  savePaymentConfiguration(context)
  configureTestRazorpay()
  const originalFetch = globalThis.fetch
  const originalConsoleError = console.error
  const messages = []
  context.after(() => {
    globalThis.fetch = originalFetch
    console.error = originalConsoleError
  })
  const syntheticSecret = 'synthetic-network-secret'
  let requestCount = 0
  globalThis.fetch = async () => {
    requestCount += 1
    if (requestCount === 1) throw new Error(syntheticSecret)
    return new Response(JSON.stringify({
      error: { code: syntheticSecret, description: syntheticSecret },
    }), { status: 401, headers: { 'Content-Type': 'application/json' } })
  }
  console.error = (...args) => messages.push(args.join(' '))

  await assert.rejects(
    createRazorpayOrder({ orderNumber: 'UVS-TEST', amount: 15000 }),
    (error) => error.code === 'RAZORPAY_PROVIDER_OUTCOME_UNKNOWN'
      && !error.message.includes(syntheticSecret),
  )
  await assert.rejects(
    createRazorpayOrder({ orderNumber: 'UVS-TEST', amount: 15000 }),
    (error) => error.code === 'RAZORPAY_PROVIDER_OUTCOME_UNKNOWN'
      && !error.message.includes(syntheticSecret),
  )
  assert.equal(messages.join(' ').includes(syntheticSecret), false)
})
