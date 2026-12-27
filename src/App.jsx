import { optimizedImageUrl, responsiveImageProps } from './data/optimized-image'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import ProductCard from './ProductCard'
import StorefrontLoadingState from './StorefrontLoadingState'

const AccountPage = lazy(() => import('./pages/AccountPage'))
const AuthPage = lazy(() => import('./pages/Authentication').then((pages) => ({ default: pages.AuthPage })))
const LoginPage = lazy(() => import('./Login'))
const CartPage = lazy(() => import('./pages/CartPage'))
const CheckoutPage = lazy(() => import('./pages/CheckoutPage'))
const DealsPage = lazy(() => import('./pages/Catalogue').then((pages) => ({ default: pages.DealsPage })))
const InfoPage = lazy(() => import('./pages/Information').then((pages) => ({ default: pages.InfoPage })))
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'))
const OrderDetailsPage = lazy(() => import('./pages/Orders').then((pages) => ({ default: pages.OrderDetailsPage })))
const OrderSuccessPage = lazy(() => import('./pages/Orders').then((pages) => ({ default: pages.OrderSuccessPage })))
const ProductDetailsPage = lazy(() => import('./pages/ProductDetailsPage'))
const ProductsPage = lazy(() => import('./pages/Catalogue').then((pages) => ({ default: pages.ProductsPage })))
const ResetPasswordPage = lazy(() => import('./pages/Authentication').then((pages) => ({ default: pages.ResetPasswordPage })))
const WishlistPage = lazy(() => import('./pages/Catalogue').then((pages) => ({ default: pages.WishlistPage })))
const VendorApplicationForm = lazy(() => import('./components/vendor/VendorApplicationForm'))
const VendorDashboard = lazy(() => import('./components/vendor/VendorDashboard'))
const VendorFinance = lazy(() => import('./components/vendor/VendorFinance'))
const VendorShipping = lazy(() => import('./components/vendor/VendorShipping'))
const VendorProductList = lazy(() => import('./components/vendor/VendorProductList'))
const VendorInventory = lazy(() => import('./components/vendor/VendorInventory'))
const VendorProfile = lazy(() => import('./components/vendor/VendorProfile'))
const VendorReports = lazy(() => import('./components/vendor/VendorReports'))
const VendorOrderList = lazy(() => import('./components/vendor/VendorOrderList'))
const VendorOrderDetail = lazy(() => import('./components/vendor/VendorOrderDetail'))
import VendorNavigation from './components/vendor/VendorNavigation'
import { formatPrice, hasGenuineDiscount, productRouteSlug } from './data/storeUtils'
import { apiConfigured, apiRequest, getAuthToken, saveAuthToken } from './api/client'
import { requestReference } from './api/request-reference.js'
import { getCategories, getProductBySlug, getProductDiscovery, getProducts } from './api/products.api'
import { getCurrentUser, logoutCustomer as revokeCustomerSession } from './api/auth.api'
import { getAdminDashboard, getAdminIdentity } from './api/admin.api'
import {
  addCartItem,
  addWishlistItem,
  clearCart as clearServerCart,
  getCart,
  getWishlist,
  removeCartItem,
  removeWishlistItem,
  updateCartItem,
} from './api/cart.api'
import { parseDiscoveryUrl, serializeDiscoveryUrl } from './discovery-url'
import { mergeGuestCart, shouldMergeGuestData, logoutCustomerSession } from './data/customerData'
import {
  CART_STORAGE_KEY,
  readDemoCart,
  readDemoWishlist,
  readOfflineCart,
  readOfflineWishlist,
  readPendingGuestCart,
  WISHLIST_STORAGE_KEY,
  writePendingGuestCart,
  clearPendingGuestCart,
  writeDemoCart,
  writeDemoWishlist,
  writeOfflineCart,
  writeOfflineWishlist,
} from './data/storefront-storage'
import { demoCatalogueEnabled, demoProducts, getDemoDiscoveryResult, isDemoProduct, isDemoProductId } from './data/demo-catalogue'
import { removeDemoCheckoutItem, updateDemoCheckoutQuantity } from './data/demo-checkout'
import { buyWishlistItem } from './wishlist-actions'
import { DEFAULT_SITE_CONTENT } from '../shared/site-content'
const AdminPanel = lazy(() => import('./AdminPanel'))
const AdminSetupPage = lazy(() => import('./AdminSetupPage'))
import { isAdminPath } from './adminNavigation'
import BrandLogo from './BrandLogo'
import HorizontalScroller from './HorizontalScroller'
import ShopByCategory from './ShopByCategory'
import ScrollToTop from './ScrollToTop'
import ChatAssistantWidget from './ChatAssistantWidget'
import { useBrand } from './brand-context-value'
import './App.css'
import './PremiumStorefront.css'

const CUSTOMER_DATA_OWNER_KEY = 'uvsprime_customer_data_owner'
const CHECKOUT_RETURN_KEY = 'uvsprime_checkout_return'
const ADMIN_RETURN_KEY = 'uvsprime_admin_return'
const VENDOR_APPLICATION_RETURN_KEY = 'uvsprime_vendor_application_return'
const DEFAULT_HERO_SLIDES = [
  {
    id: 'hero-everyday',
    image: 'https://images.unsplash.com/photo-1498049794561-7780e7231661?auto=format&fit=crop&w=1200&q=85',
    alt: 'A curated collection of modern technology and lifestyle essentials',
    eyebrow: 'THE EVERYDAY, ELEVATED',
    title: 'Good things.\nBetter living.',
    description: 'Thoughtful finds for every corner of your life. Discover the pieces you’ll love, at prices that feel just right.',
    note: 'Find your new favourite',
    subnote: 'A little something for every day',
    ctaLabel: 'Discover the collection',
    ctaHref: '#products',
  },
  {
    id: 'hero-good-stuff',
    image: 'https://images.unsplash.com/photo-1494438639946-1ebd1d20bf85?auto=format&fit=crop&w=1200&q=85',
    alt: 'Warm, considered details for a more comfortable home',
    eyebrow: 'A LITTLE MORE LOVELY',
    title: 'Make room for\nthe good stuff.',
    description: 'Well-chosen details make everyday routines feel special. Find something lovely for the spaces you call home.',
    note: 'Thoughtful by design',
    subnote: 'Made for your everyday',
    ctaLabel: 'Discover the collection',
    ctaHref: '#products',
  },
  {
    id: 'hero-favourite',
    image: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=1200&q=85',
    alt: 'A timeless watch selected for everyday wear',
    eyebrow: 'GOOD THINGS, CHOSEN WELL',
    title: 'Find your next\neveryday favourite.',
    description: 'Explore dependable essentials, distinctive details and small upgrades that make every day feel a little better.',
    note: 'A good find, every time',
    subnote: 'Curated with a little care',
    ctaLabel: 'Discover the collection',
    ctaHref: '#products',
  },
]
const CATEGORY_IMAGE_FALLBACKS = {
  fashion: 'https://images.unsplash.com/photo-1553062407-98eeb64c6a62?auto=format&fit=crop&w=720&q=85',
  electronics: 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=720&q=85',
  accessories: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&w=720&q=85',
  home: 'https://images.unsplash.com/photo-1586023492125-27b2c045efd7?auto=format&fit=crop&w=720&q=85',
}

function getCategoryImageFallback(categoryName) {
  const category = categoryName.toLowerCase()
  if (/fashion|clothing|apparel/.test(category)) return CATEGORY_IMAGE_FALLBACKS.fashion
  if (/electronic|tech/.test(category)) return CATEGORY_IMAGE_FALLBACKS.electronics
  if (/accessor|jewel|watch/.test(category)) return CATEGORY_IMAGE_FALLBACKS.accessories
  if (/home|lifestyle|kitchen|decor/.test(category)) return CATEGORY_IMAGE_FALLBACKS.home
  return CATEGORY_IMAGE_FALLBACKS.home
}

function safeHeroSlides(rows) {
  if (!Array.isArray(rows)) return DEFAULT_HERO_SLIDES
  const slides = rows.filter((slide) => {
    if (!slide || typeof slide.id !== 'string' || typeof slide.title !== 'string') return false
    if (!['#products', '#offers', '/products'].includes(slide.ctaHref)) return false
    if (typeof slide.image !== 'string') return false
    if (slide.image.startsWith('/') && !slide.image.startsWith('//')) {
      try {
        const path = decodeURIComponent(slide.image.split(/[?#]/, 1)[0])
        if (path.includes('\\') || path.split('/').some((part) => part === '.' || part === '..')) return false
      } catch {
        return false
      }
    } else {
      try {
        if (!['http:', 'https:'].includes(new URL(slide.image).protocol)) return false
      } catch {
        return false
      }
    }
    return true
  })
  return slides.length ? slides : DEFAULT_HERO_SLIDES
}

function readStoredList(key) {
  try {
    const stored = JSON.parse(localStorage.getItem(key) || '[]')
    return Array.isArray(stored) ? stored : []
  } catch (error) {
    console.error(`Unable to read ${key} from local storage.`, error)
    return []
  }
}

function flattenCategoryTree(nodes) {
  return nodes.flatMap((node) => [{ ...node, depth: 0 }, ...flattenCategoryTree(node.children || []).map((child) => ({ ...child, depth: child.depth + 1 }))])
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="10.8" cy="10.8" r="6.8" />
      <path d="m16 16 5 5" />
    </svg>
  )
}

function CartIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 4h2l2.2 10.2a2 2 0 0 0 2 1.6h8.7a2 2 0 0 0 1.9-1.5L21 8H6" />
      <circle cx="10" cy="20" r="1" />
      <circle cx="18" cy="20" r="1" />
    </svg>
  )
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 6h18M8 6V4h8v2m2 0-.8 14H6.8L6 6m4 4v7m4-7v7" />
    </svg>
  )
}

function HeroTitle({ title }) {
  const lines = title.split('\n')
  return <>{lines[0]}{lines.length > 1 && <><br /><em>{lines.slice(1).join(' ')}</em></>}</>
}

function handleInternalLinkClick(event, navigate, destination) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  navigate(destination)
}

function getWhatsAppHref(value) {
  const digits = String(value || '').replace(/\D/g, '')
  return digits.length >= 8 ? `https://wa.me/${digits}` : ''
}

