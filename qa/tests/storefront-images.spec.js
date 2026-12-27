import { test, expect } from '../support/isolated-test.js'

for (const [width, expectedWidth] of [[390, 640], [1440, 1200]]) {
  test(`storefront loads the resized logo and appropriate hero at ${width}px`, async ({ qa }) => {
    await qa.page.setViewportSize({ width, height: 850 })
    const id = 'photo-1498049794561-7780e7231661'
    qa.overrideApi('GET', '/storefront/hero', {
      status: 200,
      data: [{
        id: 'responsive-hero', title: 'Responsive image test', ctaHref: '/products',
        image: `https://images.unsplash.com/${id}`, alt: 'Responsive hero',
      }],
    })
    await qa.goto('/')
    const hero = qa.page.getByAltText('Responsive hero')
    await expect(hero).toBeVisible()
    await expect.poll(() => hero.evaluate((img) => img.naturalWidth && img.currentSrc))
      .toContain(`/media/optimized/${id}-${expectedWidth}.webp`)
    const logo = qa.page.locator('.site-header .brand-image').first()
    await expect(logo).toHaveAttribute('src', '/Brand/uvs-prime-logo-216.webp')
    await expect.poll(() => logo.evaluate((img) => img.naturalHeight)).toBe(216)
    await expect(qa.page.locator('link[rel="icon"]')).toHaveAttribute('href', '/icons/uvs-tab-48.png')
  })
}
