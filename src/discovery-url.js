const SORTS = new Set(['newest', 'price-asc', 'price-desc', 'rating', 'popular'])

function validPrice(value) {
  if (!/^\d{1,9}(?:\.\d{1,2})?$/.test(value)) return undefined
  const number = Number(value)
  return Number.isFinite(number) && number <= 1_000_000_000 ? number : undefined
}

export function parseDiscoveryUrl(search) {
  const params = new URLSearchParams(search)
  const term = (params.get('search') || params.get('q') || '').trim().slice(0, 120)
  const category = params.get('category') || ''
  const minPrice = validPrice(params.get('minPrice') || '')
  const maxPrice = validPrice(params.get('maxPrice') || '')
  const sortValue = params.get('sort') || ''
  const pageValue = params.get('page') || ''
  const page = /^[1-9]\d{0,5}$/.test(pageValue) ? Number(pageValue) : 1
  const availability = ['in-stock', 'out-of-stock'].includes(params.get('availability'))
    ? params.get('availability')
    : ''
  const ratingValue = params.get('rating') || ''
  const rating = /^(?:0|[1-4](?:\.\d)?|5(?:\.0)?)$/.test(ratingValue) ? Number(ratingValue) : 0
  return {
    search: term,
    category: /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(category) ? category : '',
    minPrice: minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice ? undefined : minPrice,
    maxPrice: minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice ? undefined : maxPrice,
    sort: SORTS.has(sortValue) ? sortValue : 'newest',
    availability,
    rating,
    page,
  }
}

export function serializeDiscoveryUrl(state) {
  const params = new URLSearchParams()
  const search = String(state.search || '').trim().slice(0, 120)
  if (search) params.set('search', search)
  if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(state.category || '')) params.set('category', state.category)
  const minPrice = validPrice(String(state.minPrice ?? ''))
  const maxPrice = validPrice(String(state.maxPrice ?? ''))
  if (minPrice !== undefined) params.set('minPrice', String(minPrice))
  if (maxPrice !== undefined) params.set('maxPrice', String(maxPrice))
  if (SORTS.has(state.sort) && state.sort !== 'newest') params.set('sort', state.sort)
  if (['in-stock', 'out-of-stock'].includes(state.availability)) params.set('availability', state.availability)
  if (Number.isFinite(state.rating) && state.rating > 0 && state.rating <= 5) params.set('rating', String(state.rating))
  if (Number.isSafeInteger(state.page) && state.page > 1 && state.page <= 999999) params.set('page', String(state.page))
  return params
}
