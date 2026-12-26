import assert from 'node:assert/strict'
import test from 'node:test'
import {
  resolveCheckoutTotalsState,
  resolveCodEligibility,
  resolvePaymentSelection,
} from './checkout-state.js'

test('checkout totals loading resolves on a valid shipping success', () => {
  assert.deepEqual(resolveCheckoutTotalsState({
    totals: { shipping: 40, total: 540 },
    pincode: '623707',
  }), { loading: false, error: '' })
})

test('checkout totals loading resolves to a clear failure', () => {
  assert.deepEqual(resolveCheckoutTotalsState({
    error: 'Shipping fees are not configured for region TN.',
    pincode: '623707',
  }), { loading: false, error: 'Shipping fees are not configured for region TN.' })
})

test('COD selection opens confirmation without changing the current payment method', () => {
  assert.deepEqual(resolvePaymentSelection('online', 'cod', false), {
    paymentMethod: 'online',
    codConfirmationOpen: true,
  })
})

test('COD remains explicitly selectable when online payment is unavailable', () => {
  assert.deepEqual(resolvePaymentSelection('online', 'cod', false), {
    paymentMethod: 'online',
    codConfirmationOpen: true,
  })
})

test('choosing online payment closes confirmation and selects online payment', () => {
  assert.deepEqual(resolvePaymentSelection('cod', 'confirm-online', true), {
    paymentMethod: 'online',
    codConfirmationOpen: false,
  })
})

test('unavailable online payment cannot be selected from the COD confirmation', () => {
  assert.deepEqual(resolvePaymentSelection('online', 'confirm-online', false), {
    paymentMethod: 'online',
    codConfirmationOpen: true,
  })
})

test('continuing with eligible COD closes confirmation and selects COD', () => {
  assert.deepEqual(resolvePaymentSelection('online', 'confirm-cod', true), {
    paymentMethod: 'cod',
    codConfirmationOpen: false,
  })
})

test('COD eligibility is derived from the server quote and a valid PIN', () => {
  assert.deepEqual(resolveCodEligibility({
    codAvailable: true,
    pincode: '623707',
    quote: { codEligibility: { eligible: true, reason: null } },
  }), { eligible: true, checking: false, reason: '' })
  assert.equal(resolveCodEligibility({
    codAvailable: true,
    pincode: '623707',
    quote: { codEligibility: { eligible: false, reason: 'Cash on Delivery is available for orders up to ₹3,000. Please choose online payment to complete this order.' } },
  }).eligible, false)
})
