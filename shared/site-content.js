const aboutText = 'UVS Prime is an online shopping storefront. Browse the current catalogue for product details, pricing, and availability.'

export const DEFAULT_SITE_CONTENT = {
  footer: {
    aboutTitle: 'About Us',
    aboutText,
    tagline: 'Shop Smart. Grow Global.',
    quickLinksTitle: 'Quick Links',
    supportLinksTitle: 'Customer Support',
    contactTitle: 'Contact Us',
    quickLinks: [
      { id: 'home', label: 'Home', href: '/' },
      { id: 'shop', label: 'Shop', href: '/products' },
      { id: 'new-arrivals', label: 'New Arrivals', href: '/products?sort=newest' },
      { id: 'about', label: 'About Us', href: '/about' },
      { id: 'contact', label: 'Contact', href: '/contact' },
    ],
    supportLinks: [
      { id: 'shipping', label: 'Shipping Policy', href: '/shipping' },
      { id: 'returns', label: 'Return & Refund Policy', href: '/returns' },
      { id: 'privacy', label: 'Privacy Policy', href: '/privacy' },
      { id: 'terms', label: 'Terms & Conditions', href: '/terms' },
      { id: 'faq', label: 'FAQ', href: '/faqs' },
    ],
    addressLine1: 'Ramanathapuram District,',
    addressLine2: 'Tamil Nadu, India',
    email: 'support@uvsprime.in',
    whatsapp: '+91 6379194933',
  },
  policies: {
    shipping: {
      title: 'Shipping Policy',
      content: 'Delivery availability, charges, and any applicable delivery estimate are shown during checkout after you enter a delivery address. Review the final order total before placing an order.',
    },
    returns: {
      title: 'Return & Refund Policy',
      content: 'Return and replacement eligibility is shown on product or order pages where it has been configured. Review those details before ordering, or contact support for help with an existing order.',
    },
    privacy: {
      title: 'Privacy Policy',
      content: 'Please review the current UVS Prime privacy policy before sharing personal information. This default preview content does not describe data handling or payment security.',
    },
    terms: {
      title: 'Terms & Conditions',
      content: 'Review the applicable product, delivery, payment, return, and account information before placing an order. Prices are displayed in INR.',
    },
    faqs: {
      title: 'Frequently Asked Questions (FAQ)',
      items: [
        {
          id: 'faq-track-order',
          question: 'How do I track my order?',
          answer: 'Sign in and open the Orders section. Shipment updates are shown when available.',
        },
        {
          id: 'faq-contact-support',
          question: 'How can I contact customer support?',
          answer: 'Email support@uvsprime.in or message us on WhatsApp at +91 6379194933.',
        },
      ],
    },
    about: {
      title: 'About Us',
      content: `${aboutText}\n\nShop Smart. Grow Global.`,
    },
    contact: {
      title: 'Contact Us',
      content: 'For questions about orders, products, or support, contact us at the details below.\n\nAddress:\nRamanathapuram District,\nTamil Nadu, India\n\nEmail: support@uvsprime.in\nWhatsApp: +91 6379194933',
    },
  },
}

export function isLocalSitePath(value) {
  if (typeof value !== 'string' || value !== value.trim() || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return false
  if ([...value].some((character) => {
    const code = character.charCodeAt(0)
    return code < 32 || code === 127
  }) || /%(?:2f|5c)/i.test(value)) return false
  const [path] = value.split(/[?#]/, 1)
  let decodedPath
  try {
    decodedPath = decodeURIComponent(path)
  } catch {
    return false
  }
  if (decodedPath.startsWith('//') || decodedPath.split('/').some((segment) => segment === '.' || segment === '..')) return false
  try {
    return new URL(value, 'https://uvsprime.local').origin === 'https://uvsprime.local'
  } catch {
    return false
  }
}

export function parseLegacyFaqContent(content) {
  if (typeof content !== 'string' || !content.trim()) return []
  return content.split(/\n{2,}(?=Q: )/).filter((entry) => entry.trim()).map((entry, index) => {
    const match = entry.match(/^\s*Q: (.*)\nA: ([\s\S]*)$/)
    if (match) {
      return { id: `faq-${index + 1}`, question: match[1], answer: match[2] }
    }
    return { id: `faq-${index + 1}`, question: entry, answer: '' }
  })
}

export const SITE_CONTENT_POLICY_ROUTES = {
  '/shipping': 'shipping',
  '/info/shipping': 'shipping',
  '/returns': 'returns',
  '/info/returns': 'returns',
  '/privacy': 'privacy',
  '/info/privacy': 'privacy',
  '/terms': 'terms',
  '/info/terms': 'terms',
  '/faqs': 'faqs',
  '/info/faq': 'faqs',
  '/about': 'about',
  '/contact': 'contact',
}
