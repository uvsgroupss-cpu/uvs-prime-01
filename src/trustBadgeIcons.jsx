export const RETURN_POLICY_OPTIONS = [
  { value: 'none', label: 'None (Hide Badge)', iconKey: null },
  { value: '10_days_service_replacement', label: '10 days Service Centre Replacement', iconKey: 'return_box' },
  { value: '10_days_replacement', label: '10 Days Replacement', iconKey: 'return_box' },
  { value: '7_days_replacement', label: '7 Days Replacement', iconKey: 'return_box' },
  { value: '5_days_replacement', label: '5 Days Replacement', iconKey: 'return_box' },
  { value: '2_days_replacement', label: '2 Days Replacement', iconKey: 'return_box' },
  { value: '10_days_return', label: '10 Days Returnable', iconKey: 'return_box' },
  { value: '7_days_return', label: '7 Days Returnable', iconKey: 'return_box' },
  { value: '5_days_return', label: '5 Days Returnable', iconKey: 'return_box' },
  { value: '2_days_return', label: '2 Days Returnable', iconKey: 'return_box' },
  { value: 'non_returnable', label: 'Non-Returnable', iconKey: 'non_returnable' },
]

export const WARRANTY_POLICY_OPTIONS = [
  { value: 'none', label: 'None (Hide Badge)', iconKey: null },
  { value: 'no_warranty', label: 'No Warranty', iconKey: 'no_warranty' },
  { value: '6_months', label: '6 Months Warranty', iconKey: 'warranty_shield' },
  { value: '1_year', label: '1 Year Warranty', iconKey: 'warranty_shield' },
  { value: '2_years', label: '2 Years Warranty', iconKey: 'warranty_shield' },
  { value: '3_years', label: '3 Years Warranty', iconKey: 'warranty_shield' },
  { value: '5_years', label: '5 Years Warranty', iconKey: 'warranty_shield' },
]

export const DEFAULT_BADGE_DESCRIPTIONS = {
  return: 'This item can be returned or replaced in accordance with our return and replacement policy.',
  non_returnable: 'This item is non-returnable unless received in a damaged or defective condition.',
  warranty: 'Standard brand warranty applies to this product.',
  no_warranty: 'This product does not include a separate warranty.',
  free_delivery: 'This item is eligible for free doorstep delivery.',
  pay_on_delivery: 'Pay by Cash or UPI when your order is delivered to your doorstep.',
  top_brand: '100% genuine product from a verified top brand.',
  secure_transaction: 'Your payment information is processed securely. We do not store your card details.',
}

