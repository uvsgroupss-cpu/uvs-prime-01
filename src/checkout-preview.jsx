import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import CheckoutFlowPreview from './CheckoutFlowPreview'

createRoot(document.getElementById('checkout-preview-root')).render(
  <StrictMode>
    <CheckoutFlowPreview />
  </StrictMode>,
)
