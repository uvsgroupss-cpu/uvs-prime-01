import { useEffect, useMemo, useRef, useState } from 'react'
import { formatPrice, hasGenuineDiscount } from '../data/storeUtils'
import { PageLink, PageHeading, EmptyState } from './PageLayout'
import { ProductGrid, ProductGridSkeleton } from './ProductGrid'

export function ProductsPage({ products = [], categories = [], discovery, result, status, error, onDiscoveryChange, onRetry, wishlist, onWishlist, onAdd, onBuy, onOpen, onShare, navigate, demoMode = false }) {
  const [searchDraft, setSearchDraft] = useState(discovery.search)
  const [filterDraft, setFilterDraft] = useState({
    category: discovery.category,
    minPrice: discovery.minPrice ?? '',
    maxPrice: discovery.maxPrice ?? '',
    availability: discovery.availability,
    rating: discovery.rating,
  })
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [priceError, setPriceError] = useState('')
  const filterTriggerRef = useRef(null)
  const filterDrawerRef = useRef(null)
  const total = result?.total ?? 0
  const currentPage = result?.page ?? discovery.page
  const totalPages = result?.totalPages ?? 0
  const minBound = Number(result?.filters?.minPrice ?? 0)
  const maxBound = Number(result?.filters?.maxPrice ?? 0)
  const selectedCategory = categories.find((category) => category.slug === discovery.category)
  const categoryName = selectedCategory?.name || discovery.category
    .split('-')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
  const activeFilterChips = [
    (discovery.minPrice !== undefined || discovery.maxPrice !== undefined) && {
      key: 'price',
      label: discovery.minPrice !== undefined && discovery.maxPrice !== undefined
        ? `${formatPrice(discovery.minPrice)}–${formatPrice(discovery.maxPrice)}`
        : discovery.minPrice !== undefined
          ? `From ${formatPrice(discovery.minPrice)}`
          : `Up to ${formatPrice(discovery.maxPrice)}`,
      clear: () => updateDiscovery({ minPrice: undefined, maxPrice: undefined }),
    },
    discovery.availability && {
      key: 'availability',
      label: discovery.availability === 'in-stock' ? 'In stock' : 'Out of stock',
      clear: () => updateDiscovery({ availability: '' }),
    },
    discovery.rating > 0 && {
      key: 'rating',
      label: `${discovery.rating}+ stars`,
      clear: () => updateDiscovery({ rating: 0 }),
    },
  ].filter(Boolean)

  function updateDiscovery(next, { resetPage = true } = {}) {
    onDiscoveryChange({ ...next, page: resetPage ? 1 : next.page ?? discovery.page })
  }

  useEffect(() => {
    if (!drawerOpen) return undefined
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const drawer = filterDrawerRef.current
    const trigger = filterTriggerRef.current
    const focusableElements = () => [...(drawer?.querySelectorAll(
      'button:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
    ) || [])]
    focusableElements()[0]?.focus()

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        setDrawerOpen(false)
        return
      }
      if (event.key !== 'Tab') return
      const focusable = focusableElements()
      if (!focusable.length) {
        event.preventDefault()
        drawer?.focus()
        return
      }
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && (document.activeElement === first || document.activeElement === drawer)) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousOverflow
      trigger?.focus()
      window.requestAnimationFrame(() => document.querySelector('.shop-page .mobile-filter-trigger')?.focus())
    }
  }, [drawerOpen])

  function submitSearch(event) {
    event.preventDefault()
    updateDiscovery({ search: searchDraft })
  }

  function applyFilters() {
    setPriceError('')
    const minimum = filterDraft.minPrice === '' ? undefined : Number(filterDraft.minPrice)
    const maximum = filterDraft.maxPrice === '' ? undefined : Number(filterDraft.maxPrice)
    if ((minimum !== undefined && (!Number.isFinite(minimum) || minimum < 0))
      || (maximum !== undefined && (!Number.isFinite(maximum) || maximum < 0))
      || (minimum !== undefined && maximum !== undefined && minimum > maximum)) {
      setPriceError('Enter a valid price range with minimum no higher than maximum.')
      return
    }
    updateDiscovery(filterDraft)
    setDrawerOpen(false)
  }

  function clearFilters() {
    const next = { category: '', minPrice: undefined, maxPrice: undefined, availability: '', rating: 0 }
    setFilterDraft({ ...next, minPrice: '', maxPrice: '' })
    setPriceError('')
    updateDiscovery(next)
  }

  function filterControls(suffix) {
    return <>
      <fieldset className="shop-filter-group"><legend>Category</legend>
        <label><input type="radio" name={`shop-category-${suffix}`} checked={!filterDraft.category} onChange={() => setFilterDraft((current) => ({ ...current, category: '' }))} /> All categories</label>
        {categories.map((category) => <label key={category.slug} className="category-filter-option"><input type="radio" name={`shop-category-${suffix}`} checked={filterDraft.category === category.slug} onChange={() => setFilterDraft((current) => ({ ...current, category: category.slug }))} /><span style={{ paddingLeft: `${Math.min(category.depth || 0, 4) * 10}px` }}>{category.name}</span></label>)}
      </fieldset>
      <div className="shop-filter-group price-range-fields">
        <label htmlFor={`min-price-filter-${suffix}`}>Minimum price</label><input id={`min-price-filter-${suffix}`} type="number" min="0" max={maxBound || undefined} step="1" inputMode="decimal" value={filterDraft.minPrice} onChange={(event) => setFilterDraft((current) => ({ ...current, minPrice: event.target.value }))} placeholder={String(minBound)} />
        <label htmlFor={`max-price-filter-${suffix}`}>Maximum price</label><input id={`max-price-filter-${suffix}`} type="number" min="0" max={maxBound || undefined} step="1" inputMode="decimal" value={filterDraft.maxPrice} onChange={(event) => setFilterDraft((current) => ({ ...current, maxPrice: event.target.value }))} placeholder={String(maxBound)} />
      </div>
      {result?.filters?.stockAvailable !== false && <fieldset className="shop-filter-group"><legend>Availability</legend>
        {[['', 'All products'], ['in-stock', 'In stock'], ['out-of-stock', 'Out of stock']].map(([value, label]) => <label key={value || 'all'}><input type="radio" name={`stock-filter-${suffix}`} checked={filterDraft.availability === value} onChange={() => setFilterDraft((current) => ({ ...current, availability: value }))} /> {label}</label>)}
      </fieldset>}
      <fieldset className="shop-filter-group"><legend>Customer rating</legend>
        {[0, 4, 4.5].map((value) => <label key={value}><input type="radio" name={`shop-rating-${suffix}`} checked={filterDraft.rating === value} disabled={demoMode && value > 0} onChange={() => setFilterDraft((current) => ({ ...current, rating: value }))} /> {value === 0 ? 'All ratings' : `${value}+ stars${demoMode ? ' (not provided)' : ''}`}</label>)}
      </fieldset>
      {priceError && <p className="form-feedback error" role="alert">{priceError}</p>}
      <div className="discovery-filter-actions"><button className="text-button" type="button" onClick={clearFilters}>Clear filters</button><button className="button button-primary" type="button" onClick={applyFilters}>Apply filters</button></div>
    </>
  }

  return (
    <main className={`page-shell shop-page${discovery.search ? ' is-search-results' : discovery.category ? ' is-category-results' : ''}`}>
      <div className="breadcrumbs"><PageLink to="/" navigate={navigate}>Home</PageLink><span>/</span><span aria-current="page">{discovery.search ? 'Search results' : discovery.category ? categoryName : 'Shop'}</span></div>
      <PageHeading
        eyebrow={discovery.search ? 'SEARCH RESULTS' : discovery.category ? 'SHOP BY CATEGORY' : 'THE UVS PRIME COLLECTION'}
        title={discovery.search ? `Search results for “${discovery.search}”` : discovery.category ? categoryName : 'Find your next favourite.'}
        description={discovery.search
          ? `Matches for “${discovery.search}”${discovery.category ? ` in ${categoryName}` : ''}.`
          : discovery.category ? `Browse products in ${categoryName}.` : 'Thoughtful essentials, picked to make everyday living a little better.'}
      />
      {(discovery.search || discovery.category || activeFilterChips.length > 0) && <div className="shop-active-context" aria-label="Active product search and filters">
        {discovery.search && <span className="shop-context-chip"><span>Search</span><strong>{discovery.search}</strong><button type="button" onClick={() => { setSearchDraft(''); updateDiscovery({ search: '' }) }} aria-label={`Clear search for ${discovery.search}`}>×</button></span>}
        {discovery.category && <span className="shop-context-chip"><span>Category</span><strong>{categoryName}</strong><button type="button" onClick={() => { setFilterDraft((current) => ({ ...current, category: '' })); updateDiscovery({ category: '' }) }} aria-label={`Clear category ${categoryName}`}>×</button></span>}
        {activeFilterChips.map((chip) => <span className="shop-context-chip" key={chip.key}><span>Filter</span><strong>{chip.label}</strong><button type="button" onClick={chip.clear} aria-label={`Remove ${chip.label} filter`}>×</button></span>)}
      </div>}
      <div className="shop-toolbar">
        <form className="shop-search discovery-search-form" role="search" onSubmit={submitSearch}>
          <span className="shop-search-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 5 5" /></svg></span>
          <input value={searchDraft} onChange={(event) => setSearchDraft(event.target.value)} placeholder="Search the collection" aria-label="Search products" />
          {searchDraft && <button className="discovery-search-clear" type="button" onClick={() => { setSearchDraft(''); updateDiscovery({ search: '' }) }} aria-label="Clear search">×</button>}
          <button className="discovery-search-submit" type="submit" aria-label="Submit product search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 5 5" /></svg></button>
        </form>
        <div className="shop-toolbar-actions"><span className="shop-result-count" aria-live="polite">{status === 'ready' ? `${total} ${total === 1 ? 'product' : 'products'}` : 'Products'}</span><label>Sort by<select value={discovery.sort} onChange={(event) => updateDiscovery({ sort: event.target.value })}><option value="newest">{demoMode ? 'Catalogue order' : 'Newest'}</option><option value="price-asc">Price: low to high</option><option value="price-desc">Price: high to low</option><option value="rating" disabled={demoMode}>{demoMode ? 'Top rated (not provided)' : 'Top rated'}</option><option value="popular" disabled={demoMode}>{demoMode ? 'Trending (not provided)' : 'Trending'}</option></select></label><button ref={filterTriggerRef} className="button button-outline mobile-filter-trigger" type="button" onClick={() => setDrawerOpen(true)} aria-expanded={drawerOpen} aria-controls="product-filter-drawer">Filter &amp; Sort</button></div>
      </div>
      <div className="shop-layout">
        <aside className="shop-sidebar"><div className="shop-sidebar-heading"><h2>Filter by</h2></div>{filterControls('desktop')}</aside>
        <section className="shop-results" aria-live="polite">
          {status === 'loading' ? <ProductGridSkeleton />
            : status === 'error' ? <div className="discovery-error" role="alert"><h2>Products couldn’t be loaded</h2><p>{error}</p>{onRetry && <button className="button button-outline" type="button" onClick={onRetry}>Try again</button>}</div>
              : products.length ? <><ProductGrid products={products} wishlist={wishlist} onWishlist={onWishlist} onAdd={onAdd} onBuy={onBuy} onOpen={onOpen} onShare={onShare} />
                {totalPages > 1 && <nav className="discovery-pagination" aria-label="Product result pages"><button className="button button-outline" type="button" disabled={currentPage <= 1} onClick={() => updateDiscovery({ page: currentPage - 1 }, { resetPage: false })}>Previous</button><span>Page {currentPage} of {totalPages}</span><button className="button button-outline" type="button" disabled={currentPage >= totalPages} onClick={() => updateDiscovery({ page: currentPage + 1 }, { resetPage: false })}>Next</button></nav>}
              </> : <EmptyState
                icon="⌕"
                title={discovery.search ? `No results for “${discovery.search}”` : discovery.category ? `No products in ${categoryName} yet` : 'No products found'}
                description={discovery.search
                  ? 'Try a different search, or clear the search term to browse the current catalogue.'
                  : discovery.category ? 'Try another category or clear the current filters to browse more products.' : 'Try adjusting your filters to discover more products.'}
                action={discovery.search ? 'Clear search' : 'Clear filters'}
                onClick={discovery.search ? () => { setSearchDraft(''); updateDiscovery({ search: '' }) } : clearFilters}
              />}
        </section>
      </div>
      {drawerOpen && <div className="filter-drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setDrawerOpen(false) }}><aside ref={filterDrawerRef} id="product-filter-drawer" className="filter-drawer" role="dialog" aria-modal="true" aria-label="Product filters" tabIndex="-1"><div className="drawer-heading"><h2>Filters</h2><button className="close-button" type="button" onClick={() => setDrawerOpen(false)} aria-label="Close filters">×</button></div>{filterControls('mobile')}</aside></div>}
    </main>
  )
}