export const SAVED_TRUST_BADGE_SVGS = {
  return_box: <svg width="26" height="26" viewBox="0 0 32 32" fill="none" aria-hidden="true">
    <path d="M10.5 9.5C13 6.2 19 6.2 21.5 9.5" stroke="#4b5563" strokeWidth="1.5" strokeLinecap="round" />
    <path d="M13 6.2L10 9.5L13.5 11.2" stroke="#4b5563" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    <rect x="8.5" y="13.5" width="15" height="3" rx="0.6" stroke="#f59e0b" strokeWidth="1.5" fill="#ffffff" />
    <rect x="9.5" y="16.5" width="13" height="9" rx="0.6" stroke="#f59e0b" strokeWidth="1.5" fill="#ffffff" />
  </svg>,
  non_returnable: <svg width="26" height="26" viewBox="0 0 32 32" fill="none" aria-hidden="true">
    <rect x="9.5" y="12.5" width="13" height="11" rx="0.8" stroke="#f59e0b" strokeWidth="1.5" fill="#ffffff" />
    <line x1="8" y1="8" x2="24" y2="24" stroke="#ef4444" strokeWidth="1.8" strokeLinecap="round" />
  </svg>,
  free_delivery: <svg width="28" height="26" viewBox="0 0 34 32" fill="none" aria-hidden="true">
    <path d="M11.5 14H7.8L5.2 17.8V21.5H11.5V14Z" stroke="#4b5563" strokeWidth="1.4" strokeLinejoin="round" fill="#ffffff" />
    <rect x="11.5" y="11" width="13.5" height="10.5" rx="1" stroke="#4b5563" strokeWidth="1.4" fill="#ffffff" />
    <circle cx="9" cy="22" r="2.3" stroke="#4b5563" strokeWidth="1.4" fill="#ffffff" />
    <circle cx="21" cy="22" r="2.3" stroke="#4b5563" strokeWidth="1.4" fill="#ffffff" />
    <text x="12.8" y="17.8" fill="#f59e0b" fontSize="5.2" fontWeight="800" fontFamily="Arial, sans-serif">FREE</text>
    <line x1="26.5" y1="12.5" x2="30" y2="12.5" stroke="#4b5563" strokeWidth="1.3" strokeLinecap="round" />
    <line x1="27.2" y1="15.2" x2="31" y2="15.2" stroke="#4b5563" strokeWidth="1.3" strokeLinecap="round" />
    <line x1="26.5" y1="18" x2="29.5" y2="18" stroke="#4b5563" strokeWidth="1.3" strokeLinecap="round" />
  </svg>,
  warranty_shield: <svg width="26" height="26" viewBox="0 0 32 32" fill="none" aria-hidden="true">
    <path d="M16 6.5L23.5 9.5V15.8C23.5 20.8 20.2 24.5 16 26.2C11.8 24.5 8.5 20.8 8.5 15.8V9.5L16 6.5Z" stroke="#4b5563" strokeWidth="1.5" strokeLinejoin="round" fill="#ffffff" />
    <path d="M12.5 16.2L15 18.8L20 13.5" stroke="#f59e0b" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>,
  no_warranty: <svg width="26" height="26" viewBox="0 0 32 32" fill="none" aria-hidden="true">
    <path d="M16 6.5L23.5 9.5V15.8C23.5 20.8 20.2 24.5 16 26.2C11.8 24.5 8.5 20.8 8.5 15.8V9.5L16 6.5Z" stroke="#4b5563" strokeWidth="1.5" strokeLinejoin="round" fill="#ffffff" />
    <path d="M13.2 13.5L18.8 19.1M18.8 13.5L13.2 19.1" stroke="#f59e0b" strokeWidth="1.7" strokeLinecap="round" />
  </svg>,
  pay_on_delivery: <svg width="26" height="26" viewBox="0 0 32 32" fill="none" aria-hidden="true">
    <rect x="7.5" y="9" width="10" height="13.5" rx="1" transform="rotate(-22 7.5 9)" stroke="#4b5563" strokeWidth="1.4" fill="#ffffff" />
    <text x="11.2" y="17.2" fill="#f59e0b" fontSize="7.5" fontWeight="800" fontFamily="Arial, sans-serif">₹</text>
    <path d="M15 14.5H21.5C22.8 14.5 23.8 15.5 23.8 16.8V21H16.2L13 18.8" stroke="#4b5563" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" fill="#ffffff" />
  </svg>,
  top_brand: <svg width="26" height="26" viewBox="0 0 32 32" fill="none" aria-hidden="true">
    <path d="M11 8H21V15.2C21 17.8 18.8 19.8 16 19.8C13.2 19.8 11 17.8 11 15.2V8Z" stroke="#4b5563" strokeWidth="1.5" fill="#ffffff" />
    <path d="M11 10H8.2V13.5C8.2 14.8 9.2 15.8 11 15.8M21 10H23.8V13.5C23.8 14.8 22.8 15.8 21 15.8" stroke="#4b5563" strokeWidth="1.4" strokeLinecap="round" />
    <path d="M14.5 19.8V23.2H17.5V19.8" stroke="#4b5563" strokeWidth="1.4" />
    <rect x="11.5" y="23.2" width="9" height="2.2" rx="0.5" stroke="#4b5563" strokeWidth="1.4" fill="#ffffff" />
    <path d="M16 10.2L16.8 12L18.8 12.2L17.3 13.5L17.7 15.4L16 14.4L14.3 15.4L14.7 13.5L13.2 12.2L15.2 12L16 10.2Z" stroke="#f59e0b" strokeWidth="1.1" fill="none" />
  </svg>,
  secure_transaction: <svg width="26" height="26" viewBox="0 0 32 32" fill="none" aria-hidden="true">
    <rect x="9.5" y="14.5" width="13" height="10.5" rx="1.5" stroke="#4b5563" strokeWidth="1.5" fill="#ffffff" />
    <path d="M12.2 14.5V11.2C12.2 9.1 13.9 7.5 16 7.5C18.1 7.5 19.8 9.1 19.8 11.2V14.5" stroke="#4b5563" strokeWidth="1.5" strokeLinecap="round" />
    <circle cx="16" cy="19" r="1.5" fill="#f59e0b" />
    <line x1="16" y1="20.2" x2="16" y2="22.4" stroke="#f59e0b" strokeWidth="1.5" strokeLinecap="round" />
  </svg>,
}
