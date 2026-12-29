import optimizedImages from './optimized-images.json'

const available = new Set(optimizedImages)

export function responsiveImageProps(source, sizes) {
  const src = optimizedImageUrl(source, 1200)
  if (src === source) return { src }
  return { src, srcSet: `${optimizedImageUrl(source, 640)} 640w, ${src} 1200w`, sizes }
}

export function optimizedImageUrl(source, width = 640) {
  if (typeof source !== 'string') return source
  try {
    const url = new URL(source)
    if (url.protocol !== 'https:' || url.hostname !== 'images.unsplash.com' || url.username || url.password) return source
    const id = url.pathname.slice(1)
    if (!available.has(id)) return source
    return '/media/optimized/' + id + '-' + (width > 640 ? 1200 : 640) + '.webp'
  } catch {
    return source
  }
}
