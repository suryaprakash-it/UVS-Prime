import { apiRequest } from './client'

export function getCheckoutOptions({ addressId, pincode } = {}) {
  const query = new URLSearchParams()
  if (addressId) query.set('addressId', addressId)
  if (pincode) query.set('pincode', pincode)
  const search = query.toString()
  return apiRequest(`/checkout/options${search ? `?${search}` : ''}`)
}

export function getShippingServiceability(pincode) {
  return apiRequest(`/shipping/serviceability?pincode=${encodeURIComponent(pincode)}`)
}

export function calculateShipping(body) {
  return apiRequest('/shipping/calculate', { method: 'POST', body })
}

export function validateCoupon(body) {
  return apiRequest('/coupons/validate', { method: 'POST', body })
}

export function createOrder(body) {
  return apiRequest('/orders', { method: 'POST', body })
}

export function retryPayment(orderId) {
  return apiRequest(`/orders/${encodeURIComponent(orderId)}/payment/retry`, { method: 'POST', body: {} })
}

export function verifyPayment(orderId, body) {
  return apiRequest(`/orders/${encodeURIComponent(orderId)}/payment/verify`, { method: 'POST', body })
}

export function reportPaymentFailure(orderId, body) {
  return apiRequest(`/orders/${encodeURIComponent(orderId)}/payment/failure`, { method: 'POST', body })
}

export function submitMockPaymentResult(orderId, body) {
  return apiRequest(`/orders/${encodeURIComponent(orderId)}/payment/mock-result`, { method: 'POST', body })
}
