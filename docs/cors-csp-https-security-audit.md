# UVS Prime CORS, CSP, HTTPS & Proxy Security Audit

**Status:** Read-only repository audit. No `.env` files or credential values were read. No external service was contacted, and no API or Worker was started. Hosting, DNS, TLS certificates, and live browser behavior were not checked.

## Confirmed code findings

### CORS origins and credentials

In [`server/index.js`](../server/index.js), CORS uses the `frontendUrls` array from `loadConfig()` and accepts a request when:

- The request has no `Origin` header; this supports non-browser clients and is not an authenticated-trust decision.
- Its `Origin` exactly matches an entry in the configured list. The callback then permits that origin; unlisted origins pass an error to Express, so the browser receives no allow-origin permission and the API's generic error handler currently responds with its default 500 status.

The list comes from comma-separated `FRONTEND_URL` in [`server/config.js`](../server/config.js). Each entry must parse as an origin with no path, query, or fragment. If unset, the default is `http://localhost:5173`. When `NODE_ENV` is not `production`, the API also adds localhost development origins (`localhost:5174`, `127.0.0.1:5173`, and `127.0.0.1:5174`).

The API does **not** configure CORS `credentials: true`. The `cors` middleware default therefore omits `Access-Control-Allow-Credentials`; it also does not configure cookie-based CORS credentials. The frontend API client uses a bearer token in the `Authorization` header, and the API's CORS allow-headers explicitly includes `Authorization`, `X-Admin-Setup-Key`, `X-Media-Kind`, and `Content-Type`.

The configured methods are `GET`, `POST`, `PUT`, `PATCH`, `DELETE`, and `OPTIONS`. CORS is registered before rate limiting and can answer browser preflight requests before those limiters. CORS governs browser access to responses; it is not API authentication and does not stop non-browser clients from making requests.

### Production HTTP origins

The config parser accepts both `http:` and `https:` for `FRONTEND_URL` regardless of `NODE_ENV`. Thus an explicitly configured insecure HTTP frontend origin is accepted in production. The API does not itself enforce HTTPS on requests or redirect HTTP to HTTPS. Ensure production `FRONTEND_URL` values are exact HTTPS frontend origins; this is an operational requirement, not currently enforced by the parser.

The same parser's localhost default applies when `FRONTEND_URL` is unset, including production. In production the API does not append the extra development localhost origins, but the default remains `http://localhost:5173`; a production deployment that omits `FRONTEND_URL` will allow that localhost browser origin and will not allow its actual hosted frontend unless that origin is configured.

### Content Security Policy

The API applies Helmet in [`server/index.js`](../server/index.js), extending Helmet's default CSP with these configured directives:

| Directive | Effective configured sources | Purpose/notes |
|---|---|---|
| `default-src` | `'self'` | Helmet default fallback. |
| `base-uri` | `'self'` | Helmet default. |
| `font-src` | `'self' https: data:` | Helmet default. |
| `form-action` | `'self'` | Helmet default. |
| `frame-ancestors` | `'self'` | Helmet default. |
| `img-src` | `'self' data: blob: https:` | Overrides the default; allows images from any HTTPS origin, including Supabase public image URLs, rather than restricting to a specific storage host. |
| `object-src` | `'none'` | Helmet default. |
| `script-src` | `'self' https://checkout.razorpay.com https://accounts.google.com/gsi/client` | Checkout script and Google Identity Services script sources. |
| `script-src-attr` | `'none'` | Helmet default; blocks inline event-handler attributes. |
| `style-src` | `'self' https: 'unsafe-inline'` | Helmet default. |
| `frame-src` | `'self' https://api.razorpay.com https://checkout.razorpay.com https://accounts.google.com/gsi/` | Allows Razorpay checkout/API and Google sign-in frames. |
| `connect-src` | `'self' https://api.razorpay.com https://lumberjack.razorpay.com https://accounts.google.com/gsi/` | Allows same-origin, Razorpay, and Google Identity connections. |
| `upgrade-insecure-requests` | enabled (Helmet default) | A browser policy directive, not a server-side TLS redirect. |