function App() {
  const [query, setQuery] = useState(() => parseDiscoveryUrl(window.location.search).search)
  const [category, setCategory] = useState('All products')
  const [selectedBrand, setSelectedBrand] = useState('')
  const [route, setRoute] = useState(() => window.location.pathname.replace(/\/+$/, '') || '/')
  const [locationSearch, setLocationSearch] = useState(() => window.location.search)
  const [demoCatalogActive, setDemoCatalogActive] = useState(demoCatalogueEnabled && !apiConfigured)
  const demoCatalogActiveRef = useRef(demoCatalogueEnabled && !apiConfigured)
  const realCatalogueResponseRef = useRef(false)
  const catalogueListFailedRef = useRef(false)
  const discoveryRequestPendingRef = useRef(false)
  const discoveryRequestIdRef = useRef(0)
  const [cart, setCart] = useState(() => demoCatalogueEnabled && !apiConfigured
    ? readDemoCart()
    : apiConfigured ? readStoredList(CART_STORAGE_KEY) : readOfflineCart())
  const [wishlist, setWishlist] = useState(() => demoCatalogueEnabled && !apiConfigured
    ? readDemoWishlist()
    : apiConfigured ? readStoredList(WISHLIST_STORAGE_KEY) : readOfflineWishlist())
  const cartRef = useRef(cart)
  useLayoutEffect(() => {
    cartRef.current = cart
  }, [cart])
  const wishlistRef = useRef(wishlist)
  const [catalogue, setCatalogue] = useState(() => demoCatalogueEnabled && !apiConfigured ? demoProducts : [])
  const catalogueRef = useRef(catalogue)
  useLayoutEffect(() => {
    catalogueRef.current = catalogue
  }, [catalogue])
  const [catalogueStatus, setCatalogueStatus] = useState(apiConfigured ? 'loading' : demoCatalogueEnabled ? 'ready' : 'unavailable')
  const [catalogueError, setCatalogueError] = useState('')
  const [catalogueRetry, setCatalogueRetry] = useState(0)
  const [categoryTree, setCategoryTree] = useState([])
  const [discoveryResult, setDiscoveryResult] = useState({ items: [], total: 0, page: 1, pageSize: 12, totalPages: 0, filters: { categories: [] } })
  const [discoveryStatus, setDiscoveryStatus] = useState(apiConfigured || demoCatalogueEnabled ? 'loading' : 'error')
  const [discoveryError, setDiscoveryError] = useState(apiConfigured || demoCatalogueEnabled ? '' : 'The product catalogue is unavailable because the store service is not connected.')
  const [discoveryRetry, setDiscoveryRetry] = useState(0)
  const [productDetailState, setProductDetailState] = useState({ key: '', status: 'loading', error: '' })
  const [productDetailRetry, setProductDetailRetry] = useState(0)
  const [currentUser, setCurrentUser] = useState(null)
  const [authLoading, setAuthLoading] = useState(() => apiConfigured && Boolean(getAuthToken()))
  const [adminStatus, setAdminStatus] = useState('loading')
  const [adminIdentity, setAdminIdentity] = useState(null)
  const [adminError, setAdminError] = useState('')
  const [adminDashboard, setAdminDashboard] = useState(null)
  const [adminDashboardStatus, setAdminDashboardStatus] = useState('loading')
  const [adminDashboardError, setAdminDashboardError] = useState('')
  const [adminDashboardRetry, setAdminDashboardRetry] = useState(0)
  const [cartOpen, setCartOpen] = useState(false)
  const cartTriggerRef = useRef(null)
  const cartPanelRef = useRef(null)
  const [categoryDrawerOpen, setCategoryDrawerOpen] = useState(false)
  const categoryDrawerTriggerRef = useRef(null)
  const categoryDrawerRef = useRef(null)
  const [categoryDropdownOpen, setCategoryDropdownOpen] = useState(false)
  const categoryDropdownRef = useRef(null)
  const categoryDropdownTriggerRef = useRef(null)
  const [notice, setNotice] = useState('')
  const [searchFocused, setSearchFocused] = useState(false)
  const [activeSearchSuggestion, setActiveSearchSuggestion] = useState(-1)
  const [activeHeroSlide, setActiveHeroSlide] = useState(0)
  const [heroSlides, setHeroSlides] = useState(DEFAULT_HERO_SLIDES)
  const heroSwipeStart = useRef(null)
  const [headerScrolled, setHeaderScrolled] = useState(false)
  const [showScrollToTop, setShowScrollToTop] = useState(false)
  const { brand } = useBrand()
  const [siteContent, setSiteContent] = useState(DEFAULT_SITE_CONTENT)
  const [siteContentError, setSiteContentError] = useState('')
  useEffect(() => {
    if (!cartOpen) return undefined
    const dialog = cartPanelRef.current
    if (!dialog) return undefined
    const previousFocus = document.activeElement
    const focusableSelector = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    const getFocusable = () => [...dialog.querySelectorAll(focusableSelector)]
    const focusable = getFocusable()
    ;(focusable[0] || dialog).focus()
    function keepFocusInDialog(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setCartOpen(false)
        return
      }
      if (event.key !== 'Tab') return
      const currentFocusable = getFocusable()
      if (!currentFocusable.length) {
        event.preventDefault()
        dialog.focus()
        return
      }
      const first = currentFocusable[0]
      const last = currentFocusable[currentFocusable.length - 1]
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', keepFocusInDialog)
    return () => {
      document.removeEventListener('keydown', keepFocusInDialog)
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus()
    }
  }, [cartOpen])
  useEffect(() => {
    if (!categoryDrawerOpen) return undefined
    const dialog = categoryDrawerRef.current
    if (!dialog) return undefined
    const previousFocus = document.activeElement
    const previousOverflow = document.body.style.overflow
    const focusableSelector = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
    const getFocusable = () => [...dialog.querySelectorAll(focusableSelector)]
    document.body.style.overflow = 'hidden'
    ;(getFocusable()[0] || dialog).focus()
    function handleDrawerKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setCategoryDrawerOpen(false)
        return
      }
      if (event.key !== 'Tab') return
      const focusable = getFocusable()
      if (!focusable.length) {
        event.preventDefault()
        dialog.focus()
        return
      }
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', handleDrawerKeyDown)
    return () => {
      document.removeEventListener('keydown', handleDrawerKeyDown)
      document.body.style.overflow = previousOverflow
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus()
    }
  }, [categoryDrawerOpen])
  useEffect(() => {
    if (!categoryDropdownOpen) return undefined
    function closeOnOutsideClick(event) {
      if (!categoryDropdownRef.current?.contains(event.target)) setCategoryDropdownOpen(false)
    }
    function closeOnEscape(event) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setCategoryDropdownOpen(false)
      categoryDropdownTriggerRef.current?.focus()
    }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [categoryDropdownOpen])
  useEffect(() => {
    const mobileViewport = window.matchMedia('(max-width: 767px)')
    function closeMenusOnViewportChange() {
      setCategoryDrawerOpen(false)
      setCategoryDropdownOpen(false)
    }
    mobileViewport.addEventListener('change', closeMenusOnViewportChange)
    return () => mobileViewport.removeEventListener('change', closeMenusOnViewportChange)
  }, [])
  useEffect(() => {
    if (!apiConfigured) return undefined
    let active = true
    let requestVersion = 0
    const loadSiteContent = () => {
      const currentVersion = ++requestVersion
      apiRequest('/site-content', { cache: 'no-store' })
        .then((content) => {
          if (!active || currentVersion !== requestVersion) return
          if (content?.footer && content?.policies) {
            setSiteContent(content)
            setSiteContentError('')
          } else {
            setSiteContentError('The store returned invalid site content.')
          }
        })
        .catch((error) => {
          if (active && currentVersion === requestVersion) setSiteContentError(error.message)
        })
    }
    loadSiteContent()
    window.addEventListener('focus', loadSiteContent)
    return () => {
      active = false
      requestVersion += 1
      window.removeEventListener('focus', loadSiteContent)
    }
  }, [route])
  const noticeTimer = useRef(null)
  const cartMutationRef = useRef(Promise.resolve())
  const wishlistMutationRef = useRef(Promise.resolve())
  const wishlistMutationVersionRef = useRef(0)
  const enqueueCartMutation = useCallback((operation) => {
    const queuedOperation = cartMutationRef.current.then(operation, operation)
    cartMutationRef.current = queuedOperation.catch(() => {})
    return queuedOperation
  }, [])
  const applyServerCart = useCallback((remoteCart) => {
    const nextCart = remoteCart.items.map((item) => ({ ...item, price: item.numericPrice }))
    cartRef.current = nextCart
    setCart(nextCart)
  }, [])
  const applyWishlist = useCallback((productIds) => {
    wishlistRef.current = productIds
    setWishlist(productIds)
  }, [])
  const clearForeignCustomerCache = useCallback((userId) => {
    const ownerId = localStorage.getItem(CUSTOMER_DATA_OWNER_KEY)
    if (ownerId && ownerId !== userId && ownerId !== `pending:${userId}`) {
      cartRef.current = []
      setCart([])
      applyWishlist([])
    }
  }, [applyWishlist])
  const showNotice = useCallback((message) => {
    window.clearTimeout(noticeTimer.current)
    setNotice(message)
    noticeTimer.current = window.setTimeout(() => setNotice(''), 2600)
  }, [])
  const activateDemoCatalogue = useCallback(() => {
    demoCatalogActiveRef.current = true
    const demoCart = readDemoCart()
    const demoWishlist = readDemoWishlist()
    cartRef.current = demoCart
    wishlistRef.current = demoWishlist
    setCart(demoCart)
    setWishlist(demoWishlist)
    setCatalogue(demoProducts)
    setCategoryTree([])
    setCatalogueError('')
    setCatalogueStatus('ready')
    setDemoCatalogActive(true)
  }, [])
  const deactivateDemoCatalogue = useCallback(() => {
    demoCatalogActiveRef.current = false
    const realCart = apiConfigured ? readStoredList(CART_STORAGE_KEY) : readOfflineCart()
    const realWishlist = apiConfigured ? readStoredList(WISHLIST_STORAGE_KEY) : readOfflineWishlist()
    cartRef.current = realCart
    wishlistRef.current = realWishlist
    setCart(realCart)
    setWishlist(realWishlist)
    setDemoCatalogActive(false)
  }, [])
  const navigate = useCallback((path) => {
    const destination = new URL(path.startsWith('/') ? path : `/${path}`, window.location.origin)
    const destinationRoute = destination.pathname.replace(/\/+$/, '') || '/'
    if (destinationRoute !== '/products' && demoCatalogueEnabled && catalogueListFailedRef.current
      && !realCatalogueResponseRef.current && !demoCatalogActiveRef.current) activateDemoCatalogue()
    const nextPath = `${destination.pathname}${destination.search}${destination.hash}`
    const locationChanged = `${window.location.pathname}${window.location.search}${window.location.hash}` !== nextPath
    if (locationChanged) window.history.pushState({}, '', nextPath)
    setAdminIdentity(null)
    setAdminStatus('loading')
    setAdminError('')
    setAdminDashboard(null)
    setAdminDashboardStatus('loading')
    setAdminDashboardError('')
    setRoute(destination.pathname.replace(/\/+$/, '') || '/')
    setLocationSearch(destination.search)
    setQuery(parseDiscoveryUrl(destination.search).search)
    if (locationChanged && destination.pathname.replace(/\/+$/, '') === '/products') {
      setDiscoveryStatus('loading')
      setDiscoveryError('')
    }
    setCategoryDrawerOpen(false)
    setCategoryDropdownOpen(false)
    setCartOpen(false)
  }, [activateDemoCatalogue])
  const syncSignedInData = useCallback(async (guestCart, userId, allowGuestMerge = false) => {
    if (demoCatalogActiveRef.current) return
    const ownerId = localStorage.getItem(CUSTOMER_DATA_OWNER_KEY)
    const mergeGuestData = shouldMergeGuestData(ownerId, allowGuestMerge, userId)
    let guestCartToMerge = guestCart
    if (mergeGuestData) {
      const pendingOwnerId = `pending:${userId}`
      if (ownerId === pendingOwnerId) {
        guestCartToMerge = [...readPendingGuestCart(pendingOwnerId), ...guestCart]
      } else {
        writePendingGuestCart(pendingOwnerId, guestCart)
        localStorage.setItem(CUSTOMER_DATA_OWNER_KEY, pendingOwnerId)
      }
    }
    const shouldLoadProducts = catalogueRef.current.length === 0
    const [remoteProductsResult, initialCart, initialWishlist] = await Promise.all([
      shouldLoadProducts ? getProducts() : Promise.resolve(null),
      getCart(),
      getWishlist(),
    ])
    if (demoCatalogActiveRef.current) return
    const remoteProducts = remoteProductsResult || catalogueRef.current
    const remoteWishlistIds = new Set(initialWishlist.map((item) => item.id))
    let cartChanged = false
    if (mergeGuestData && guestCartToMerge.length > 0) {
      await mergeGuestCart(guestCartToMerge, initialCart, {
        addItem: (body) => enqueueCartMutation(() => addCartItem(body)),
        updateItem: (cartItemId, quantity) => enqueueCartMutation(() => updateCartItem(cartItemId, quantity)),
      })
      cartChanged = true
    }
    const wishlistToAdd = mergeGuestData
      ? wishlistRef.current.filter((id) => !remoteWishlistIds.has(id))
      : []
    if (wishlistToAdd.length > 0) {
      await Promise.all(wishlistToAdd.map((localProductId) => addWishlistItem(localProductId)))
    }
    const [updatedCart, updatedWishlist] = await Promise.all([
      cartChanged ? getCart() : Promise.resolve(initialCart),
      wishlistToAdd.length > 0 ? getWishlist() : Promise.resolve(initialWishlist),
    ])
    if (demoCatalogActiveRef.current) return
    localStorage.setItem(CUSTOMER_DATA_OWNER_KEY, userId)
    if (mergeGuestData) clearPendingGuestCart()
    applyServerCart(updatedCart)
    applyWishlist(updatedWishlist.map((item) => item.id))
    if (remoteProductsResult || wishlistToAdd.length > 0) {
      setCatalogue(() => {
        const productsById = new Map([...remoteProducts, ...updatedWishlist].map((product) => [product.id, product]))
        return [...productsById.values()]
      })
    }
  }, [applyServerCart, applyWishlist, enqueueCartMutation])

  useEffect(() => {
    if (demoCatalogActive) {
      writeDemoCart(cart)
      return
    }
    if (apiConfigured) {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart))
      return
    }
    writeOfflineCart(cart)
  }, [cart, demoCatalogActive])

  useEffect(() => {
    if (demoCatalogActive) {
      writeDemoWishlist(wishlist)
      return
    }
    if (apiConfigured) {
      localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(wishlist))
      return
    }
    writeOfflineWishlist(wishlist)
  }, [wishlist, demoCatalogActive])

  const visibleProducts = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase()
    return catalogue.filter((product) => {
      const matchesQuery = !normalizedQuery
        || `${product.name} ${product.description} ${product.category}`.toLowerCase().includes(normalizedQuery)
      return matchesQuery && (category === 'All products' || product.category === category)
        && (!selectedBrand || product.brand === selectedBrand)
    })
  }, [catalogue, category, query, selectedBrand])

  const cartCount = cart.reduce((total, item) => total + item.quantity, 0)
  const flattenedCategories = flattenCategoryTree(categoryTree)
  const categoryItems = [...new Set((flattenedCategories.length ? flattenedCategories.map((item) => item.name) : catalogue.map((product) => product.category)).filter(Boolean))]
  const activeCategories = ['All products', ...categoryItems]
  const categoryNavItems = [
    { name: 'All products', slug: '' },
    ...(flattenedCategories.length ? flattenedCategories : categoryItems.map((name) => ({
      name,
      slug: name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
      depth: 0,
    }))),
  ]
  const normalizedSearchQuery = query.trim().toLowerCase()
  const searchSuggestionCategories = categoryNavItems
    .filter((item) => item.slug && item.name.toLowerCase().includes(normalizedSearchQuery))
    .slice(0, 3)
  const searchSuggestionProducts = catalogue
    .filter((product) => `${product.name} ${product.description} ${product.category}`.toLowerCase().includes(normalizedSearchQuery))
    .slice(0, 5)
  const searchSuggestionItems = [
    ...searchSuggestionCategories.map((item) => ({ type: 'category', item })),
    ...searchSuggestionProducts.map((item) => ({ type: 'product', item })),
  ]
  const searchPopupOpen = searchFocused && Boolean(query.trim())
  const activeSearchSuggestionId = searchPopupOpen
    && activeSearchSuggestion >= 0
    && activeSearchSuggestion < searchSuggestionItems.length
    ? `search-suggestion-${activeSearchSuggestion}`
    : undefined

  function activateSearchSuggestion(index) {
    const suggestion = searchSuggestionItems[index]
    if (!suggestion) return
    setSearchFocused(false)
    setActiveSearchSuggestion(-1)
    if (suggestion.type === 'category') {
      setSelectedBrand('')
      const params = serializeDiscoveryUrl({
        ...(route === '/products' ? discovery : {}),
        category: suggestion.item.slug,
        search: '',
        page: 1,
      })
      navigate(`/products${params.size ? `?${params}` : ''}`)
      return
    }
    navigate(`/product/${productRouteSlug(suggestion.item)}`)
  }

  function selectHeaderCategory(item) {
    setCategory(item.name)
    setSelectedBrand('')
    setCategoryDrawerOpen(false)
    setCategoryDropdownOpen(false)
    if (route !== '/') {
      const params = serializeDiscoveryUrl({ ...discovery, category: item.slug, page: 1 })
      navigate(`/products${params.size ? `?${params}` : ''}`)
    } else {
      document.querySelector('#products')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    }
  }

  function handleSearchKeyDown(event) {
    if (event.key === 'Escape') {
      if (searchPopupOpen) {
        event.preventDefault()
        setSearchFocused(false)
        setActiveSearchSuggestion(-1)
      }
      return
    }
    if (!searchPopupOpen || !searchSuggestionItems.length) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveSearchSuggestion((index) => (index + 1) % searchSuggestionItems.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveSearchSuggestion((index) => index <= 0 ? searchSuggestionItems.length - 1 : index - 1)
    } else if (event.key === 'Enter' && activeSearchSuggestionId) {
      event.preventDefault()
      activateSearchSuggestion(activeSearchSuggestion)
    }
  }
  const showcaseCategories = categoryTree.length
    ? categoryTree
    : categoryItems.map((name) => ({
      name,
      slug: name.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
      image: null,
    }))
  const brandItems = [...new Set(catalogue.map((product) => typeof product.brand === 'string' ? product.brand.trim() : '').filter(Boolean))]
    .sort((left, right) => left.localeCompare(right))
  const homepageProductGroups = useMemo(() => {
    const remaining = [...visibleProducts]
    const groups = []
    const addGroup = (title, predicate) => {
      const items = remaining.filter(predicate)
      if (!items.length) return
      const includedIds = new Set(items.map((product) => product.id))
      for (let index = remaining.length - 1; index >= 0; index -= 1) {
        if (includedIds.has(remaining[index].id)) remaining.splice(index, 1)
      }
      groups.push({ title, items })
    }
    addGroup('Featured Products', (product) => product.isFeatured === true)
    addGroup('Trending Products', (product) => product.isTrending === true)
    addGroup('New Arrivals', (product) => product.isNewArrival === true)
    addGroup('Current Price Drops', hasGenuineDiscount)
    if (remaining.length) groups.push({ title: groups.length ? 'More to Explore' : 'Shop All Products', items: remaining })
    return groups
  }, [visibleProducts])
  const discovery = parseDiscoveryUrl(locationSearch)
  const renderedDiscoveryResult = demoCatalogActive && route === '/products'
    ? getDemoDiscoveryResult(discovery)
    : discoveryResult
  const renderedDiscoveryStatus = demoCatalogActive && route === '/products' ? 'ready' : discoveryStatus
  const detailSlug = route.startsWith('/product/') ? route.slice('/product/'.length) : ''
  const detailProduct = catalogue.find((item) => item.slug === detailSlug || item.id === detailSlug)
    || (demoCatalogActive || !apiConfigured ? catalogue.find((item) => productRouteSlug(item) === detailSlug) : undefined)
  const detailRequestKey = `${route}:${productDetailRetry}`
  const detailLoadStatus = demoCatalogActive
    ? detailProduct ? 'ready' : 'not-found'
    : !apiConfigured
    ? 'error'
    : productDetailState.key === detailRequestKey ? productDetailState.status : 'loading'

  useEffect(() => {
    const handlePopState = () => {
      const nextRoute = window.location.pathname.replace(/\/+$/, '') || '/'
      if (nextRoute !== '/products' && demoCatalogueEnabled && catalogueListFailedRef.current
        && !realCatalogueResponseRef.current && !demoCatalogActiveRef.current) activateDemoCatalogue()
      setAdminIdentity(null)
      setAdminStatus('loading')
      setAdminDashboard(null)
      setAdminDashboardStatus('loading')
      setRoute(window.location.pathname.replace(/\/+$/, '') || '/')
      setLocationSearch(window.location.search)
      setQuery(parseDiscoveryUrl(window.location.search).search)
      if (window.location.pathname.replace(/\/+$/, '') === '/products') {
        setDiscoveryStatus(apiConfigured ? 'loading' : 'error')
        setDiscoveryError(apiConfigured ? '' : 'The product catalogue is unavailable because the store service is not connected.')
      }
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [activateDemoCatalogue])

  useEffect(() => {
    if (route !== '/products') return
    const canonical = serializeDiscoveryUrl(parseDiscoveryUrl(locationSearch)).toString()
    if (new URLSearchParams(locationSearch).toString() === canonical) return
    window.history.replaceState(window.history.state, '', `${route}${canonical ? `?${canonical}` : ''}`)
  }, [route, locationSearch])

  useEffect(() => {
    if (route !== '/products') return undefined
    if (demoCatalogActive) return undefined
    if (!apiConfigured) return undefined
    let active = true
    const requestId = ++discoveryRequestIdRef.current
    discoveryRequestPendingRef.current = true
    const currentDiscovery = parseDiscoveryUrl(locationSearch)
    const params = serializeDiscoveryUrl(currentDiscovery)
    params.set('page', String(currentDiscovery.page))
    params.set('limit', '12')
    getProductDiscovery(params)
      .then((result) => {
        realCatalogueResponseRef.current = true
        catalogueListFailedRef.current = false
        if (discoveryRequestIdRef.current === requestId) discoveryRequestPendingRef.current = false
        if (!active) return
        if (demoCatalogActiveRef.current) deactivateDemoCatalogue()
        setCatalogueStatus('ready')
        setCatalogueError('')
        setCatalogue((current) => {
          const productsById = new Map(current.filter((product) => !isDemoProduct(product)).map((product) => [product.id, product]))
          for (const product of result.items) productsById.set(product.id, product)
          return [...productsById.values()]
        })
        setDiscoveryResult(result)
        setDiscoveryStatus('ready')
        setDiscoveryError('')
        if (result.page !== currentDiscovery.page) {
          const corrected = serializeDiscoveryUrl({ ...currentDiscovery, page: result.page }).toString()
          window.history.replaceState(window.history.state, '', `${route}${corrected ? `?${corrected}` : ''}`)
        }
      })
      .catch((error) => {
        if (discoveryRequestIdRef.current === requestId) discoveryRequestPendingRef.current = false
        if (!active) return
        setDiscoveryError(error.message || 'Products could not be loaded. Please try again.')
        setDiscoveryStatus('error')
        if (demoCatalogueEnabled && catalogueListFailedRef.current && !realCatalogueResponseRef.current
          && !demoCatalogActiveRef.current) activateDemoCatalogue()
      })
    return () => {
      active = false
    }
  }, [route, locationSearch, discoveryRetry, demoCatalogActive, deactivateDemoCatalogue, activateDemoCatalogue])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [route])

  useEffect(() => {
    const handleScroll = () => {
      setHeaderScrolled(window.scrollY > 12)
      setShowScrollToTop(window.scrollY > 300)
    }
    window.addEventListener('scroll', handleScroll, { passive: true })
    handleScroll()
    return () => window.removeEventListener('scroll', handleScroll)
  }, [])

  useEffect(() => {
    const targets = document.querySelectorAll(
      'main > section, .page-heading, .shop-sidebar, .shop-results > .product-grid, .detail-gallery, .detail-copy, .cart-page-layout, .account-layout, .checkout-layout, .info-hero, .info-content, .order-success-page, .auth-art, .auth-card, .site-footer',
    )
    if (!('IntersectionObserver' in window)) {
      targets.forEach((target) => target.classList.add('is-revealed'))
      return undefined
    }
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-revealed')
          observer.unobserve(entry.target)
        }
      })
    }, { threshold: 0.08, rootMargin: '0px 0px -35px 0px' })
    targets.forEach((target) => {
      target.classList.add('scroll-reveal')
      observer.observe(target)
    })
    return () => observer.disconnect()
  }, [route])

  useEffect(() => {
    if (route !== '/' || heroSlides.length < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined
    const timer = window.setInterval(() => setActiveHeroSlide((current) => (current + 1) % heroSlides.length), 7600)
    return () => window.clearInterval(timer)
  }, [route, heroSlides.length])

  useEffect(() => {
    heroSwipeStart.current = null
  }, [activeHeroSlide])

  useEffect(() => () => window.clearTimeout(noticeTimer.current), [])

  useEffect(() => {
    if (!apiConfigured) {
      if (demoCatalogueEnabled && !demoCatalogActiveRef.current) activateDemoCatalogue()
      return undefined
    }
    let active = true
    Promise.allSettled([getProducts(), getCategories()])
      .then(([productsResponse, categoriesResponse]) => {
        if (productsResponse.status === 'fulfilled' && Array.isArray(productsResponse.value)) {
          realCatalogueResponseRef.current = true
          catalogueListFailedRef.current = false
        }
        if (!active) return
        if (productsResponse.status !== 'fulfilled' || !Array.isArray(productsResponse.value)) {
          const error = productsResponse.status === 'rejected'
            ? productsResponse.reason
            : new Error('The product catalogue could not be loaded.')
          catalogueListFailedRef.current = true
          if (demoCatalogueEnabled && !realCatalogueResponseRef.current
            && (window.location.pathname.replace(/\/+$/, '') || '/') === '/products'
            && discoveryRequestPendingRef.current) return
          if (demoCatalogueEnabled && !realCatalogueResponseRef.current) {
            if (!demoCatalogActiveRef.current) activateDemoCatalogue()
            setDiscoveryStatus('ready')
            setDiscoveryError('')
            return
          }
          if (demoCatalogueEnabled && realCatalogueResponseRef.current) {
            setCatalogueStatus('ready')
            setCatalogueError('')
            showNotice(error.message || 'The current product list could not be refreshed.')
            return
          }
          throw error
        }
        const result = productsResponse.value
        setCatalogue((current) => {
          const currentById = new Map(current.map((product) => [product.id, product]))
          return result.map((product) => {
            const existing = currentById.get(product.id)
            return Array.isArray(existing?.priceHistory)
              ? { ...product, priceHistory: existing.priceHistory }
              : product
          })
        })
        if (demoCatalogActiveRef.current) deactivateDemoCatalogue()
        if (categoriesResponse.status === 'fulfilled' && Array.isArray(categoriesResponse.value)) {
          setCategoryTree(categoriesResponse.value)
        } else {
          setCategoryTree([])
          if (categoriesResponse.status === 'rejected') showNotice(categoriesResponse.reason.message || 'Product categories could not be loaded.')
        }
        setCatalogueStatus('ready')
        setCatalogueError('')
      })
      .catch((error) => {
        if (active) {
          setCatalogueStatus('error')
          setCatalogueError(error.message || 'The product catalogue could not be loaded.')
          showNotice(error.message)
        }
      })
    return () => { active = false }
  }, [showNotice, catalogueRetry, activateDemoCatalogue, deactivateDemoCatalogue])

  useEffect(() => {
    if (!apiConfigured || route !== '/') return undefined
    let active = true
    apiRequest('/storefront/hero')
      .then((slides) => {
        if (!active) return
        setHeroSlides(safeHeroSlides(slides))
        setActiveHeroSlide(0)
      })
      .catch((error) => {
        if (active) showNotice(error.message)
      })
    return () => { active = false }
  }, [route, showNotice])

  useEffect(() => {
    if (!route.startsWith('/product/')) return undefined
    const slug = route.slice('/product/'.length)
    if (!apiConfigured || demoCatalogActive || isDemoProductId(slug)) return undefined
    let active = true
    const key = `${route}:${productDetailRetry}`
    getProductBySlug(slug)
      .then((product) => {
        if (!active) return
        setCatalogue((current) => current.some((item) => item.id === product.id)
          ? current.map((item) => item.id === product.id ? product : item)
          : [...current, product])
        setProductDetailState({ key, status: 'ready', error: '' })
      })
      .catch((error) => {
        if (!active) return
        if (error.status === 404) {
          setProductDetailState({ key, status: 'not-found', error: '' })
          return
        }
        setProductDetailState({ key, status: 'error', error: error.message || 'This product could not be loaded. Please try again.' })
      })
    return () => { active = false }
  }, [route, productDetailRetry, demoCatalogActive])

  useEffect(() => {
    if (!apiConfigured || !getAuthToken()) return undefined
    let active = true
    getCurrentUser()
      .then(async (user) => {
        if (!active) return
        try {
          await syncSignedInData(cartRef.current, user.id)
        } catch (error) {
          if (active) {
            clearForeignCustomerCache(user.id)
            showNotice(error.message)
          }
        }
        if (active) setCurrentUser(user)
      })
      .catch((error) => {
        if (error.status === 401) {
          saveAuthToken(null)
          if (!localStorage.getItem(CUSTOMER_DATA_OWNER_KEY)) localStorage.setItem(CUSTOMER_DATA_OWNER_KEY, 'unknown')
          if (active) setCurrentUser(null)
        }
        if (active && error.status !== 401) showNotice(error.message)
      })
      .finally(() => { if (active) setAuthLoading(false) })
    return () => { active = false }
  }, [clearForeignCustomerCache, showNotice, syncSignedInData])

  useEffect(() => {
    if (route.startsWith('/account') && !authLoading && !currentUser) {
      if (/^\/account\/orders\/[^/]+$/.test(route)) sessionStorage.setItem(CHECKOUT_RETURN_KEY, route)
      // Redirecting synchronizes the browser location and resets route state.
      // oxlint-disable-next-line react/set-state-in-effect
      navigate('/login')
    }
  }, [route, authLoading, currentUser, navigate])

  useEffect(() => {
    if (!['/vendor/apply', '/login', '/register'].includes(route)) {
      sessionStorage.removeItem(VENDOR_APPLICATION_RETURN_KEY)
    }
  }, [route])

  useEffect(() => {
    if (!isAdminPath(route)) return undefined
    if (authLoading) return undefined
    if (!currentUser) {
      if (route === '/admin/login') {
        if (!isAdminPath(sessionStorage.getItem(ADMIN_RETURN_KEY) || '')) {
          sessionStorage.setItem(ADMIN_RETURN_KEY, '/admin/dashboard')
        }
        return undefined
      }
      sessionStorage.setItem(ADMIN_RETURN_KEY, route === '/admin' ? '/admin/dashboard' : route)
      // Redirecting synchronizes the browser location and resets route state.
      // oxlint-disable-next-line react/set-state-in-effect
      navigate('/admin/login')
      return undefined
    }

    let active = true
    getAdminIdentity()
      .then((identity) => {
        if (!active) return
        if (route === '/admin/login') navigate('/admin')
        setAdminIdentity(identity)
        setAdminDashboard(null)
        setAdminDashboardStatus('loading')
        setAdminDashboardError('')
        setAdminStatus('authorized')
      })
      .catch((error) => {
        if (!active) return
        setAdminIdentity(null)
        if (error.status === 401) {
          saveAuthToken(null)
          if (!localStorage.getItem(CUSTOMER_DATA_OWNER_KEY)) localStorage.setItem(CUSTOMER_DATA_OWNER_KEY, 'unknown')
          setCurrentUser(null)
          navigate('/admin/login')
        } else if (error.status === 403) {
          if (route === '/admin/login') {
            showNotice('This account does not have administrator access.')
            navigate('/account')
          } else setAdminStatus('denied')
        } else {
          setAdminError(error.message)
          setAdminStatus('error')
        }
      })
    return () => { active = false }
  }, [route, authLoading, currentUser, showNotice, navigate])

  useEffect(() => {
    if (!['/admin', '/admin/dashboard'].includes(route) || adminStatus !== 'authorized') return undefined
    let active = true
    getAdminDashboard()
      .then((dashboard) => {
        if (!active) return
        setAdminDashboard(dashboard)
        setAdminDashboardStatus('ready')
      })
      .catch((error) => {
        if (!active) return
        if (error.status === 401) {
          saveAuthToken(null)
          setCurrentUser(null)
          navigate('/login')
        } else if (error.status === 403) {
          setAdminStatus('denied')
        } else {
          setAdminDashboardError(error.message)
          setAdminDashboardStatus('error')
        }
      })
    return () => { active = false }
  }, [route, adminStatus, adminDashboardRetry, navigate])

  async function addToCart(product, quantity = 1) {
    if ((demoCatalogActive && !isDemoProduct(product)) || (!demoCatalogActive && isDemoProduct(product))) {
      showNotice('This product cannot be added outside its matching demo or real catalogue.')
      return false
    }
    const cartLineId = product.variantId || product.id
    if (demoCatalogActive) {
      const stockLimit = Number(product.demoStock)
      if (!Number.isSafeInteger(stockLimit) || stockLimit <= 0) {
        showNotice('This demo item has no simulated stock available.')
        return false
      }
      const currentCart = cartRef.current
      const existing = currentCart.find((item) => item.id === cartLineId)
      const requestedQuantity = Number.isSafeInteger(quantity) && quantity > 0 ? quantity : 1
      const nextQuantity = Math.min(stockLimit, (existing?.quantity || 0) + requestedQuantity)
      if (nextQuantity === existing?.quantity) {
        showNotice(`Demo stock limit reached for ${product.name}.`)
        return false
      }
      const nextCart = existing
        ? currentCart.map((item) => item.id === cartLineId ? { ...item, quantity: nextQuantity } : item)
        : [...currentCart, {
          id: cartLineId,
          productId: product.id,
          variantId: product.variantId || null,
          variantLabel: product.variantAttributes ? Object.values(product.variantAttributes).join(' / ') : '',
          ...(product.variantAttributes ? { variantAttributes: product.variantAttributes } : {}),
          name: product.name,
          price: product.numericPrice,
          image: product.image,
          demoStock: stockLimit,
          quantity: nextQuantity,
        }]
      cartRef.current = nextCart
      setCart(nextCart)
      showNotice(`${product.name} added to your demo bag`)
      return true
    }
    if (apiConfigured && currentUser && !demoCatalogActive) {
      try {
        const updatedCart = await enqueueCartMutation(() => addCartItem({
          productId: product.id,
          ...(product.variantId ? { variantId: product.variantId } : {}),
          quantity,
        }))
        if (demoCatalogActiveRef.current) return false
        applyServerCart(updatedCart)
        showNotice(`${product.name} added to your cart`)
      } catch (error) {
        showNotice(`${error.message}${requestReference(error)}`)
        return false
      }
    } else {
      setCart((current) => {
        const existing = current.find((item) => item.id === cartLineId)
        return existing
          ? current.map((item) => item.id === cartLineId ? { ...item, quantity: item.quantity + quantity } : item)
          : [...current, {
            id: cartLineId,
            productId: product.id,
            variantId: product.variantId || null,
            variantLabel: product.variantAttributes ? Object.values(product.variantAttributes).join(' / ') : '',
            ...(product.variantAttributes ? { variantAttributes: product.variantAttributes } : {}),
            sku: product.sku || null,
            name: product.name,
            price: product.numericPrice,
            image: product.image,
            quantity,
          }]
      })
      showNotice(`${product.name} added to your cart`)
    }
    return true
  }

  function toggleWishlist(productId) {
    if ((demoCatalogActive && !isDemoProductId(productId)) || (!demoCatalogActive && isDemoProductId(productId))) {
      showNotice('This product cannot be saved outside its matching demo or real catalogue.')
      return false
    }
    const product = catalogue.find((item) => item.id === productId)
    const isWished = wishlistRef.current.includes(productId)
    const nextWishlist = isWished
      ? wishlistRef.current.filter((item) => item !== productId)
      : [...wishlistRef.current, productId]
    applyWishlist(nextWishlist)
    const mutationVersion = ++wishlistMutationVersionRef.current
    showNotice(isWished ? `${product?.name || 'Item'} removed from your wishlist` : `${product?.name || 'Item'} saved to your wishlist`)
    if (apiConfigured && currentUser && !demoCatalogActive) {
      const mutation = () => isWished ? removeWishlistItem(productId) : addWishlistItem(productId)
      const queuedMutation = wishlistMutationRef.current.then(mutation, mutation)
      const mutationResult = queuedMutation.then(() => !demoCatalogActiveRef.current).catch(async (error) => {
        if (demoCatalogActiveRef.current) return false
        showNotice(error.message)
        try {
          const savedProducts = await getWishlist()
          if (mutationVersion === wishlistMutationVersionRef.current) {
            applyWishlist(savedProducts.map((item) => item.id))
            setCatalogue((current) => {
              const productsById = new Map([...current, ...savedProducts].map((item) => [item.id, item]))
              return [...productsById.values()]
            })
          }
        } catch (refreshError) {
          showNotice(refreshError.message)
        }
        return false
      })
      wishlistMutationRef.current = mutationResult.then(() => undefined)
      return mutationResult
    }
    return true
  }

  async function updateQuantity(productId, change) {
    const item = cart.find((cartItem) => cartItem.id === productId)
    if ((demoCatalogActive && !isDemoProduct(item)) || (!demoCatalogActive && isDemoProduct(item))) return false
    if (demoCatalogActive && item) {
      const fallbackStock = catalogue.find((product) => product.id === item.productId)?.demoStock
      const result = updateDemoCheckoutQuantity(cartRef.current, productId, change, fallbackStock)
      if (!result.changed) {
        if (result.limitReached) showNotice(`Demo stock limit reached for ${item.name}.`)
        return false
      }
      cartRef.current = result.cart
      setCart(result.cart)
      return true
    }
    const quantity = Math.max(0, (item?.quantity || 0) + change)
    if (apiConfigured && currentUser && !demoCatalogActive && item) {
      try {
        const updatedCart = await enqueueCartMutation(() => updateCartItem(productId, quantity))
        if (demoCatalogActiveRef.current) return false
        applyServerCart(updatedCart)
        return true
      } catch (error) {
        showNotice(error.message)
        return false
      }
    } else {
      setCart((current) => current
        .map((entry) => entry.id === productId ? { ...entry, quantity: Math.max(0, entry.quantity + change) } : entry)
        .filter((entry) => entry.quantity > 0))
      return true
    }
  }

  async function removeFromCart(productId) {
    const item = cart.find((entry) => entry.id === productId)
    if ((demoCatalogActive && !isDemoProduct(item)) || (!demoCatalogActive && isDemoProduct(item))) return false
    if (demoCatalogActive) {
      const nextCart = removeDemoCheckoutItem(cartRef.current, productId)
      cartRef.current = nextCart
      setCart(nextCart)
      showNotice(`${item?.name || 'Item'} removed from your demo bag`)
      return true
    }
    if (apiConfigured && currentUser && !demoCatalogActive) {
      try {
        const updatedCart = await enqueueCartMutation(() => removeCartItem(productId))
        if (demoCatalogActiveRef.current) return false
        applyServerCart(updatedCart)
      } catch (error) {
        showNotice(error.message)
        return
      }
    } else {
      setCart((current) => current.filter((entry) => entry.id !== productId))
    }
    showNotice(`${item?.name || 'Item'} removed from your bag`)
    return true
  }

  async function clearCart() {
    if (demoCatalogActive || cart.some(isDemoProduct)) {
      if (!demoCatalogActive) return false
      setCart([])
    } else if (apiConfigured && currentUser) {
      try {
        const updatedCart = await enqueueCartMutation(() => clearServerCart())
        if (demoCatalogActiveRef.current) return false
        applyServerCart(updatedCart)
      } catch (error) {
        showNotice(error.message)
        return false
      }
    } else {
      setCart([])
    }
    return true
  }

  async function handleAuthenticated({ user, token }) {
    saveAuthToken(token)
    if (apiConfigured) {
      const initialProfile = user?.id && user?.email ? user : await getCurrentUser().catch((error) => {
        if (error.status === 401) {
          saveAuthToken(null)
          if (!localStorage.getItem(CUSTOMER_DATA_OWNER_KEY)) localStorage.setItem(CUSTOMER_DATA_OWNER_KEY, 'unknown')
          setCurrentUser(null)
          showNotice('Your session could not be restored. Please sign in again.')
          navigate('/login')
          return null
        }
        clearForeignCustomerCache(user?.id)
        showNotice(error.message)
        return user
      })
      if (!initialProfile) return
      setCurrentUser(initialProfile)
      setAuthLoading(false)
      void syncSignedInData(cartRef.current, initialProfile.id, true).catch((error) => {
        if (error.status === 401) {
          saveAuthToken(null)
          if (!localStorage.getItem(CUSTOMER_DATA_OWNER_KEY)) localStorage.setItem(CUSTOMER_DATA_OWNER_KEY, 'unknown')
          setCurrentUser(null)
          showNotice('Your session could not be restored. Please sign in again.')
          navigate('/login')
          return
        }
        showNotice(error.message)
      })
    } else {
      setCurrentUser(user)
      setAuthLoading(false)
    }
    const adminReturnTo = sessionStorage.getItem(ADMIN_RETURN_KEY)
    sessionStorage.removeItem(ADMIN_RETURN_KEY)
    if (isAdminPath(adminReturnTo || '')) {
      try {
        const identity = await getAdminIdentity()
        if (identity.role === 'admin') {
          navigate(adminReturnTo)
          return
        }
        showNotice('Administrator access could not be verified for this account.')
      } catch (error) {
        if (error.status === 403) showNotice('This account does not have administrator access.')
        else showNotice(error.message || 'Administrator access could not be verified.')
      }
      navigate('/account')
      return
    }
    const vendorReturnTo = sessionStorage.getItem(VENDOR_APPLICATION_RETURN_KEY)
    sessionStorage.removeItem(VENDOR_APPLICATION_RETURN_KEY)
    if (['/login', '/register'].includes(route) && vendorReturnTo === '/vendor/apply') {
      sessionStorage.removeItem(CHECKOUT_RETURN_KEY)
      navigate(vendorReturnTo)
      return
    }
    const returnTo = sessionStorage.getItem(CHECKOUT_RETURN_KEY)
    sessionStorage.removeItem(CHECKOUT_RETURN_KEY)
    navigate(returnTo === '/checkout' || /^\/account\/orders\/[^/]+$/.test(returnTo || '') ? returnTo : '/account')
  }

  async function handleAdminAuthenticated({ token }) {
    saveAuthToken(token)
    try {
      const identity = await getAdminIdentity()
      if (identity.role !== 'admin') {
        throw new Error('Access denied. Only an existing administrator account can sign in here.')
      }
      setCurrentUser(identity)
      setAdminIdentity(identity)
      setAdminStatus('authorized')
      setAuthLoading(false)
      sessionStorage.removeItem(ADMIN_RETURN_KEY)
      navigate('/admin')
    } catch (error) {
      saveAuthToken(null)
      setCurrentUser(null)
      setAdminIdentity(null)
      setAdminStatus('idle')
      setAuthLoading(false)
      if (error.status === 401 || error.status === 403) {
        throw new Error('Access denied. Only an existing administrator account can sign in here.')
      }
      throw error
    }
  }

  async function handleLogout(redirectTo = '/') {
    const logoutResult = await logoutCustomerSession({
      revokeSession: apiConfigured && currentUser
        ? revokeCustomerSession
        : undefined,
      clearToken: () => saveAuthToken(null),
    })
    if (logoutResult.tokenClearError) {
      console.error('Unable to clear the authentication token from local storage.', logoutResult.tokenClearError)
    }
    setCurrentUser(null)
    let localDataClearError = null
    if (apiConfigured) {
      try {
        localStorage.setItem(CART_STORAGE_KEY, '[]')
        localStorage.setItem(WISHLIST_STORAGE_KEY, '[]')
        if (!localStorage.getItem(CUSTOMER_DATA_OWNER_KEY)?.startsWith('pending:')) {
          localStorage.removeItem(CUSTOMER_DATA_OWNER_KEY)
        }
      } catch (error) {
        localDataClearError = error
      }
    } else {
      writeOfflineCart([])
      writeOfflineWishlist([])
    }
    setCart([])
    applyWishlist([])
    if (localDataClearError) {
      console.error('Unable to clear the customer data cache from local storage.', localDataClearError)
    }
    const signOutNotice = logoutResult.tokenClearError
      ? 'Your account view is closed, but this browser could not clear the saved sign-in token.'
      : logoutResult.serverStatus === 'unknown'
        ? `You’re signed out on this device, but server session revocation could not be confirmed${logoutResult.error?.message ? `: ${logoutResult.error.message}` : '.'}`
        : logoutResult.serverStatus === 'expired'
          ? 'You’re signed out. Your server session was already expired.'
          : logoutResult.serverStatus === 'not-configured'
            ? 'You’re signed out on this device. Server session revocation was unavailable.'
            : 'You’re signed out.'
    showNotice(localDataClearError
      ? `${signOutNotice} The saved cart and wishlist could not be fully cleared.`
      : signOutNotice)
    navigate(redirectTo)
  }

  function handlePasswordChanged(message) {
    saveAuthToken(null)
    setCurrentUser(null)
    showNotice(message)
    navigate('/login')
  }

  function handleAdminCredentialsChanged(message, identity) {
    if (!message) {
      setAdminIdentity(identity)
      return
    }
    saveAuthToken(null)
    setCurrentUser(null)
    setAdminIdentity(null)
    setAdminStatus('idle')
    showNotice(message)
    navigate('/admin/login')
  }

  async function shareProduct(product) {
    const shareData = { title: product.name, text: `Check out ${product.name} at UVS Prime`, url: window.location.href }
    if (navigator.share) {
      try {
        await navigator.share(shareData)
      } catch (error) {
        if (error.name !== 'AbortError') console.error('Unable to share product.', error)
      }
      return
    }
    try {
      await navigator.clipboard.writeText(`${product.name} — ${window.location.href}`)
      showNotice('Store link copied to clipboard')
    } catch (error) {
      console.error('Unable to copy product link.', error)
      window.prompt('Copy this store link', window.location.href)
    }
  }

  if (route === '/admin/setup') {
    return <Suspense fallback={<main className="admin-gate" role="status"><span className="admin-gate-spinner" aria-hidden="true" />Loading setup…</main>}><AdminSetupPage navigate={navigate} /></Suspense>
  }

  if (route === '/admin/setup-development') {
    return <Suspense fallback={<main className="admin-gate" role="status"><span className="admin-gate-spinner" aria-hidden="true" />Loading setup…</main>}><AdminSetupPage navigate={navigate} developmentSetup /></Suspense>
  }

  if (isAdminPath(route)) {
    if (route === '/admin/login') {
      return <Suspense fallback={<main className="admin-gate" role="status"><span className="admin-gate-spinner" aria-hidden="true" />Loading sign in…</main>}><AuthPage route="/login" navigate={navigate} onAuthenticated={handleAdminAuthenticated} adminLogin /></Suspense>
    }
    return (
      <Suspense fallback={<main className="admin-gate" role="status"><span className="admin-gate-spinner" aria-hidden="true" />Loading administration…</main>}>
        <AdminPanel
          path={route}
          onNavigate={(path) => navigate(path)}
          status={adminStatus}
          identity={adminIdentity}
          errorMessage={adminError}
          dashboardStatus={adminDashboardStatus}
          dashboard={adminDashboard}
          dashboardError={adminDashboardError}
          onRetryDashboard={() => {
            setAdminDashboardStatus('loading')
            setAdminDashboardError('')
            setAdminDashboardRetry((retry) => retry + 1)
          }}
          onLogout={() => handleLogout('/admin/login')}
          onCredentialsChanged={handleAdminCredentialsChanged}
          onOpenStore={() => navigate('/')}
        />
      </Suspense>
    )
  }

  return (
    <Suspense fallback={<main className="page-shell"><StorefrontLoadingState>Loading page…</StorefrontLoadingState></main>}>
    <div className="storefront">
      <div className="announcement"><span>UVS Prime</span><span className="announcement-divider">·</span> Shop Smart. Grow Global.</div>
      {demoCatalogActive && <div className="demo-mode-banner" role="status"><strong>DEMO CATALOGUE</strong><span>Fictional sample products · Demo prices and stock only · No real orders or payments</span></div>}
      <header className={`site-header${headerScrolled ? ' is-scrolled' : ''}`}>
        <div className="header-main">
          <a className="brand" href="/" onClick={(event) => handleInternalLinkClick(event, navigate, '/')} aria-label="UVS Prime home">
            <BrandLogo logoUrl={brand.logoUrl} storeName={brand.storeName} variant="header" />
          </a>
          <div className="header-discovery">
            <form className={`search-form${searchFocused ? ' is-focused' : ''}`} role="search" onSubmit={(event) => { event.preventDefault(); setSearchFocused(false); setActiveSearchSuggestion(-1); setSelectedBrand(''); const params = serializeDiscoveryUrl({ ...(route === '/products' ? discovery : {}), search: query, page: 1 }); navigate(`/products${params.size ? `?${params}` : ''}`) }} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) { setSearchFocused(false); setActiveSearchSuggestion(-1) } }}>
              <SearchIcon />
              <span className="search-divider" aria-hidden="true" />
              <input value={query} onFocus={() => { setSearchFocused(true); setActiveSearchSuggestion(-1) }} onChange={(event) => { setQuery(event.target.value); setSearchFocused(true); setActiveSearchSuggestion(-1) }} onKeyDown={handleSearchKeyDown} placeholder="Search products and categories..." aria-label="Search products and categories" role="combobox" aria-autocomplete="list" aria-haspopup="listbox" aria-expanded={searchPopupOpen} aria-controls={searchPopupOpen && searchSuggestionItems.length ? 'search-suggestions' : undefined} aria-activedescendant={activeSearchSuggestionId} />
              {query && <button className="search-clear" type="button" onClick={() => { setQuery(''); setActiveSearchSuggestion(-1); if (route === '/products') { const params = serializeDiscoveryUrl({ ...discovery, search: '', page: 1 }); navigate(`/products${params.size ? `?${params}` : ''}`) } }} aria-label="Clear search">×</button>}
              <button className="search-submit" type="submit" aria-label="Search">
                <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 5 5" /></svg>
              </button>
              {searchPopupOpen && <div className="search-suggestions">
                {searchSuggestionItems.length > 0
                  ? <div className="search-suggestion-list" id="search-suggestions" role="listbox" aria-label="Product and category suggestions">
                    {searchSuggestionItems.map(({ type, item }, index) => <button type="button" role="option" id={`search-suggestion-${index}`} aria-selected={activeSearchSuggestion === index} key={`${type}-${type === 'category' ? item.slug : item.id}`} onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setActiveSearchSuggestion(index)} onClick={() => activateSearchSuggestion(index)}>
                      {type === 'category'
                        ? <><span className="search-suggestion-category" aria-hidden="true">Category</span><span><strong>{item.name}</strong><small>Browse category</small></span><span aria-hidden="true">↗</span></>
                        : <>{item.image ? <img src={optimizedImageUrl(item.image)} alt="" loading="lazy" decoding="async" /> : <span className="product-image-placeholder" aria-hidden="true">NO IMAGE</span>}<span><strong>{item.name}</strong><small>{item.category} · {item.demoOnly ? 'DEMO PRICE · ' : ''}{item.price}</small></span><span aria-hidden="true">↗</span></>}
                    </button>)}
                  </div>
                  : <p role="status">No matching products or categories yet. Try another search.</p>}
              </div>}
            </form>
          </div>
          <nav className="header-actions" aria-label="Main actions">
            <a className="header-action account-action" href="/account" onClick={(event) => handleInternalLinkClick(event, navigate, '/account')} aria-label="Account">
              <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.5" /><path d="M4.5 20c.6-4 3.2-6.5 7.5-6.5s6.9 2.5 7.5 6.5" /></svg>
              <span>Account</span>
            </a>
            <a className="header-action wishlist-action" href="/wishlist" onClick={(event) => handleInternalLinkClick(event, navigate, '/wishlist')} aria-label={`Wishlist, ${wishlist.length} saved items`}>
              <span aria-hidden="true">♡</span><span>Wishlist</span>{wishlist.length > 0 && <span className="header-count">{wishlist.length}</span>}
            </a>
            <button ref={cartTriggerRef} className="header-action cart-trigger" type="button" onClick={() => setCartOpen(true)} aria-label={`Cart, ${cartCount} items`}>
              <span className="cart-icon"><CartIcon />{cartCount > 0 && <span className="cart-count">{cartCount}</span>}</span>
              <span>Cart</span>
            </button>
          </nav>
        </div>
        <nav id="category-navigation" className="category-nav" aria-label="Product categories">
          <div className="category-nav-inner">
            <div className="category-dropdown" ref={categoryDropdownRef}>
              <button
                ref={categoryDropdownTriggerRef}
                className="category-dropdown-trigger"
                type="button"
                aria-expanded={categoryDropdownOpen}
                aria-haspopup="true"
                aria-controls="category-dropdown-menu"
                onClick={() => setCategoryDropdownOpen((open) => !open)}
              >
                <span>Categories</span>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
              </button>
              <div
                id="category-dropdown-menu"
                className={`category-dropdown-menu${categoryDropdownOpen ? ' is-open' : ''}`}
                aria-hidden={!categoryDropdownOpen}
              >
                <nav aria-label="Browse product categories">
                  {categoryNavItems.map((item) => {
                    const isActive = route === '/'
                      ? category === (item.slug ? item.name : 'All products')
                      : discovery.category === item.slug
                    return <button
                      type="button"
                      key={item.slug || 'all-products'}
                      className={isActive ? 'is-active' : ''}
                      aria-current={isActive ? 'page' : undefined}
                      style={{ paddingInlineStart: `${12 + (item.depth || 0) * 12}px` }}
                      onClick={() => selectHeaderCategory(item)}
                    >
                      <span>{item.name}</span><span aria-hidden="true">›</span>
                    </button>
                  })}
                </nav>
              </div>
            </div>
            <button
              ref={categoryDrawerTriggerRef}
              className="category-drawer-trigger"
              type="button"
              aria-expanded={categoryDrawerOpen}
              aria-controls="category-drawer"
              onClick={() => setCategoryDrawerOpen(true)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16" /></svg>
              <span>Categories</span>
            </button>
            <a href={route === '/' ? '#offers' : '/products'} className="nav-offer" onClick={(event) => {
              if (route === '/') return
              event.preventDefault()
              navigate('/products')
            }}>Explore the collection <span aria-hidden="true">↗</span></a>
          </div>
        </nav>
      </header>
      <div
        className={`category-drawer-backdrop${categoryDrawerOpen ? ' is-open' : ''}`}
        aria-hidden={!categoryDrawerOpen}
        onMouseDown={(event) => { if (event.target === event.currentTarget) setCategoryDrawerOpen(false) }}
      >
        <section
          ref={categoryDrawerRef}
          id="category-drawer"
          className="category-drawer"
          role="dialog"
          aria-modal="true"
          aria-labelledby="category-drawer-title"
          tabIndex={-1}
        >
          <div className="category-drawer-heading">
            <div><span className="eyebrow">BROWSE</span><h2 id="category-drawer-title">Shop by category</h2></div>
            <button className="category-drawer-close" type="button" aria-label="Close categories" onClick={() => setCategoryDrawerOpen(false)}>×</button>
          </div>
          <nav className="category-drawer-links" aria-label="Browse product categories">
            {categoryNavItems.map((item) => {
              const isActive = route === '/'
                ? category === (item.slug ? item.name : 'All products')
                : discovery.category === item.slug
              return <button
                type="button"
                key={item.slug || 'all-products'}
                className={isActive ? 'is-active' : ''}
                aria-current={isActive ? 'page' : undefined}
                style={{ paddingInlineStart: `${16 + (item.depth || 0) * 14}px` }}
                onClick={() => selectHeaderCategory(item)}
              >
                <span>{item.name}</span><span aria-hidden="true">›</span>
              </button>
            })}
            {!categoryNavItems.length && <p>No categories are available yet.</p>}
          </nav>
          <a className="category-drawer-shop-all" href="/products" onClick={(event) => {
            event.preventDefault()
            setCategoryDrawerOpen(false)
            navigate('/products')
          }}>Explore all products <span aria-hidden="true">↗</span></a>
        </section>
      </div>

      {currentUser && (
        ['/vendor/dashboard', '/vendor/products', '/vendor/inventory', '/vendor/profile', '/vendor/reports', '/vendor/orders', '/vendor/finance', '/vendor/shipping'].includes(route)
        || /^\/vendor\/orders\/[^/]+$/.test(route)
      ) && <VendorNavigation route={route} navigate={navigate} />}

      {route === '/' ? <main className="storefront-home">
        <section className="hero" aria-roledescription="carousel" aria-label="Featured collections">
          <div className="hero-copy" key={activeHeroSlide}>
            <span className="eyebrow"><span /> {heroSlides[activeHeroSlide].eyebrow}</span>
            <h1><HeroTitle title={heroSlides[activeHeroSlide].title} /></h1>
            <p>{heroSlides[activeHeroSlide].description}</p>
            <a href={heroSlides[activeHeroSlide].ctaHref} className="button button-primary hero-cta" onClick={(event) => {
              if (heroSlides[activeHeroSlide].ctaHref === '/products') {
                event.preventDefault()
                navigate('/products')
              }
            }}>{heroSlides[activeHeroSlide].ctaLabel} <span aria-hidden="true">→</span></a>
          </div>
          <div className="hero-visual" onPointerDown={(event) => { if (event.pointerType === 'touch') heroSwipeStart.current = event.clientX }} onPointerUp={(event) => {
            if (heroSwipeStart.current === null) return
            const distance = event.clientX - heroSwipeStart.current
            heroSwipeStart.current = null
            if (Math.abs(distance) < 48) return
            setActiveHeroSlide((current) => (current + (distance < 0 ? 1 : heroSlides.length - 1)) % heroSlides.length)
          }} onPointerCancel={() => { heroSwipeStart.current = null }}>
            <div className="hero-image-track" style={{ transform: `translate3d(-${activeHeroSlide * 100}%, 0, 0)` }}>
              {heroSlides.map((slide, index) => (
                <img
                  key={slide.id}
                  {...(index === activeHeroSlide ? responsiveImageProps(slide.image, '(max-width: 768px) 100vw, 50vw') : {})}
                  alt={slide.alt}
                  loading={index === activeHeroSlide ? 'eager' : 'lazy'}
                  decoding="async"
                  fetchPriority={index === activeHeroSlide ? 'high' : 'auto'}
                />
              ))}
            </div>
            <div className="hero-float"><span className="float-spark">✳</span><div><strong>{heroSlides[activeHeroSlide].note}</strong><small>{heroSlides[activeHeroSlide].subnote}</small></div><span className="float-arrow">↗</span></div>
            <div className="hero-controls" aria-label="Featured collections">
              <button type="button" onClick={() => setActiveHeroSlide((current) => (current + heroSlides.length - 1) % heroSlides.length)} aria-label="Previous featured collection">←</button>
              {heroSlides.map((slide, index) => <button key={slide.id} type="button" className={activeHeroSlide === index ? 'is-active' : ''} onClick={() => setActiveHeroSlide(index)} aria-label={`Show ${slide.eyebrow}`} aria-pressed={activeHeroSlide === index} />)}
              <button type="button" onClick={() => setActiveHeroSlide((current) => (current + 1) % heroSlides.length)} aria-label="Next featured collection">→</button>
            </div>
            <span className="hero-index">0{activeHeroSlide + 1} <i /> 0{heroSlides.length}</span>
          </div>
        </section>

        {categoryItems.length > 0 && <ShopByCategory
          categories={showcaseCategories}
          getImageFallback={getCategoryImageFallback}
          onSelectCategory={selectHeaderCategory}
          onViewAll={() => navigate('/products')}
        />}

        {brandItems.length > 1 && <section className="brand-showcase" aria-labelledby="brand-showcase-title">
          <div className="section-heading"><div><span className="eyebrow">EXPLORE THE LABELS IN OUR CATALOGUE</span><h2 id="brand-showcase-title">Shop by <em>brand.</em></h2></div>
            {selectedBrand && <button type="button" className="brand-clear" onClick={() => setSelectedBrand('')}>Clear brand filter</button>}
          </div>
          <HorizontalScroller className="brand-carousel" label="Shop by brand" itemCount={brandItems.length}>
            {brandItems.map((item) => <button key={item} type="button" className={`brand-card${selectedBrand === item ? ' is-selected' : ''}`} aria-pressed={selectedBrand === item} onClick={() => {
              setSelectedBrand((current) => current === item ? '' : item)
              setCategory('All products')
              setQuery('')
              document.querySelector('#products')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
            }}>{item}</button>)}
          </HorizontalScroller>
        </section>}

        {homepageProductGroups.length ? homepageProductGroups.map((group, groupIndex) => (
          <section className="collection-section homepage-collection" id={groupIndex === 0 ? 'products' : undefined} key={group.title}>
            <div className="section-heading">
              <div><span className="eyebrow">{group.title === 'Shop All Products' ? 'A FEW GOOD FINDS' : 'SELECTED FROM OUR CATALOGUE'}</span><h2>{group.title}</h2></div>
              <a href={group.title === 'Current Price Drops' ? '/deals' : '/products'} className="category-view-all" onClick={(event) => { event.preventDefault(); navigate(group.title === 'Current Price Drops' ? '/deals' : '/products') }}>View all <span aria-hidden="true">→</span></a>
            </div>
            {groupIndex === 0 && <div className="collection-toolbar">
              <div className="filter-tabs" role="group" aria-label="Filter by category">
                {activeCategories.map((item) => <button key={item} type="button" className={category === item ? 'selected' : ''} onClick={() => { setCategory(item); setSelectedBrand('') }}>{item}</button>)}
              </div>
              <span className="result-count">{visibleProducts.length} products</span>
            </div>}
            <div className="product-grid">
              {group.items.map((product) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  wished={wishlist.includes(product.id)}
                  onWishlist={toggleWishlist}
                  onAdd={(item) => addToCart(item)}
                  onBuy={async (item) => { if (await addToCart(item)) setCartOpen(true) }}
                  onOpen={(item) => navigate(`/product/${productRouteSlug(item)}`)}
                  onShare={shareProduct}
                />
              ))}
            </div>
          </section>
        )) : <section className="collection-section homepage-collection home-catalogue-state" id="products">
          <div className="catalogue-state-card" role={catalogueStatus === 'error' ? 'alert' : 'status'}>
            <span className="eyebrow">{catalogueStatus === 'loading' ? 'A MOMENT, PLEASE' : 'THE UVS PRIME COLLECTION'}</span>
            <h2>{catalogueStatus === 'loading'
              ? 'Finding the good things.'
              : catalogueStatus === 'error' || catalogueStatus === 'unavailable'
                ? 'The current catalogue is unavailable.'
                : 'No products match your current filters.'}</h2>
            <p>{catalogueStatus === 'loading'
              ? 'The latest products are on their way.'
              : catalogueStatus === 'error' || catalogueStatus === 'unavailable'
                ? catalogueError || 'The product catalogue is unavailable because the store service is not connected.'
                : 'Try another search or category to explore the catalogue.'}</p>
            {(catalogueStatus === 'error' || catalogueStatus === 'unavailable') && <a className="button button-outline" href="/products" onClick={(event) => { event.preventDefault(); navigate('/products') }}>Open the catalogue <span aria-hidden="true">→</span></a>}
          </div>
        </section>}

        <section className="editorial-banner" id="offers">
          <div><span className="eyebrow">THE UVS PRIME EDIT</span><h2>Everyday details.<br /><em>Thoughtfully chosen.</em></h2><p>Explore the products available in the UVS Prime catalogue.</p><button type="button" className="button button-light" onClick={() => { setCategory('All products'); setSelectedBrand(''); document.querySelector('#products')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }) }}>Shop the collection <span aria-hidden="true">→</span></button></div>
          <div className="editorial-stamp"><span>THE UVS<br />PRIME EDIT</span><strong>✳</strong></div>
        </section>
      </main> : route === '/products' ? <ProductsPage key={locationSearch} products={renderedDiscoveryResult.items} result={renderedDiscoveryResult} status={renderedDiscoveryStatus} error={discoveryError} categories={flattenedCategories.length
        ? flattenedCategories.filter((item) => renderedDiscoveryResult.filters.categories.some((option) => option.slug === item.slug))
        : renderedDiscoveryResult.filters.categories.map((item) => ({ ...item, depth: 0 }))} discovery={discovery} onDiscoveryChange={(next) => {
        const params = serializeDiscoveryUrl({ ...discovery, ...next })
        navigate(`/products${params.size ? `?${params}` : ''}`)
      }} onRetry={apiConfigured ? () => { setDiscoveryStatus('loading'); setDiscoveryError(''); setDiscoveryRetry((retry) => retry + 1) } : undefined} wishlist={wishlist} onWishlist={toggleWishlist} onAdd={addToCart} onBuy={async (item) => { if (await addToCart(item)) navigate('/checkout') }} onOpen={(item) => navigate(`/product/${productRouteSlug(item)}`)} onShare={shareProduct} navigate={navigate} demoMode={demoCatalogActive} />
        : route.startsWith('/product/') ? <ProductDetailsPage key={route} product={detailProduct} products={catalogue} currentUser={currentUser} wishlist={wishlist} onWishlist={toggleWishlist} onAdd={addToCart} onShare={shareProduct} onOpen={(item) => navigate(`/product/${productRouteSlug(item)}`)} navigate={navigate} loadStatus={detailLoadStatus} loadError={apiConfigured ? productDetailState.error : 'The store service is not connected, so product details cannot be loaded.'} onRetry={apiConfigured ? () => setProductDetailRetry((retry) => retry + 1) : undefined} />
          : route === '/deals' ? <DealsPage products={catalogue} status={catalogueStatus} error={catalogueError} onRetry={apiConfigured ? () => { setCatalogueStatus('loading'); setCatalogueError(''); setCatalogueRetry((retry) => retry + 1) } : undefined} wishlist={wishlist} onWishlist={toggleWishlist} onAdd={addToCart} onBuy={async (item) => { if (await addToCart(item)) navigate('/checkout') }} onOpen={(item) => navigate(`/product/${productRouteSlug(item)}`)} onShare={shareProduct} navigate={navigate} demoMode={demoCatalogActive} />
          : route === '/cart' ? <CartPage cart={cart} wishlist={wishlist} currentUser={currentUser} apiConfigured={apiConfigured} demoMode={demoCatalogActive} onUpdateQuantity={updateQuantity} onRemove={removeFromCart} onClearCart={clearCart} onWishlist={(id) => { if (!wishlist.includes(id)) toggleWishlist(id) }} navigate={navigate} />
            : route === '/wishlist' ? <WishlistPage products={catalogue} wishlist={wishlist} onWishlist={toggleWishlist} onAdd={addToCart} onBuy={(item) => buyWishlistItem(item, addToCart, navigate)} onOpen={(item) => navigate(`/product/${productRouteSlug(item)}`)} onShare={shareProduct} navigate={navigate} status={catalogueStatus} error={catalogueError} onRetry={apiConfigured ? () => { setCatalogueStatus('loading'); setCatalogueError(''); setCatalogueRetry((retry) => retry + 1) } : undefined} />
              : ['/login', '/register'].includes(route) ? <Suspense fallback={<main className="page-shell"><StorefrontLoadingState>Loading your account…</StorefrontLoadingState></main>}><LoginPage route={route} navigate={navigate} onAuthenticated={handleAuthenticated} /></Suspense>
                : ['/forgot-password', '/admin/forgot-password'].includes(route) ? <AuthPage route={route} navigate={navigate} onAuthenticated={handleAuthenticated} adminRecovery={route === '/admin/forgot-password'} />
                : route === '/reset-password' ? <ResetPasswordPage navigate={navigate} />
                  : route === '/admin/reset-password' ? <ResetPasswordPage navigate={navigate} adminRecovery />
                : route === '/vendor/apply' ? authLoading ? <main className="page-shell"><p role="status">Restoring your account…</p></main> : currentUser ? <Suspense fallback={<main className="page-shell"><StorefrontLoadingState>Loading vendor application…</StorefrontLoadingState></main>}><VendorApplicationForm /></Suspense> : <main className="page-shell"><h1>Sign in to apply as a vendor.</h1><p>Your application details are available after you sign in.</p><button className="button button-primary" type="button" onClick={() => { sessionStorage.setItem(VENDOR_APPLICATION_RETURN_KEY, '/vendor/apply'); navigate('/login') }}>Sign in</button></main>
                : route === '/vendor/finance' ? authLoading ? <main className="page-shell"><p role="status">Restoring your account…</p></main> : currentUser ? <Suspense fallback={<main className="page-shell"><StorefrontLoadingState>Loading vendor finance…</StorefrontLoadingState></main>}><VendorFinance /></Suspense> : <main className="page-shell"><h1>Sign in to view vendor earnings.</h1><p>Your vendor finance information is available after you sign in and have an active vendor membership.</p><button className="button button-primary" type="button" onClick={() => navigate('/login')}>Sign in</button></main>
                : (['/vendor/dashboard', '/vendor/products', '/vendor/inventory', '/vendor/profile', '/vendor/reports', '/vendor/orders', '/vendor/shipping'].includes(route) || /^\/vendor\/orders\/[^/]+$/.test(route)) ? authLoading ? <main className="page-shell"><p role="status">Restoring your account…</p></main> : currentUser ? route === '/vendor/dashboard' ? <Suspense fallback={<main className="page-shell"><StorefrontLoadingState>Loading vendor portal…</StorefrontLoadingState></main>}><VendorDashboard currentUser={currentUser} navigate={navigate} /></Suspense> : route === '/vendor/products' ? <Suspense fallback={<main className="page-shell"><StorefrontLoadingState>Loading vendor products…</StorefrontLoadingState></main>}><VendorProductList navigate={navigate} /></Suspense> : route === '/vendor/inventory' ? <Suspense fallback={<main className="page-shell"><StorefrontLoadingState>Loading vendor inventory…</StorefrontLoadingState></main>}><VendorInventory locationSearch={locationSearch} /></Suspense> : route === '/vendor/profile' ? <Suspense fallback={<main className="page-shell"><StorefrontLoadingState>Loading store profile…</StorefrontLoadingState></main>}><VendorProfile /></Suspense> : route === '/vendor/reports' ? <Suspense fallback={<main className="page-shell"><StorefrontLoadingState>Loading vendor reports…</StorefrontLoadingState></main>}><VendorReports /></Suspense> : route === '/vendor/orders' ? <Suspense fallback={<main className="page-shell"><StorefrontLoadingState>Loading vendor orders…</StorefrontLoadingState></main>}><VendorOrderList navigate={navigate} locationSearch={locationSearch} /></Suspense> : route === '/vendor/shipping' ? <Suspense fallback={<main className="page-shell"><StorefrontLoadingState>Loading vendor shipping…</StorefrontLoadingState></main>}><VendorShipping /></Suspense> : <Suspense fallback={<main className="page-shell"><StorefrontLoadingState>Loading vendor order…</StorefrontLoadingState></main>}><VendorOrderDetail orderId={route.slice('/vendor/orders/'.length)} navigate={navigate} /></Suspense> : <main className="page-shell"><h1>Sign in to access the vendor portal.</h1><p>Vendor tools are available after you sign in and have an active vendor membership.</p><button className="button button-primary" type="button" onClick={() => navigate('/login')}>Sign in</button></main>
                  : route === '/account' ? authLoading ? <main className="page-shell"><p role="status">Restoring your account…</p></main> : currentUser ? <AccountPage locationSearch={locationSearch} wishlist={wishlist} products={catalogue} currentUser={currentUser} apiConfigured={apiConfigured} onLogout={handleLogout} onPasswordChanged={handlePasswordChanged} onProfileUpdated={setCurrentUser} navigate={navigate} /> : <main className="page-shell"><h1>Sign in to view your account.</h1><p>Your account details and orders are available after you sign in.</p><button className="button button-primary" type="button" onClick={() => navigate('/login')}>Sign in</button></main>
                    : /^\/account\/orders\/[^/]+$/.test(route) ? <OrderDetailsPage key={route} orderKey={route.slice('/account/orders/'.length)} currentUser={currentUser} authLoading={authLoading} apiConfigured={apiConfigured} navigate={navigate} />
                  : route === '/checkout' ? <CheckoutPage cart={cart} currentUser={currentUser} apiConfigured={apiConfigured} demoMode={demoCatalogActive} onUpdateQuantity={updateQuantity} onRemove={removeFromCart} onClearCart={() => setCart([])} onOrderCreated={(order) => { if (demoCatalogActive || cart.some(isDemoProduct) || (Array.isArray(order.items) && order.items.some(isDemoProduct))) { showNotice('Demo products cannot create or confirm real orders.'); return } sessionStorage.removeItem('uvsprime_checkout_request_id'); localStorage.setItem('uvsprime_order', JSON.stringify({ id: order.id, userId: currentUser?.id, number: order.orderNumber, subtotal: Number(order.subtotal ?? order.total), discount: Number(order.discount || 0), shipping: Number(order.shipping || 0), total: Number(order.total), paymentMethod: order.paymentMethod, paymentStatus: order.paymentStatus, status: order.status, shipmentStatus: order.shipmentStatus, courierName: order.courierName, awbCode: order.awbCode, trackingUrl: order.trackingUrl, address: [order.shippingAddress?.fullName, order.shippingAddress?.line1, order.shippingAddress?.locality, order.shippingAddress?.city, order.shippingAddress?.state, order.shippingAddress?.pincode].filter(Boolean).join(', '), items: order.items.map((item) => ({ id: item.productId, name: item.productName, price: Number(item.unitPrice), quantity: item.quantity, image: item.image, freeDelivery: item.freeDelivery })) })); setCart([]); navigate('/order-success') }} navigate={navigate} />
                    : route === '/order-success' ? demoCatalogActive || cart.some(isDemoProduct) ? <main className="page-shell order-success-page"><span className="eyebrow">DEMO CATALOGUE</span><h1>No real order was placed.</h1><p className="success-intro">Demo products cannot enter order confirmation or payment flows.</p><button className="button button-primary" type="button" onClick={() => navigate('/cart')}>Return to demo bag</button></main> : <OrderSuccessPage apiConfigured={apiConfigured} authLoading={authLoading} currentUser={currentUser} navigate={navigate} />
                      : ['/about', '/contact', '/shipping', '/returns', '/privacy', '/terms', '/faqs', '/info/shipping', '/info/returns', '/info/privacy', '/info/terms', '/info/faq'].includes(route) ? <InfoPage route={route} navigate={navigate} siteContent={siteContent} brand={brand} />
                        : <NotFoundPage navigate={navigate} />}

      <footer className="site-footer">
        <div className="site-footer-grid">
          <section className="site-footer-about"><a className="footer-about-brand" href="/" onClick={(event) => handleInternalLinkClick(event, navigate, '/')} aria-label="UVS Prime home"><BrandLogo logoUrl={brand.logoUrl} storeName={brand.storeName} variant="footer" /></a><h2>{siteContent.footer.aboutTitle}</h2><p>{siteContent.footer.aboutText}</p><strong>{siteContent.footer.tagline}</strong></section>
          <nav aria-label={siteContent.footer.quickLinksTitle}><h2>{siteContent.footer.quickLinksTitle}</h2>
            {siteContent.footer.quickLinks.map((link) => <a key={link.id} href={link.href} onClick={(event) => handleInternalLinkClick(event, navigate, link.href)}>{link.label}</a>)}
          </nav>
          <nav aria-label={siteContent.footer.supportLinksTitle}><h2>{siteContent.footer.supportLinksTitle}</h2>
            {siteContent.footer.supportLinks.map((link) => <a key={link.id} href={link.href} onClick={(event) => handleInternalLinkClick(event, navigate, link.href)}>{link.label}</a>)}
          </nav>
          <section className="site-footer-contact"><h2>{siteContent.footer.contactTitle}</h2>
            {(siteContent.footer.addressLine1 || siteContent.footer.addressLine2) && <p>{siteContent.footer.addressLine1}{siteContent.footer.addressLine1 && siteContent.footer.addressLine2 && <br />}{siteContent.footer.addressLine2}</p>}
            {siteContent.footer.email && <p>Email: {/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(siteContent.footer.email.trim())
              ? <a href={`mailto:${siteContent.footer.email.trim()}`}>{siteContent.footer.email}</a>
              : siteContent.footer.email}</p>}
            {siteContent.footer.whatsapp && <p>WhatsApp: {getWhatsAppHref(siteContent.footer.whatsapp)
              ? <a href={getWhatsAppHref(siteContent.footer.whatsapp)} target="_blank" rel="noreferrer">{siteContent.footer.whatsapp}</a>
              : siteContent.footer.whatsapp}</p>}
          </section>
        </div>
        {siteContentError && <p className="site-footer-error" role="status">Store content could not be refreshed: {siteContentError}</p>}
        <div className="site-footer-bottom"><span className="footer-note">© 2026 UVS Prime. Operated by UVS Enterprise.</span></div>
      </footer>

      <ScrollToTop visible={showScrollToTop} />
      <ChatAssistantWidget />

      {notice && <div className="toast" role="status">{notice}</div>}

      {cartOpen && (
        <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setCartOpen(false) }}>
          <section ref={cartPanelRef} className="cart-panel" role="dialog" aria-modal="true" aria-labelledby="cart-title" tabIndex={-1}>
            <div className="panel-heading"><div><span className="eyebrow">YOUR GOOD FINDS</span><h2 id="cart-title">Your bag <span>({cartCount})</span></h2></div><button type="button" className="close-button" onClick={() => setCartOpen(false)} aria-label="Close bag">×</button></div>
            {cart.length ? (
              <>
                <div className="cart-items">
                  {cart.map((item) => (
                    <div className="cart-item" key={item.id}>
                      {item.image ? <img src={optimizedImageUrl(item.image)} alt="" loading="lazy" decoding="async" /> : <span className="product-image-placeholder" aria-hidden="true">NO IMAGE</span>}
                      <div className="cart-item-copy"><strong>{item.name}</strong>{item.variantLabel && <small>{item.variantLabel}</small>}<span>{isDemoProduct(item) ? 'DEMO PRICE · ' : ''}{formatPrice(item.price)}</span><div className="cart-item-controls"><div className="quantity-control"><button type="button" disabled={isDemoProduct(item) && item.quantity <= 1} onClick={() => updateQuantity(item.id, -1)} aria-label={`Decrease ${item.name} quantity`}>−</button><span>{item.quantity}</span><button type="button" disabled={isDemoProduct(item) && Number.isSafeInteger(item.demoStock) && item.quantity >= item.demoStock} onClick={() => updateQuantity(item.id, 1)} aria-label={`Increase ${item.name} quantity`}>+</button></div><button className="cart-item-remove-button" type="button" onClick={() => removeFromCart(item.id)} aria-label={`Remove ${item.name} from bag`}><TrashIcon /></button></div></div>
                      <strong className="item-total">{formatPrice(item.price * item.quantity)}</strong>
                    </div>
                  ))}
                </div>
                <div className="cart-subtotal"><span>{cart.some(isDemoProduct) ? 'DEMO SUBTOTAL' : 'Subtotal'}</span><strong>{cart.some(isDemoProduct) ? 'DEMO · ' : ''}{formatPrice(cart.reduce((total, item) => total + item.price * item.quantity, 0))}</strong></div>
                <button className="cart-clear-button" type="button" onClick={clearCart}>Clear bag</button>
                <p className="checkout-note">{cart.some(isDemoProduct) ? 'DEMO ONLY · No delivery, order, or payment is processed.' : 'Shipping and checkout options are confirmed in the next step.'}</p>
                <button type="button" className="button button-primary checkout-button" onClick={() => { setCartOpen(false); navigate('/checkout') }}>Checkout</button>
              </>
            ) : <div className="empty-cart"><span>♡</span><strong>Your bag is taking a little break.</strong><p>Find something lovely to bring home.</p><button type="button" className="button button-primary" onClick={() => setCartOpen(false)}>Explore the collection</button></div>}
          </section>
        </div>
      )}

    </div>
    </Suspense>
  )
}

export default App
