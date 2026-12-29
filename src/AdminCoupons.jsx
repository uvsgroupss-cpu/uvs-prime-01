import { useEffect, useState } from 'react'
import { deleteAdminCoupon, getAdminCoupon, listAdminCoupons, saveAdminCoupon } from './api/admin.api'
import useConfirmation from './useConfirmation'
import './AdminCoupons.css'

const EMPTY_COUPON = {
  code: '',
  type: 'percentage',
  value: '',
  minOrderAmount: '0',
  maxDiscount: '',
  expiresAt: '',
  usageLimit: '',
  isActive: true,
}

function currency(value) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(value || 0)
}

function formatDate(value) {
  if (!value) return 'No expiry'
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(value))
}

function localDateTime(value) {
  if (!value) return ''
  const date = new Date(value)
  const offsetDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000)
  return offsetDate.toISOString().slice(0, 16)
}

function couponAvailability(coupon) {
  return coupon.isActive
    ? { label: 'Enabled in settings', className: 'is-active' }
    : { label: 'Disabled in settings', className: 'is-inactive' }
}

function CouponList({ onNavigate }) {
  const [items, setItems] = useState([])
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, pages: 0 })
  const [searchInput, setSearchInput] = useState('')
  const [filters, setFilters] = useState({ q: '', status: '' })
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const { requestConfirmation, confirmationDialog } = useConfirmation()

  useEffect(() => {
    let active = true
    const query = new URLSearchParams({ page: String(pagination.page), limit: String(pagination.limit) })
    Object.entries(filters).forEach(([key, value]) => { if (value) query.set(key, value) })
    listAdminCoupons(query)
      .then((result) => {
        if (!active) return
        setItems(result.items)
        setPagination(result.pagination)
        setStatus('ready')
        setError('')
      })
      .catch((requestError) => {
        if (!active) return
        setStatus('error')
        setError(requestError.message)
      })
    return () => { active = false }
  }, [filters, pagination.page, pagination.limit, reload])

  function changeFilter(name, value) {
    setStatus('loading')
    setError('')
    setPagination((current) => ({ ...current, page: 1 }))
    setFilters((current) => ({ ...current, [name]: value }))
  }

  function search(event) {
    event.preventDefault()
    changeFilter('q', searchInput.trim())
  }

  async function deactivate(coupon) {
    if (!await requestConfirmation({
      title: `Deactivate ${coupon.code}?`,
      description: 'Existing orders and coupon usage records will remain unchanged.',
      confirmLabel: 'Deactivate coupon',
    })) return
    setStatus('loading')
    setError('')
    try {
      await deleteAdminCoupon(coupon.id)
      setReload((current) => current + 1)
    } catch (requestError) {
      setStatus('error')
      setError(requestError.message)
    }
  }

  const range = pagination.total
    ? `${(pagination.page - 1) * pagination.limit + 1}–${Math.min(pagination.page * pagination.limit, pagination.total)} of ${pagination.total} coupons`
    : '0 coupons'

  return (
    <section className="admin-coupons">
      <div className="admin-coupons-toolbar">
        <form className="admin-coupons-filters" onSubmit={search}>
          <label className="admin-coupon-search"><span className="admin-coupon-sr-only">Search coupon codes</span><input value={searchInput} onChange={(event) => setSearchInput(event.target.value)} placeholder="Search coupon code" /></label>
          <label><span className="admin-coupon-sr-only">Filter coupon enablement</span><select value={filters.status} onChange={(event) => changeFilter('status', event.target.value)}><option value="">All enablement states</option><option value="active">Enabled in settings</option><option value="inactive">Disabled in settings</option></select></label>
          <button className="admin-product-button admin-product-button-muted" type="submit">Search</button>
        </form>
        <button className="admin-product-button admin-product-button-primary" type="button" onClick={() => onNavigate('/admin/coupons/new')}>＋ Add coupon</button>
      </div>
      <p className="admin-coupon-availability-note">Enabled coupons may still be unavailable at checkout after their expiry date or usage limit is reached.</p>

      {status === 'loading' && <div className="admin-product-feedback" role="status"><span className="admin-product-spinner" />Loading coupons…</div>}
      {status === 'error' && <div className="admin-product-feedback is-error" role="alert"><strong>Coupons couldn’t load</strong><p>{error}</p><button type="button" className="admin-product-button admin-product-button-muted" onClick={() => { setStatus('loading'); setReload((current) => current + 1) }}>Try again</button></div>}
      {status === 'ready' && !items.length && <div className="admin-product-feedback is-empty"><span aria-hidden="true">％</span><strong>{filters.q || filters.status ? 'No coupons match these filters' : 'No coupons yet'}</strong><p>{filters.q || filters.status ? 'Adjust your search or status filter.' : 'Create a coupon to make it available through the existing checkout validation.'}</p></div>}
      {status === 'ready' && items.length > 0 && <>
        <div className="admin-coupon-table-wrap">
          <table className="admin-coupon-table">
            <thead><tr><th>Coupon</th><th>Discount</th><th>Minimum order</th><th>Usage</th><th>Expires</th><th>Status</th><th>Created</th><th><span className="admin-coupon-sr-only">Actions</span></th></tr></thead>
            <tbody>{items.map((coupon) => {
              const availability = couponAvailability(coupon)
              return (
              <tr key={coupon.id}>
                <td><strong className="admin-coupon-code">{coupon.code}</strong></td>
                <td>{coupon.type === 'percentage' ? `${coupon.value}%` : currency(coupon.value)}{coupon.maxDiscount !== null && <small className="admin-coupon-subtext">Up to {currency(coupon.maxDiscount)}</small>}</td>
                <td>{currency(coupon.minOrderAmount)}</td>
                <td>{coupon.usageCount.toLocaleString('en-IN')}{coupon.usageLimit === null ? ' / ∞' : ` / ${coupon.usageLimit.toLocaleString('en-IN')}`}</td>
                <td>{formatDate(coupon.expiresAt)}</td>
                <td><span className={`admin-product-status ${availability.className}`}>{availability.label}</span></td>
                <td>{formatDate(coupon.createdAt)}</td>
                <td><span className="admin-coupon-actions"><button type="button" onClick={() => onNavigate(`/admin/coupons/${encodeURIComponent(coupon.id)}/edit`)}>Edit</button>{coupon.isActive && <button type="button" className="is-danger" onClick={() => deactivate(coupon)}>Deactivate</button>}</span></td>
              </tr>
              )
            })}</tbody>
          </table>
        </div>
        <div className="admin-product-pagination"><span>{range}</span><div><button type="button" disabled={pagination.page <= 1} onClick={() => { setStatus('loading'); setPagination((current) => ({ ...current, page: current.page - 1 })) }}>Previous</button><span>Page {pagination.page} of {Math.max(1, pagination.pages)}</span><button type="button" disabled={pagination.page >= pagination.pages} onClick={() => { setStatus('loading'); setPagination((current) => ({ ...current, page: current.page + 1 })) }}>Next</button></div></div>
      </>}
      {confirmationDialog}
    </section>
  )
}

