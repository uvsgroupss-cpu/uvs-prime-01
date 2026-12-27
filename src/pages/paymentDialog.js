

const RAZORPAY_CHECKOUT_URL = 'https://checkout.razorpay.com/v1/checkout.js'

export function loadRazorpayCheckout() {
  if (window.Razorpay) return Promise.resolve()
  return new Promise((resolve, reject) => {
    let script = document.querySelector(`script[src="${RAZORPAY_CHECKOUT_URL}"]`)
    if (script?.dataset.loaded === 'true') {
      script.remove()
      script = null
    }
    if (!script) {
      script = document.createElement('script')
      script.src = RAZORPAY_CHECKOUT_URL
      script.async = true
      document.body.appendChild(script)
    }
    script.addEventListener('load', () => {
      if (!window.Razorpay) {
        script.remove()
        reject(new Error('Razorpay Checkout could not be loaded. Please check your connection and retry.'))
        return
      }
      script.dataset.loaded = 'true'
      resolve()
    }, { once: true })
    script.addEventListener('error', () => {
      script.remove()
      reject(new Error('Razorpay Checkout could not be loaded. Please check your connection and retry.'))
    }, { once: true })
  })
}
