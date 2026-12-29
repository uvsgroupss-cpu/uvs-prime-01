# Isolated frontend QA

This Playwright environment uses fictional fixtures and a separate Vite configuration. It does not start Express or connect to a database or provider.

## Safety boundary

- The QA Vite server binds only to `127.0.0.1:4187`, disables HMR, has no API proxy, and loads environment files only from `qa/fixtures/`.
- `envPrefix: []` prevents inherited `VITE_*` values from being exposed to the test app. The frontend API client uses its `/api` fallback and all such requests are intercepted in Playwright.
- A fresh browser context is created for each test. Any seeded identity token and browser storage exist only inside that disposable context.
- The route guard is installed before the page is created and before navigation. Explicit mock API routes are fulfilled locally. Unknown API calls, non-local requests, and unexpected local mutations are aborted and recorded.
- The isolated Vite config removes external font imports and replaces the app's built-in remote image defaults with a local data-URI placeholder. This prevents first-render assets from making network requests before fixture data loads; the production source remains unchanged.
- The sanitized attachment records method, path with synthetic IDs normalized, fixture label, status, and outcome. Headers, bodies, cookies, tokens, and query values are never written to the log.
- A catch-all request is a test failure unless the specific fail-closed guard test explicitly acknowledges its expected blocked request.
- Only same-origin static app resources are allowed through to the local Vite server. The QA config intentionally contains no `/api` proxy.
- `qa/tests/customer-journey.spec.js` exercises the customer-to-admin purchase flow with synthetic identity, order, invoice, payment, and shipment responses only.

## Commands

```powershell
npm run qa:e2e
node --test src\data\customerData.test.js src\data\demo-catalogue.test.js src\data\demo-checkout.test.js src\data\storeUtils.test.js src\data\storefront-storage.test.js src\wishlist-actions.test.js
npm run build
npm run lint
```

Playwright creates JSON and HTML reports under `test-results/` and `playwright-report/`; failure screenshots and traces are attached by the runner. These outputs are local test artifacts, not application data.

Mock success only verifies frontend response handling. It is not evidence of backend business behavior, database persistence, authorization enforcement, or a real payment/shipment.

## Responsive coverage

The responsive suite checks document- and body-level horizontal overflow at 320, 390, 430, 768, 1024, and 1440 pixels for the homepage, product listing and detail, cart, checkout, login, Admin dashboard, product listing/form, and orders. At widths up to 768 pixels, it also verifies that the Admin navigation drawer opens and closes. Overflow inside a table or another intentionally scrollable component is not treated as document-level overflow.