The API CSP is emitted on API responses; it does not establish a CSP for the separately hosted static frontend document. The frontend's own policy must permit the deployed API origin in `connect-src`, Supabase URLs in `img-src` if images use them, and the required Google/Razorpay script/frame/connect origins. The API's `connect-src` is not proof of what CSP the frontend browser document receives. In particular, if the frontend is cross-origin from the API, verify the frontend host's policy rather than assuming these API headers configure it.

### Helmet/security headers

The API calls `app.disable('x-powered-by')` and `helmet()` with a customized CSP. Other Helmet defaults apply unless overridden. The installed Helmet version documents default HSTS as `max-age=31536000; includeSubDomains` and no preload directive. Helmet also supplies standard protections including `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, and `Referrer-Policy: no-referrer` (along with other Helmet defaults).

HSTS instructs browsers that have received the header over HTTPS to use HTTPS for future requests; it does not provide TLS, force an HTTP request to redirect, configure a certificate, or prove that a proxy terminates TLS correctly. Since `includeSubDomains` applies to the host's subdomains, confirm that all covered subdomains support HTTPS before relying on the production HSTS behavior.

### HTTPS and reverse-proxy behavior

- The Express API entry point does not implement an HTTPS listener or HTTP-to-HTTPS redirect; it calls `app.listen(port)`. TLS termination and HTTP redirect behavior must therefore be provided by the hosting platform or trusted reverse proxy.
- There is no `app.set('trust proxy', ...)` in the inspected API entry point and no forwarded-protocol enforcement middleware. Express defaults to not trusting proxy forwarding headers. Behind a reverse proxy, `request.ip`/`request.protocol` behavior may therefore reflect the socket connection unless the deployment configures trust elsewhere.
- The app does not use `request.protocol` for an HTTPS redirect in this entry point. No reliance should be placed on `X-Forwarded-Proto` being present or truthful.
- [`src/api/client.js`](../src/api/client.js) uses build-time `VITE_API_URL` (trimmed of trailing slashes) when set, or same-origin `/api` by default. It does not validate that a cross-origin API URL uses HTTPS. HTTPS and the correct deployed API base must be supplied by the frontend build configuration.
- [`vite.config.js`](../vite.config.js) proxies `/api` to local `http://localhost:4001` for development only. It is not a production TLS/proxy configuration.
- [`public/.htaccess`](../public/.htaccess) provides SPA rewrites only; it contains no TLS redirect or security-header configuration. The repository does not prove which headers or redirects the actual frontend or API host adds.

## Required production environment and deployment settings

1. Set `NODE_ENV=production` and the API's `UVS_PROCESS_ROLE=api`; keep the Worker separate and do not route browser traffic to it.
2. Set `FRONTEND_URL` to the exact comma-separated HTTPS frontend origin(s), without paths. Do not rely on the localhost default.
3. Set the frontend build's public `VITE_API_URL` to the deployed HTTPS API base (ending in `/api`) when frontend and API are on different origins. Do not include secrets in this public build-time variable.
4. Configure HTTPS certificates, TLS termination, and HTTP-to-HTTPS redirects at the hosting/reverse-proxy edge for both frontend and API. Confirm callback, reset-email, and other public URLs use HTTPS.
5. Decide the exact frontend CSP and security headers at its hosting layer. Permit only required API, Google, Razorpay, and image/storage sources. If Supabase images are used, understand that the current API CSP allows all HTTPS image origins, not only Supabase.
6. Configure proxy trust only after confirming the exact trusted proxy hops/ranges and that the edge removes/replaces client-supplied forwarding headers. Do not blindly trust all proxies.
7. No CORS credential support is currently configured. If the authentication transport is intentionally changed to cookies, separately review `credentials`, exact origins, cookie `Secure`/`SameSite`/`HttpOnly`, CSRF protections, and preflight behavior; do not enable credentialed wildcard CORS.

