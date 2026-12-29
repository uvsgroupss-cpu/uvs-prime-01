import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { BrandProvider } from './BrandContext.jsx'

const AdminDesignPreview = import.meta.env.DEV
  ? lazy(() => import('./AdminDesignPreview.jsx'))
  : null
const AdminVariantQAPreview = import.meta.env.DEV
  ? lazy(() => import('./AdminVariantQAPreview.jsx'))
  : null
const AdminProductFormQAPreview = import.meta.env.DEV
  ? lazy(() => import('./AdminProductFormQAPreview.jsx'))
  : null
const AdminOrdersQAPreview = import.meta.env.DEV
  ? lazy(() => import('./AdminOrdersQAPreview.jsx'))
  : null
const isAdminDesignPreview = import.meta.env.DEV
  && window.location.pathname.replace(/\/+$/, '') === '/admin-preview'
const isAdminVariantQAPreview = import.meta.env.DEV
  && window.location.pathname.replace(/\/+$/, '') === '/admin-variant-qa-preview'
const isAdminProductFormQAPreview = import.meta.env.DEV
  && window.location.pathname.replace(/\/+$/, '') === '/admin-product-form-qa-preview'
const isAdminOrdersQAPreview = import.meta.env.DEV
  && window.location.pathname.replace(/\/+$/, '') === '/admin-orders-qa-preview'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {isAdminOrdersQAPreview && AdminOrdersQAPreview
      ? <Suspense fallback={<main className="admin-gate" role="status">Loading isolated Admin Orders QA preview…</main>}><AdminOrdersQAPreview /></Suspense>
      : isAdminProductFormQAPreview && AdminProductFormQAPreview
      ? <Suspense fallback={<main className="admin-gate" role="status">Loading isolated product form QA harness…</main>}><AdminProductFormQAPreview /></Suspense>
      : isAdminVariantQAPreview && AdminVariantQAPreview
      ? <Suspense fallback={<main className="admin-gate" role="status">Loading isolated variant QA preview…</main>}><AdminVariantQAPreview /></Suspense>
      : isAdminDesignPreview && AdminDesignPreview
        ? <Suspense fallback={<main className="admin-gate" role="status">Loading design preview…</main>}><AdminDesignPreview /></Suspense>
        : <BrandProvider><App /></BrandProvider>}
  </StrictMode>,
)
