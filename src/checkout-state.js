export function resolveCheckoutTotalsState({ totals = null, error = '', pincode = '' } = {}) {
  if (error) return { loading: false, error }
  if (totals) return { loading: false, error: '' }
  if (!/^\d{6}$/.test(pincode)) {
    return { loading: false, error: 'Enter a valid 6-digit delivery PIN code.' }
  }
  return { loading: true, error: '' }
}

export function resolvePaymentSelection(currentPaymentMethod, requestedPaymentMethod, onlinePaymentAvailable) {
  if (requestedPaymentMethod === 'cod') {
    return { paymentMethod: currentPaymentMethod, codConfirmationOpen: true }
  }
  if (requestedPaymentMethod === 'confirm-online') {
    return onlinePaymentAvailable
      ? { paymentMethod: 'online', codConfirmationOpen: false }
      : { paymentMethod: currentPaymentMethod, codConfirmationOpen: true }
  }
  if (requestedPaymentMethod === 'confirm-cod') {
    return { paymentMethod: 'cod', codConfirmationOpen: false }
  }
  return { paymentMethod: requestedPaymentMethod, codConfirmationOpen: false }
}

export function resolveCodEligibility({
  codAvailable = false,
  codUnavailableReason = '',
  pincode = '',
  quote = null,
  error = '',
  checking = false,
} = {}) {
  if (!codAvailable) {
    return { eligible: false, checking: false, reason: codUnavailableReason || 'Cash on Delivery is unavailable.' }
  }
  if (!/^\d{6}$/.test(pincode)) {
    return { eligible: false, checking: false, reason: 'Enter a valid 6-digit delivery PIN code to check Cash on Delivery.' }
  }
  if (error) return { eligible: false, checking: false, reason: error }
  if (checking || !quote) {
    return { eligible: false, checking: true, reason: 'Checking Cash on Delivery availability and order total…' }
  }
  return {
    eligible: quote.codEligibility?.eligible === true,
    checking: false,
    reason: quote.codEligibility?.reason || (quote.codEligibility?.eligible
      ? ''
      : 'Cash on Delivery is unavailable for this order.'),
  }
}
