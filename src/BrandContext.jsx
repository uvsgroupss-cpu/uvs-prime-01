import { useCallback, useEffect, useState } from 'react'
import { apiConfigured, apiRequest } from './api/client'
import { updateAdminBrandSettings, uploadAdminBrandLogo } from './api/admin.api'
import { BrandContext, DEFAULT_BRAND } from './brand-context-value'

export function BrandProvider({ children }) {
  const [brand, setBrand] = useState(DEFAULT_BRAND)

  const loadBrand = useCallback(async () => {
    if (!apiConfigured) return null
    try {
      return await apiRequest('/storefront/brand')
    } catch (err) {
      console.warn('Could not load brand settings from server; using defaults.', err?.message)
    }
    return null
  }, [])

  useEffect(() => {
    let active = true
    loadBrand().then((response) => {
      if (active && response) setBrand((prev) => ({ ...prev, ...response }))
    })
    return () => { active = false }
  }, [loadBrand])

  useEffect(() => {
    if (!brand.logoUrl) return undefined
    const icons = [...document.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"]')]
    const previous = icons.map((icon) => ({
      href: icon.getAttribute('href'),
      type: icon.getAttribute('type'),
    }))
    icons.forEach((icon) => {
      icon.href = brand.logoUrl
      icon.removeAttribute('type')
    })
    return () => {
      icons.forEach((icon, index) => {
        const prior = previous[index]
        if (prior.href === null) icon.removeAttribute('href')
        else icon.setAttribute('href', prior.href)
        if (prior.type === null) icon.removeAttribute('type')
        else icon.setAttribute('type', prior.type)
      })
    }
  }, [brand.logoUrl])

  const reloadBrand = useCallback(async () => {
    const response = await loadBrand()
    if (response) setBrand((prev) => ({ ...prev, ...response }))
    return response || DEFAULT_BRAND
  }, [loadBrand])

  const updateBrand = useCallback(async (updates) => {
    const updated = await updateAdminBrandSettings(updates)
    setBrand((prev) => ({ ...prev, ...updated }))
    return updated
  }, [])

  const uploadBrandLogo = useCallback(async (file, onProgress) => {
    const result = await uploadAdminBrandLogo(file, onProgress)
    if (result?.brand) {
      setBrand((prev) => ({ ...prev, ...result.brand }))
    } else if (result?.upload?.url) {
      setBrand((prev) => ({ ...prev, logoUrl: result.upload.url }))
    }
    return result
  }, [])

  return (
    <BrandContext.Provider value={{ brand, reloadBrand, updateBrand, uploadBrandLogo }}>
      {children}
    </BrandContext.Provider>
  )
}
