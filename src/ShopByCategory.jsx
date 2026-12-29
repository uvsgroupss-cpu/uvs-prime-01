import { optimizedImageUrl } from './data/optimized-image'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import HorizontalScroller from './HorizontalScroller'
import './ShopByCategory.css'

function getCategoryKey(category) {
  return String(category.id ?? category.slug ?? category.name)
}

function getCategoryHref(category) {
  return `/products?category=${encodeURIComponent(category.slug || category.name)}`
}

export default function ShopByCategory({ categories, getImageFallback = null, onSelectCategory, onViewAll }) {
  const [isOpen, setIsOpen] = useState(false)
  const [path, setPath] = useState([])
  const returnFocusRef = useRef(null)
  const closeButtonRef = useRef(null)
  const dialogRef = useRef(null)
  const panelsRef = useRef(null)

  const activePanels = useMemo(() => {
    const panels = []
    let options = categories

    for (const key of path) {
      const selected = options.find((category) => getCategoryKey(category) === key)
      if (!selected) break
      panels.push(selected)
      options = selected.children || []
    }

    return panels
  }, [categories, path])

  const activeCategory = activePanels[activePanels.length - 1]

  const closeMenu = useCallback((restoreFocus = true) => {
    setIsOpen(false)
    setPath([])
    const returnFocus = returnFocusRef.current
    returnFocusRef.current = null
    if (restoreFocus) returnFocus?.focus()
  }, [])

  useEffect(() => {
    if (!isOpen) return undefined

    closeButtonRef.current?.focus()
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        closeMenu()
        return
      }

      if (event.key !== 'Tab' || !dialogRef.current) return
      const focusable = [...dialogRef.current.querySelectorAll('button:not([disabled]), a[href]')]
        .filter((element) => element.getClientRects().length > 0)
      if (!focusable.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && (document.activeElement === first || !dialogRef.current.contains(document.activeElement))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current.contains(document.activeElement))) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [closeMenu, isOpen])

  useEffect(() => {
    const panels = panelsRef.current
    if (!isOpen || !panels) return
    panels.scrollTo({
      left: panels.scrollWidth,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
  }, [activePanels.length, isOpen])

  function selectCategory(category) {
    closeMenu(false)
    onSelectCategory(category)
  }

  function openCategory(category, trigger) {
    returnFocusRef.current = trigger
    setPath([getCategoryKey(category)])
    setIsOpen(true)
  }

  return (
    <section className="category-showcase" aria-labelledby="category-showcase-title">
      <div className="section-heading">
        <div>
          <span className="eyebrow">A FEW GOOD PLACES TO START</span>
          <h2 id="category-showcase-title">Shop by <em>Category</em></h2>
        </div>
        <div className="category-heading-actions">
          <a href="/products" className="category-view-all" onClick={(event) => { event.preventDefault(); onViewAll() }}>
            View all <span aria-hidden="true">→</span>
          </a>
        </div>
      </div>

      <HorizontalScroller className="category-carousel" label="Shop by category" itemCount={categories.length}>
        {categories.map((category) => {
          const fallbackImage = typeof getImageFallback === 'function' ? getImageFallback(category.name) : null
          const categoryImage = category.image || fallbackImage
          const hasChildren = Boolean(category.children?.length)
          const isActive = isOpen && path[0] === getCategoryKey(category)

          return (
            <a
              key={getCategoryKey(category)}
              className={`category-orbit-card${isActive ? ' is-active' : ''}`}
              href={getCategoryHref(category)}
              aria-haspopup={hasChildren ? 'dialog' : undefined}
              aria-expanded={hasChildren ? isActive : undefined}
              aria-controls={hasChildren && isActive ? 'category-mega-dialog' : undefined}
              onClick={(event) => {
                event.preventDefault()
                if (hasChildren) openCategory(category, event.currentTarget)
                else selectCategory(category)
              }}
            >
              <span className={`category-orbit-image${categoryImage ? '' : ' category-orbit-image--empty'}`}>
                {categoryImage ? (
                  <img
                    src={optimizedImageUrl(categoryImage)}
                    alt={`A selection of ${category.name} products`}
                    loading="lazy"
                    onError={(event) => {
                      if (fallbackImage && event.currentTarget.src !== fallbackImage) event.currentTarget.src = fallbackImage
                      else event.currentTarget.hidden = true
                    }}
                  />
                ) : (
                  <span aria-hidden="true">{String(category.name || '').trim().slice(0, 1).toUpperCase()}</span>
                )}
              </span>
              <span className="category-orbit-copy">
                <strong>{category.name}</strong>
                {hasChildren && <span className="category-orbit-indicator" aria-hidden="true">›</span>}
              </span>
            </a>
          )
        })}
      </HorizontalScroller>

      {isOpen && activePanels.length > 0 && (
        <div
          className="category-mega-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeMenu(false)
          }}
        >
          <section
            className="category-mega-dialog"
            id="category-mega-dialog"
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="category-mega-title"
          >
            <header className="category-mega-header">
              <button
                type="button"
                className="category-mega-back"
                onClick={() => path.length > 1 ? setPath((current) => current.slice(0, -1)) : closeMenu()}
              >
                <span aria-hidden="true">←</span> Back
              </button>
              <div>
                <p>SHOP BY CATEGORY</p>
                <h2 id="category-mega-title">Explore {activeCategory.name}</h2>
              </div>
              <button
                ref={closeButtonRef}
                type="button"
                className="category-mega-close"
                aria-label="Close category menu"
                onClick={() => closeMenu()}
              >
                ×
              </button>
            </header>

            <div className="category-mega-panels" ref={panelsRef}>
              {activePanels.map((category, index) => {
                const hasMoreLevels = Boolean(category.children?.length)
                return (
                  <section className="category-mega-panel" key={`${getCategoryKey(category)}-${index}`} aria-label={`${category.name} subcategories`}>
                    <h3>{category.name}</h3>
                    <a className="category-mega-shop-all" href={getCategoryHref(category)} onClick={(event) => { event.preventDefault(); selectCategory(category) }}>
                      Shop all {category.name}<span aria-hidden="true">↗</span>
                    </a>
                    {hasMoreLevels ? category.children.map((child) => {
                      const childHasChildren = Boolean(child.children?.length)
                      const isSelected = path[index + 1] === getCategoryKey(child)
                      const className = `category-mega-item${isSelected ? ' is-active' : ''}`
                      return childHasChildren ? (
                        <button
                          type="button"
                          className={className}
                          key={getCategoryKey(child)}
                          aria-expanded={isSelected}
                          onClick={() => setPath((current) => [...current.slice(0, index + 1), getCategoryKey(child)])}
                        >
                          {child.name}<span aria-hidden="true">›</span>
                        </button>
                      ) : (
                        <a className={className} href={getCategoryHref(child)} key={getCategoryKey(child)} onClick={(event) => { event.preventDefault(); selectCategory(child) }}>
                          {child.name}<span aria-hidden="true">↗</span>
                        </a>
                      )
                    }) : <p className="category-mega-empty">No subcategories are available.</p>}
                  </section>
                )
              })}
            </div>
          </section>
        </div>
      )}
    </section>
  )
}