## Missing tests and coverage gaps

- [`server/config.test.js`](../server/config.test.js) covers malformed URLs and general config validation, but no test asserts that production `FRONTEND_URL` rejects HTTP. Current code accepts it.
- No application test was found for CORS allow/deny behavior, exact origin reflection, no-origin behavior, credential headers, allowed methods/headers, or preflight handling.
- No application test asserts Helmet CSP directives or any response security headers (including HSTS, `X-Content-Type-Options`, referrer policy, or `X-Powered-By` removal).
- No application test verifies HTTPS redirects, TLS termination, forwarded protocol handling, trusted proxy boundaries, or `request.ip` behind a reverse proxy.
- No test validates production frontend `VITE_API_URL` uses HTTPS or that the static hosting CSP permits the deployed API and intended payment/storage origins.
- This was a source-only audit; actual response headers, browser enforcement, and host-level redirects were not exercised.

## Exact staging verification steps

Perform only in an explicitly approved isolated staging deployment, with staging origins, synthetic data, and no production credentials:

1. Record staging frontend/API origins, TLS termination point, proxy hops/ranges, and the forwarding-header sanitization policy. Confirm which layer owns the frontend CSP/security headers.
2. Inspect the built frontend configuration and confirm `VITE_API_URL` targets the intended HTTPS staging API base. Verify no provider credentials are included in frontend assets.
3. From an allowed staging browser origin, verify simple requests and preflights for `Authorization` and `X-Media-Kind`; confirm the exact origin is reflected, required methods/headers work, and no `Access-Control-Allow-Credentials: true` is sent.
4. From a disallowed synthetic origin, verify the browser cannot read API responses and that no allow-origin header is returned. Separately confirm that this is not mistaken for server-side authentication or request blocking.
5. Test requests with no `Origin` header using an authorized test client and verify the expected non-browser behavior; confirm sensitive endpoints remain protected by authentication independently of CORS.
6. Inspect response headers for every API route class: confirm the actual CSP and Helmet headers, HSTS only over HTTPS, absence of `X-Powered-By`, and expected caching/security behavior. Review CSP violations in browser devtools with synthetic checkout/sign-in and staging media content.
7. Verify frontend CSP allows only the intended staging API, Google Identity Services (if enabled), Razorpay checkout (if enabled), and the approved Supabase image host(s). Confirm the frontend policy—not merely the API's response CSP—governs the document.
8. Request the API over HTTP and HTTPS through the public staging edge. Confirm HTTP is redirected or rejected at the edge, HTTPS certificates validate, callback/reset/public URLs remain HTTPS, and the browser applies HSTS only after receiving the policy securely. Helmet sets the HSTS header in its middleware; do not treat that header as an HTTP redirect. Do not use production domains or change DNS for this test.
9. Through the production-equivalent proxy, confirm the API-observed protocol/IP and ensure untrusted client-supplied `X-Forwarded-For`/`X-Forwarded-Proto` values cannot spoof them. Verify health probes and internal calls still work as intended.
10. Capture sanitized test evidence and resolve console/network CSP errors, CORS failures, mixed-content requests, or unexpected redirects before staging sign-off. No live payment or external provider transaction is needed merely to inspect policy headers.

## Evidence boundary

This audit inspected [`server/index.js`](../server/index.js), [`server/config.js`](../server/config.js), [`server/config.test.js`](../server/config.test.js), [`src/api/client.js`](../src/api/client.js), [`src/Login.jsx`](../src/Login.jsx), [`src/Pages.jsx`](../src/Pages.jsx), [`vite.config.js`](../vite.config.js), [`public/.htaccess`](../public/.htaccess), the installed Helmet/CORS package defaults, and [`docs/production-security-readiness.md`](./production-security-readiness.md).

No code, tests, hosting configuration, DNS, or external provider was changed or contacted. No `.env` file or credential was read, and no API or Worker was started. Staging and production behavior remain unverified.
