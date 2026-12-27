import { useState } from 'react'
import { useBrand } from './brand-context-value'
import './BrandLogo.css'

const FALLBACK_LOGO_URL = '/Brand/uvs-prime-logo-216.webp'

export default function BrandLogo({
  logoUrl,
  storeName,
  variant = 'header',
  className = '',
  decorative = false,
}) {
  const { brand } = useBrand()
  const [imageError, setImageError] = useState({ source: '', fallbackFailed: false })
  const imageUrl = logoUrl || brand.logoUrl || FALLBACK_LOGO_URL
  const imageFailed = imageError.source === imageUrl
  const displayImageUrl = imageFailed
    ? imageError.fallbackFailed ? null : FALLBACK_LOGO_URL
    : imageUrl

  return (
    <span className={`uvs-brand-logo is-${variant} ${className}`.trim()}>
      {displayImageUrl && (
        <span className="brand-image-wrapper">
          <img
            src={displayImageUrl}
            alt={decorative ? '' : storeName || brand.storeName || 'UVS Prime'}
            aria-hidden={decorative || undefined}
            className="brand-image"
            onError={() => setImageError({
              source: imageUrl,
              fallbackFailed: displayImageUrl === FALLBACK_LOGO_URL,
            })}
            loading="eager"
          />
        </span>
      )}
    </span>
  )
}
