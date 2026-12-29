import { createContext, useContext } from 'react'

export const DEFAULT_BRAND = {
  storeName: 'UVS Prime',
  tagline: 'Thoughtful finds for everyday living',
  logoUrl: null,
  faviconUrl: '/icons/uvs-tab-48.png',
  supportEmail: 'support@uvsprime.com',
  supportPhone: null,
  supportAddress: 'UVS Prime Marketplace, Chennai, Tamil Nadu, India',
  supportHours: 'Monday – Saturday: 9:00 AM – 7:00 PM IST',
  brandColors: {
    primaryNavy: '#0B1F3A',
    actionBlue: '#2563EB',
    background: '#F8FAFC',
    goldAccent: '#C9A227',
    white: '#FFFFFF',
  },
}

export const BrandContext = createContext({
  brand: DEFAULT_BRAND,
  reloadBrand: async () => {},
  updateBrand: async () => {},
  uploadBrandLogo: async () => {},
})

export function useBrand() {
  return useContext(BrandContext)
}
