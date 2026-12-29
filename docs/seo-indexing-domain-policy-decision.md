# UVS Prime SEO Indexing and Domain Policy Decision

**Status:** Decision required; no SEO asset, application code, or hosting configuration changed.  
**Finding:** F12 in [remaining-pre-staging-readiness-audit.md](./remaining-pre-staging-readiness-audit.md).  
**Safety:** No `.env` was read. No deployed site, search engine, or external service was accessed.

## Evidence

- `index.html` contains generic title, description, Open Graph, and Twitter metadata. It has no canonical link or `og:url`; no dynamic canonical/meta management was found in the inspected frontend.
- No `public/robots.txt` or `public/sitemap.xml` exists.
- `public/.htaccess` contains SPA rewrites only and does not establish indexability or a canonical origin.
- No final public canonical domain or route-level indexing decision is recorded in the existing readiness materials.

## Decision needed

Canonical URLs and sitemap entries require an authoritative public origin. A crawlable sitemap or permissive robots policy can expose a staging/test host or duplicate site before the production domain is confirmed. Conversely, `robots.txt` is not an access-control mechanism; private pages still require application authorization and should use appropriate `noindex` metadata/header controls.

## Options

### Option A — Defer all crawl publication until domain confirmation (recommended now)

- Keep current generic site-wide metadata.
- Do not add a canonical URL, sitemap, or permissive crawl directives yet.
- Keep staging non-indexable through an approved staging host control such as authentication or a host-level noindex policy; do not rely on robots alone.
- **Advantages:** Avoids publishing a wrong canonical domain or exposing staging in search.
- **Risks:** Search discovery and canonical consolidation remain incomplete until the domain and route policy are approved.

### Option B — Confirm production domain and indexable route inventory, then publish

- Approve one canonical HTTPS origin.
- Create a sitemap containing only canonical, public storefront URLs intended for indexing.
- Add `robots.txt` pointing to the production sitemap and use conservative crawl rules for non-public paths.
- Add canonical metadata for public pages. Ensure private/admin/account/reset/checkout pages are not indexed, while retaining authentication and authorization independent of crawler directives.
- **Advantages:** Complete, consistent crawler signals after production URLs are final.
- **Risks:** Incorrect route selection or host configuration can publish staging/private URLs or create canonical conflicts.

### Option C — Publish a domain-independent crawl policy

- Add only restrictive crawl directives without sitemap or canonical host.
- **Advantages:** Does not invent a domain.
- **Risks:** Does not solve canonicalization or discovery and may be harmful if applied to production before the intended indexable routes are established. Crawlers may ignore directives, and directives do not secure content.

## Recommendation

Use **Option A until an explicit domain and indexability decision is approved**, then implement Option B. Before publication, approve:

1. The single canonical HTTPS origin (including www/non-www policy).
2. Which public routes are indexable: home, category/product listings, product details, and any approved public content pages.
3. Explicit exclusions for `/admin`, login/setup, account/profile, password reset, cart, checkout, order confirmation/tracking, and other private or user-specific paths.
4. Whether search parameters, pagination, filters, and variant URLs are canonicalized, excluded, or handled with another documented strategy.
5. How staging is prevented from being indexed, preferably by access control or a deployment-level noindex signal; staging URLs must never enter the production sitemap.

## Exact staging verification steps

After the final public domain, route policy, and hosting access are approved:

1. Confirm the staging origin is the intended non-production host and is access-controlled or explicitly marked `noindex`; do not use production canonical URLs on staging unless the chosen deployment approach specifically requires and validates that behavior.
2. Request `/robots.txt` and `/sitemap.xml` over HTTPS from the deployed staging host. Confirm expected status/content, no production or staging URL leakage into the wrong environment, and no broad `Disallow: /` rule accidentally shipped to production.
3. Inspect the rendered home, category, product, and approved content pages. Verify each canonical URL uses the confirmed HTTPS production origin and the intended normalized path; verify `og:url` if present follows the same host policy.
4. Inspect admin, authentication, account, reset, cart, checkout, and order-specific pages. Confirm none appear in the sitemap and approved noindex behavior is present where applicable. Verify protected content remains authorization-protected; crawler metadata is not the security control.
5. Check sitemap entries return successful pages, are canonical, have no localhost, preview, query-token, or staging hosts, and match the approved indexable-route inventory.
6. Confirm HTTP requests redirect to HTTPS and the host serves the intended SPA fallback without making private routes public.
7. Once production is deployed, repeat these checks against the production host and only then validate search-console submission/coverage through an separately authorized owner workflow.

No staging host was accessed during this decision review. These steps require approved staging/hosting access; search-engine submission requires separate explicit authorization.

**Approval required:** Yes. Confirm the final canonical domain and indexable route set before implementing canonical metadata, sitemap, or crawl directives. Hosting-level staging controls and search-engine submission require separate approval.
