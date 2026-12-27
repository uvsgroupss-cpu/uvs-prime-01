# Transactional Email Client Compatibility Audit

**Audit date:** 2026-11-11

## Scope and summary

Reviewed the six customer-facing templates in the local preview: order confirmation, payment success, payment failure, order cancellation, refund, and password reset. The five order templates and password reset share the renderer in [`server/email.js`](../server/email.js); order email data is selected in [`server/order-emails.js`](../server/order-emails.js). The standalone preview is [`email-previews/index.html`](../email-previews/index.html).

The templates use nested presentation tables, inline critical styles, a fluid outer layout, and HTTPS image URLs in production rendering. Chromium checks of the local preview passed at all eight configured viewport widths. These checks do **not** establish Gmail or Outlook compatibility: no actual Gmail, Outlook desktop, Outlook web, or mobile mail client was used.

One markup inconsistency was corrected during this audit: the logo's HTML width/height attributes did not match the original PNG aspect ratio. The height attribute now matches the logo's intrinsic proportions more closely. No other client-specific behavior could be confirmed without actual client rendering.

## Findings by template

| Template | Layout and content findings | Client-specific notes |
|---|---|---|
| Order confirmation | Shared branded table layout; order ID/date, item names, quantities, prices, totals, shipping, discounts, available taxable value/GST, and address are rendered as text. Product image alt text includes the item name. | Long order IDs and product names have inline wrapping rules and were included in the synthetic preview. Test wrapping in classic Outlook, where some word-breaking CSS may be ignored. |
| Payment success | Same order layout; paid-state validation, payment amount, and available payment reference are rendered in table rows. | Long payment references are included in the preview. Narrow value columns and line wrapping need Outlook-client confirmation. |
| Payment failure | Same order layout; failure/cancellation state is explicit and the action points to the account page rather than asserting payment success. | Button appearance and padded click target need classic Outlook confirmation. |
| Order cancellation | Same order layout with order items and current cancellation state. | Product images are remote WebP URLs in normal email rendering; see image risks below. |
| Refund | Same order layout; copy reflects the persisted refunded status and avoids inventing refund amount or timing. | Same remote-image and table-width considerations as other order emails. |
| Password reset | Shared logo, table layout, reset instructions, one-time code, expiry/security copy, reset action, and support link. The reset code is body text and is not placed in the action URL. | A long synthetic reset code was included in the preview. Production reset URL configuration must remain HTTPS; localhost HTTP is allowed by the renderer for development. |

All six templates use the same branded wrapper. The five order-related messages reuse order summary data, so the layout, image, totals, and wrapping risks apply consistently across them.

## Markup and rendering review

### Layout, responsive behavior, and typography

- Email content is built from nested `<table role="presentation">` elements; no `<div>` or JavaScript is included in the email HTML.
- The outer table is fluid (`width="100%"`); the card is fluid with a 600px maximum. Critical body, cell, text, image, and link styles are inline.
- A small `<style>` block contains a mobile media query for card padding, outer padding, and heading size. The base layout remains fluid if that media query is ignored.
- The table `bgcolor` attributes provide background fallbacks for the page, card, and product-image cells. The CTA background is currently specified in CSS on the link rather than by a `bgcolor` attribute on its containing cell.
- Fonts have system fallbacks: Arial, Helvetica, sans-serif for body copy and Georgia, serif for headings. There are no downloaded fonts.
- Layout uses `table-layout:fixed`, `border-collapse`, `max-width`, `box-sizing`, `overflow-wrap:anywhere`, and `word-break:break-word`. Browser support varies, especially in classic Outlook's Word-based renderer; the table widths and inline spacing provide the primary structure, but the CSS wrapping and max-width behavior still require Outlook verification.
- Totals use label/value table cells with right-aligned values. Item line totals are placed in their own right-aligned row. Browser preview measurements showed no clipping; no Outlook rendering was available to validate alignment there.

### Logo and product images

- The original logo is referenced from the configured public site as an HTTPS URL. Its source PNG is 1264×848 pixels. The markup now uses `width="160" height="107"` plus `height:auto`, avoiding the former 160×100 attribute ratio mismatch.
- The logo has non-empty alt text. Product image tags include a descriptive alt string, a 64px width, and proportional-height styling. A missing/invalid product URL leaves the neutral `#F1F5F9` image cell and preserves the item's textual details.
- When images are blocked, alt text is available for remote images and the order/account information remains ordinary text. The original logo is not replaced with a text logo, consistent with the branding requirement.
- Production product URLs are restricted to HTTPS and reject credentials, query strings, and fragments. The actual product snapshots commonly use `.webp`; support for WebP in classic Outlook versions is a compatibility risk that was not tested. A client-supported image format or verified fallback may be needed if staging tests show missing photos.
- The standalone preview embeds local PNG/WebP data URIs. This validates local asset inclusion and browser rendering only; it is not representative of remote-image loading, image proxying, or blocked-image behavior in Gmail/Outlook.

### Buttons, links, and security properties

- Actions are anchors inside presentation tables. The anchor uses an inline-block display, padding, a navy background, and white bold text; it was visible and within the viewport in the browser preview.
- Classic Outlook may not consistently honor anchor `inline-block`, padding, or background styling. A bulletproof CTA should be considered if actual Outlook tests show a missing background or a text-only click target; a containing-cell `bgcolor` and, if required, an Outlook-specific fallback are not currently present.
- Account links are derived from the configured public site URL and accepted only for HTTPS. Shipment tracking URLs also require HTTPS. The support action is a `mailto:` link.
- Password reset accepts a loopback HTTP URL for local development; production must use an HTTPS reset URL. The preview intentionally rewrites all actions to `#preview-action`, so its links are not proof of production destinations.
- No JavaScript or unsupported browser scripting dependency is present in any email message. The outer local preview viewer itself uses JavaScript only to switch between previews.