export function DealsPage({ products = [], status, error, onRetry, wishlist, onWishlist, onAdd, onBuy, onOpen, onShare, navigate, demoMode = false }) {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [sort, setSort] = useState('catalogue')
  const deals = useMemo(() => products.filter(hasGenuineDiscount), [products])
  const categories = useMemo(() => [...new Set(deals.map((product) => product.category).filter((value) => typeof value === 'string' && value.trim()))]
    .sort((left, right) => left.localeCompare(right)), [deals])
  const visibleDeals = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase()
    const filtered = deals.filter((product) => (
      (!category || product.category === category)
      && (!normalizedSearch || `${product.name} ${product.description} ${product.category}`.toLowerCase().includes(normalizedSearch))
    ))
    if (sort === 'name') return filtered.sort((left, right) => left.name.localeCompare(right.name))
    if (sort === 'price-asc' || sort === 'price-desc') {
      const priceValue = (product) => {
        const value = product.numericPrice ?? product.price
        if (typeof value === 'number') return value
        if (typeof value !== 'string') return Number.NaN
        return Number(value.replace(/[^\d.-]/g, ''))
      }
      return filtered.sort((left, right) => {
        const leftPrice = priceValue(left)
        const rightPrice = priceValue(right)
        if (!Number.isFinite(leftPrice) && !Number.isFinite(rightPrice)) return 0
        if (!Number.isFinite(leftPrice)) return 1
        if (!Number.isFinite(rightPrice)) return -1
        return sort === 'price-asc' ? leftPrice - rightPrice : rightPrice - leftPrice
      })
    }
    return filtered
  }, [deals, search, category, sort])
  return (
    <main className={`page-shell deals-page deals-page--${status}`} aria-busy={status === 'loading'}>
      <div className="breadcrumbs"><PageLink to="/" navigate={navigate}>Home</PageLink><span>/</span><span aria-current="page">Price drops</span></div>
      <PageHeading eyebrow={demoMode ? 'DEMO OFFERS' : 'CURRENT PRICE DROPS'} title="Thoughtful finds, lower prices." description={demoMode ? 'Fictional sample offers for storefront testing only; these are not real discounts.' : 'Explore products where the catalogue lists an original price above the current price.'} />
      {status === 'loading'
        ? <ProductGridSkeleton label="Checking current catalogue prices" />
        : status === 'error' || status === 'unavailable'
          ? <div className="discovery-error" role="alert"><h2>{status === 'unavailable' ? 'Store service is not connected' : 'Price drops couldn’t be loaded'}</h2><p>{error || 'The current catalogue is unavailable.'}</p>{onRetry && <button className="button button-outline" type="button" onClick={onRetry}>Try again</button>}</div>
          : deals.length
            ? <>
              <div className="deals-toolbar" aria-label="Filter and sort price drops">
                <p className="deals-result-count" aria-live="polite">{visibleDeals.length} {visibleDeals.length === 1 ? 'price drop' : 'price drops'} <span>{demoMode ? 'DEMO offers only' : 'from the current catalogue'}</span></p>
                <div className="deals-toolbar-controls">
                  <label className="deals-search">Find a price drop<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search these products" /></label>
                  {categories.length > 0 && <label>Category<select value={category} onChange={(event) => setCategory(event.target.value)}><option value="">All categories</option>{categories.map((item) => <option value={item} key={item}>{item}</option>)}</select></label>}
                  <label>Sort by<select value={sort} onChange={(event) => setSort(event.target.value)}><option value="catalogue">Catalogue order</option><option value="price-asc">Price: low to high</option><option value="price-desc">Price: high to low</option><option value="name">Name: A to Z</option></select></label>
                </div>
              </div>
              {visibleDeals.length
                ? <section className="deals-results" aria-label="Products with verified price reductions"><ProductGrid products={visibleDeals} wishlist={wishlist} onWishlist={onWishlist} onAdd={onAdd} onBuy={onBuy} onOpen={onOpen} onShare={onShare} /></section>
                : <EmptyState
                  icon="⌕"
                  title="No matching price drops."
                  description="Try another search or category, or clear your selections to see all catalogue price drops."
                  action="Clear filters"
                  onClick={() => { setSearch(''); setCategory('') }}
                />}
            </>
            : <EmptyState title="No current price drops." description="There are no catalogue items with a verifiable reduced price right now." action="Explore products" navigate={navigate} />}
    </main>
  )
}

