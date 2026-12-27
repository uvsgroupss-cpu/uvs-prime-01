import { useEffect, useMemo, useRef, useState } from 'react'
import { searchAdminGlobal } from '../../api/admin.api'
import { getAdminSearchDestination } from '../../adminNavigation'
import './AdminGlobalSearch.css'

const GROUPS = [
  { key: 'products', label: 'Products' },
  { key: 'orders', label: 'Orders' },
  { key: 'customers', label: 'Customers' },
  { key: 'vendors', label: 'Vendors' },
  { key: 'categories', label: 'Categories' },
]

const EMPTY_RESULTS = {
  products: [],
  orders: [],
  customers: [],
  vendors: [],
  categories: [],
}

function isValidSearchResponse(value) {
  return value && GROUPS.every(({ key }) => Array.isArray(value[key]))
}

function resultTitle(group, item) {
  if (group === 'orders') return item.orderNumber
  return item.name
}

function resultDescription(group, item) {
  if (group === 'products') return item.sku ? `SKU ${item.sku}` : 'Product'
  if (group === 'orders') return [item.customerName, item.status].filter(Boolean).join(' · ') || 'Order'
  if (group === 'customers') return [item.email, item.phone].filter(Boolean).join(' · ')
  if (group === 'vendors') return [item.email, item.status].filter(Boolean).join(' · ')
  return 'Category'
}

export default function AdminGlobalSearch({ onNavigate, disabled = false }) {
  const searchRef = useRef(null)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState(EMPTY_RESULTS)
  const [status, setStatus] = useState('idle')
  const [error, setError] = useState('')
  const [isOpen, setIsOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(-1)
  const [retryCount, setRetryCount] = useState(0)
  const normalizedQuery = query.trim()

  const flattenedResults = useMemo(
    () => GROUPS.flatMap(({ key }) => results[key].map((item) => ({ group: key, item }))),
    [results],
  )

  useEffect(() => {
    if (normalizedQuery.length < 2) return undefined

    let active = true
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const response = await searchAdminGlobal(normalizedQuery, { signal: controller.signal })
        if (!active) return
        if (!isValidSearchResponse(response)) {
          throw new Error('The search service returned an invalid response.')
        }
        setResults(response)
        setStatus('ready')
      } catch (requestError) {
        if (!active) return
        setError(requestError.message || 'Search is temporarily unavailable. Please try again.')
        setStatus('error')
      }
    }, 250)

    return () => {
      active = false
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [normalizedQuery, retryCount])

  useEffect(() => {
    function closeOnOutsideClick(event) {
      if (!searchRef.current?.contains(event.target)) setIsOpen(false)
    }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    return () => document.removeEventListener('pointerdown', closeOnOutsideClick)
  }, [])

  function navigateToResult(group, item) {
    setIsOpen(false)
    setActiveIndex(-1)
    const destination = getAdminSearchDestination(group, item.id)
    if (destination) onNavigate(destination)
  }

  function handleKeyDown(event) {
    if (event.key === 'Escape') {
      setIsOpen(false)
      setActiveIndex(-1)
      return
    }
    if (event.key === 'ArrowDown' && flattenedResults.length) {
      event.preventDefault()
      setIsOpen(true)
      setActiveIndex((current) => (current + 1) % flattenedResults.length)
    } else if (event.key === 'ArrowUp' && flattenedResults.length) {
      event.preventDefault()
      setIsOpen(true)
      setActiveIndex((current) => (current <= 0 ? flattenedResults.length - 1 : current - 1))
    } else if (event.key === 'Enter' && activeIndex >= 0) {
      event.preventDefault()
      const selected = flattenedResults[activeIndex]
      if (selected) navigateToResult(selected.group, selected.item)
    }
  }

  const showDropdown = isOpen && !disabled

  return (
    <div className="admin-global-search" ref={searchRef}>
      <div className="admin-global-search-field">
        <svg className="admin-global-search-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle cx="10.8" cy="10.8" r="6.8" />
          <path d="m16 16 4.5 4.5" />
        </svg>
        <input
          type="search"
          role="combobox"
          aria-label="Search products, orders, customers, vendors, and categories"
          aria-autocomplete="list"
          aria-expanded={showDropdown}
          aria-controls={showDropdown ? 'admin-global-search-results' : undefined}
          aria-activedescendant={activeIndex >= 0 ? `admin-global-search-option-${activeIndex}` : undefined}
          autoComplete="off"
          maxLength={80}
          placeholder="Search products, orders, customers…"
          value={query}
          disabled={disabled}
          onChange={(event) => {
            const nextQuery = event.target.value
            setQuery(nextQuery)
            setIsOpen(true)
            setResults(EMPTY_RESULTS)
            setStatus(nextQuery.trim().length >= 2 ? 'loading' : 'idle')
            setError('')
            setActiveIndex(-1)
          }}
          onFocus={() => setIsOpen(true)}
          onKeyDown={handleKeyDown}
        />
        {query && (
          <button
            type="button"
            className="admin-global-search-clear"
            aria-label="Clear search"
            disabled={disabled}
            onClick={() => {
              setQuery('')
              setIsOpen(true)
              searchRef.current?.querySelector('input')?.focus()
            }}
          >
            <span aria-hidden="true">×</span>
          </button>
        )}
      </div>

      {showDropdown && (
        <div className="admin-global-search-dropdown">
          {normalizedQuery.length < 2 && <p className="admin-global-search-message">Type at least 2 characters to search.</p>}
          {normalizedQuery.length >= 2 && status === 'loading' && (
            <p className="admin-global-search-message" role="status"><span className="admin-global-search-spinner" />Searching Admin records…</p>
          )}
          {normalizedQuery.length >= 2 && status === 'error' && (
            <div className="admin-global-search-message is-error" role="alert">
              <span>{error}</span>
              <button type="button" onClick={() => {
                setError('')
                setStatus('loading')
                setRetryCount((current) => current + 1)
              }}>Try again</button>
            </div>
          )}
          {normalizedQuery.length >= 2 && status === 'ready' && flattenedResults.length === 0 && (
            <p className="admin-global-search-message" role="status">No matching Admin records found.</p>
          )}
          <div id="admin-global-search-results" role="listbox" aria-label="Admin search results">
            {status === 'ready' && GROUPS.map(({ key, label }) => (
              results[key].length > 0 && (
                <section className="admin-global-search-group" role="group" aria-label={label} key={key}>
                  <h2>{label}</h2>
                  {results[key].map((item) => {
                    const index = flattenedResults.findIndex((entry) => entry.group === key && entry.item.id === item.id)
                    return (
                      <button
                        type="button"
                        role="option"
                        aria-selected={index === activeIndex}
                        className="admin-global-search-result"
                        id={`admin-global-search-option-${index}`}
                        key={item.id}
                        onMouseEnter={() => setActiveIndex(index)}
                        onClick={() => navigateToResult(key, item)}
                      >
                        <span className="admin-global-search-result-mark" aria-hidden="true">{label.charAt(0)}</span>
                        <span className="admin-global-search-result-copy">
                          <strong>{resultTitle(key, item)}</strong>
                          <small>{resultDescription(key, item)}</small>
                        </span>
                        <span className="admin-global-search-result-arrow" aria-hidden="true">↗</span>
                      </button>
                    )
                  })}
                </section>
              )
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