### Gmail and Outlook considerations

**Gmail / Gmail mobile:** Inline critical styling and table-based structure reduce dependence on `<head>` styles. Gmail may proxy/cache remote images, and users may block them; real remote HTTPS asset availability and alt-text presentation were not tested. The mobile media query is an enhancement rather than the only responsive mechanism.

**Outlook desktop (classic):** This is the highest-risk target because its Word-based HTML renderer may differ on `max-width`, media queries, `box-sizing`, `overflow-wrap`/`word-break`, and CSS applied to anchors. It may also handle WebP differently from browser engines. The logo's explicit dimensions now preserve its source ratio even if `height:auto` is ignored, but rendering still needs a real-client check.

**Outlook web / new Outlook and mobile mail clients:** These typically use more modern rendering engines than classic Outlook, but they were not accessed or tested. Differences in image loading, CSS filtering, dark-mode transformations, and CTA behavior remain possible.

## Responsive preview results

The generated local preview was checked in Chromium at 320, 360, 375, 390, 430, 768, 1024, and 1440 CSS pixels for all six templates. **48 of 48 cases passed** `scrollWidth <= clientWidth`; no element-level horizontal overflow was found. All preview images loaded, alt attributes were present, and links stayed within the body bounds.

The table gives representative order-template and password-reset measurements as `scrollWidth/clientWidth` for the email body and card. The order templates share the same dimensions. The 15px difference between selected mobile/tablet/desktop width and some order-body client widths is the preview browser's vertical scrollbar, not horizontal overflow.

| Viewport | Order-template body | Order-template card | Password-reset body | Password-reset card |
|---:|---:|---:|---:|---:|
| 320px | 305/305 | 303/305 | 320/320 | 318/320 |
| 360px | 345/345 | 343/345 | 360/360 | 358/360 |
| 375px | 360/360 | 358/360 | 375/375 | 373/375 |
| 390px | 375/375 | 373/375 | 390/390 | 388/390 |
| 430px | 415/415 | 413/415 | 430/430 | 428/430 |
| 768px | 753/753 | 598/600 | 768/768 | 598/600 |
| 1024px | 1009/1009 | 598/600 | 1024/1024 | 598/600 |
| 1440px | 1425/1425 | 598/600 | 1440/1440 | 598/600 |

These are local Chromium preview measurements, not measurements from an email client. They do not prove zero horizontal scrolling in Gmail or Outlook.

## Confirmed defects and recommended follow-up

### Corrected

- **Logo dimensions:** The renderer previously declared a 160×100 image while the original logo is 1264×848. The HTML dimensions could distort the logo in clients that rely on the attributes rather than `height:auto`. The declared height is now 107px, and a focused regression assertion protects it.

### Recommended before launch

1. Send controlled test messages to dedicated test accounts and inspect each template in Gmail web/mobile, Outlook desktop classic, Outlook web/new Outlook, and at least one iOS/Android client. Check image blocking, dark mode, long identifiers, totals/GST alignment, and actual CTA click area.
2. Verify whether the deployed product image format (`.webp`) displays in the target Outlook desktop versions. If not, serve an email-compatible representation or add a verified fallback without changing order image snapshots.
3. If Outlook classic loses CTA background or padding, implement and test a bulletproof button fallback (cell background and, if needed, an Outlook-specific branch).
4. If Outlook classic expands the card beyond 600px or fails to wrap long unbroken strings, add a narrowly scoped Outlook-specific width/wrapping fallback, then rerun the preview and client matrix.
5. Test actual production-configured HTTPS logo, product, account, tracking, and reset URLs from a staging environment. No live URL reachability was attempted in this audit.

## What was tested and what remains unverified

**Tested locally**

- Static inspection of the renderer, order-email data selection, focused tests, and generated standalone preview.
- The six preview variants use table markup, inline critical styles, expected alt text, inline image sizing, explicit background fallbacks, and no embedded email scripts.
- Chromium viewport/overflow checks across all 48 template-width combinations; all passed.
- Focused test command: `node --test server\email.test.js server\order-emails.test.js scripts\generate-email-previews.test.js` — **29 passed, 0 failed**.
- Oxlint on the email renderer, email tests, order-email dispatcher/tests, and preview generator/tests — **passed**.
- The local preview generator ran successfully. It uses synthetic data and embedded local assets; no email was sent and no provider was contacted.

**Requires staging or actual-client verification**

- Gmail, Outlook desktop, Outlook web/new Outlook, Apple Mail, and Android email-client rendering.
- Real client behavior when images are blocked, remote assets are proxied, or dark mode is enabled.
- Real HTTPS reachability and caching of deployed logo/product assets.
- Actual CTA background/click target and table widths in classic Outlook.
- Any production delivery, inbox placement, or client-specific link rewriting.

No email client was logged into or contacted; no email was sent; no API, Worker, database, or external provider was used; and no `.env` file was read.

## Files changed

- [`server/email.js`](../server/email.js) — corrected the original logo's HTML height attribute to preserve its aspect ratio in clients that rely on the dimensions.
- [`server/email.test.js`](../server/email.test.js) — added a focused assertion for the corrected logo dimensions.
- [`email-previews/index.html`](../email-previews/index.html) — regenerated the local preview from the corrected template.
- [`docs/email-client-compatibility-audit.md`](./email-client-compatibility-audit.md) — this audit.