export function WishlistPage({ products, wishlist, onWishlist, onAdd, onBuy, onOpen, onShare, navigate, status = 'ready', error = '', onRetry }) {
  const saved = products.filter((product) => wishlist.includes(product.id))
  const savedHeading = `${saved.length} saved ${saved.length === 1 ? 'item' : 'items'}`
  return <main className="page-shell wishlist-page">
    <div className="breadcrumbs"><PageLink to="/" navigate={navigate}>Home</PageLink><span>/</span><span aria-current="page">Wishlist</span></div>
    <PageHeading eyebrow="SAVED FOR LATER" title="Your wishlist." description="A little collection of things you love." />
    {status === 'loading'
      ? <ProductGridSkeleton label="Loading your saved finds" />
      : status === 'error' || status === 'unavailable'
        ? <section className="wishlist-state wishlist-state--error" role="alert"><h2>Your saved finds couldn’t be loaded.</h2><p>{error || 'The catalogue service is currently unavailable.'}</p>{onRetry && <button className="button button-outline" type="button" onClick={onRetry}>Try again</button>}</section>
        : saved.length
          ? <section className="wishlist-results" aria-label="Saved products">
            <div className="wishlist-results-heading">
              <div><span className="wishlist-count">{savedHeading}</span><span>Saved products, ready when you are.</span></div>
              <PageLink to="/products" navigate={navigate}>Explore products <span aria-hidden="true">→</span></PageLink>
            </div>
            <ProductGrid products={saved} wishlist={wishlist} onWishlist={onWishlist} onAdd={onAdd} onBuy={onBuy} onOpen={onOpen} onShare={onShare} wishlistActionLabel="Remove" />
          </section>
          : wishlist.length
            ? <EmptyState icon="♡" title="Your saved items aren’t available in the current catalogue." description="The saved list is still here, but its product details aren’t available to display right now." action="Browse products" navigate={navigate} />
            : <EmptyState icon="♡" title="Nothing saved just yet." description="Tap the heart on anything that catches your eye." action="Explore products" navigate={navigate} />}
  </main>
}
