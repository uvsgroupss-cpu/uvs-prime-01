import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import AccountDashboardPreview from './AccountDashboardPreview'

createRoot(document.getElementById('account-preview-root')).render(
  <StrictMode>
    <AccountDashboardPreview />
  </StrictMode>,
)