function CouponForm({ couponId, onNavigate }) {
  const [form, setForm] = useState(EMPTY_COUPON)
  const [status, setStatus] = useState(couponId ? 'loading' : 'ready')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!couponId) return undefined
    let active = true
    getAdminCoupon(couponId)
      .then((coupon) => {
        if (!active) return
        setForm({
          code: coupon.code,
          type: coupon.type,
          value: String(coupon.value),
          minOrderAmount: String(coupon.minOrderAmount),
          maxDiscount: coupon.maxDiscount === null ? '' : String(coupon.maxDiscount),
          expiresAt: localDateTime(coupon.expiresAt),
          usageLimit: coupon.usageLimit === null ? '' : String(coupon.usageLimit),
          isActive: coupon.isActive,
        })
        setStatus('ready')
      })
      .catch((requestError) => {
        if (!active) return
        setError(requestError.message)
        setStatus('error')
      })
    return () => { active = false }
  }, [couponId])

  function updateField(event) {
    const { name, value, checked, type } = event.target
    setForm((current) => ({ ...current, [name]: type === 'checkbox' ? checked : value }))
  }

  async function submit(event) {
    event.preventDefault()
    setStatus('saving')
    setError('')
    const payload = {
      code: form.code.trim().toUpperCase(),
      type: form.type,
      value: Number(form.value),
      minOrderAmount: Number(form.minOrderAmount),
      maxDiscount: form.maxDiscount === '' ? null : Number(form.maxDiscount),
      expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : null,
      usageLimit: form.usageLimit === '' ? null : Number(form.usageLimit),
      isActive: form.isActive,
    }
    try {
      await saveAdminCoupon(couponId, payload)
      onNavigate('/admin/coupons')
    } catch (requestError) {
      setError(requestError.message)
      setStatus('ready')
    }
  }

  if (status === 'loading') return <div className="admin-product-feedback" role="status">Loading coupon…</div>
  if (status === 'error') return <div className="admin-product-feedback is-error" role="alert"><strong>Coupon couldn’t load</strong><p>{error}</p><button type="button" className="admin-product-button admin-product-button-muted" onClick={() => onNavigate('/admin/coupons')}>Back to coupons</button></div>

  const saving = status === 'saving'
  return (
    <form className="admin-coupon-form" onSubmit={submit}>
      {error && <div className="admin-product-form-error" role="alert">{error}</div>}
      <div className="admin-coupon-form-grid">
        <label className="admin-coupon-field"><span>Coupon code *</span><input name="code" required minLength="3" maxLength="50" pattern="[A-Za-z0-9][A-Za-z0-9_-]*" value={form.code} onChange={updateField} autoCapitalize="characters" /><small>Letters, numbers, hyphens, and underscores. Saved in uppercase.</small></label>
        <label className="admin-coupon-field"><span>Discount type *</span><select name="type" value={form.type} onChange={updateField}><option value="percentage">Percentage</option><option value="fixed">Fixed amount</option></select></label>
        <label className="admin-coupon-field"><span>{form.type === 'percentage' ? 'Discount percentage *' : 'Discount amount (INR) *'}</span><input name="value" type="number" required min="0.01" max={form.type === 'percentage' ? '100' : '99999999.99'} step="0.01" value={form.value} onChange={updateField} /></label>
        <label className="admin-coupon-field"><span>Minimum order (INR)</span><input name="minOrderAmount" type="number" required min="0" max="99999999.99" step="0.01" value={form.minOrderAmount} onChange={updateField} /></label>
        <label className="admin-coupon-field"><span>Maximum discount (optional, INR)</span><input name="maxDiscount" type="number" min="0" max="99999999.99" step="0.01" value={form.maxDiscount} onChange={updateField} /><small>Limits the final discount when set.</small></label>
        <label className="admin-coupon-field"><span>Usage limit (optional)</span><input name="usageLimit" type="number" min="1" max="2147483647" step="1" value={form.usageLimit} onChange={updateField} /><small>{couponId ? 'Usage count is managed by checkout and is not editable.' : 'Leave empty for unlimited uses.'}</small></label>
        <label className="admin-coupon-field"><span>Expiry date (optional)</span><input name="expiresAt" type="datetime-local" value={form.expiresAt} onChange={updateField} /></label>
        <label className="admin-coupon-active"><input name="isActive" type="checkbox" checked={form.isActive} onChange={updateField} /><span>Active and available for future checkout validation</span></label>
      </div>
      <div className="admin-coupon-form-note">Changes apply to future coupon validation only. Existing order totals and coupon snapshots are not recalculated.</div>
      <div className="admin-product-form-actions"><button className="admin-product-button admin-product-button-muted" type="button" disabled={saving} onClick={() => onNavigate('/admin/coupons')}>Cancel</button><button className="admin-product-button admin-product-button-primary" type="submit" disabled={saving}>{saving ? 'Saving…' : couponId ? 'Save changes' : 'Create coupon'}</button></div>
    </form>
  )
}

export default function AdminCoupons({ path, onNavigate }) {
  const editMatch = path.match(/^\/admin\/coupons\/([^/]+)\/edit$/)
  if (path === '/admin/coupons/new') return <CouponForm onNavigate={onNavigate} />
  if (editMatch) return <CouponForm couponId={decodeURIComponent(editMatch[1])} onNavigate={onNavigate} />
  return <CouponList onNavigate={onNavigate} />
}
