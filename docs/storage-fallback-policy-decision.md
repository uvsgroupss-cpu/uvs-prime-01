# UVS Prime Production Media-Storage Fallback Policy

**Status:** Approved Option 2 implemented in the repository; staging verification remains outstanding.  
**Finding reviewed:** F1 in [remaining-pre-staging-readiness-audit.md](./remaining-pre-staging-readiness-audit.md).  
**Safety:** No `.env` file was read. No database or external service was contacted, and no server was started.

## Implemented behavior

- [`server/config.js`](../server/config.js) reports `provider: 'unavailable'`, `supabaseConfigured: false`, `localFallback: false`, and `uploadAvailable: false` for production when Supabase settings are absent or invalid. This does not add a startup validation error, so unrelated API routes remain available.
- [`server/media-storage.js`](../server/media-storage.js) selects a no-write unavailable adapter for production when Supabase is not configured. The local adapter is selected only outside production; if explicitly constructed in production, it reports uploads unavailable and refuses writes.
- A configured Supabase adapter reports `uploadAvailable: true` only when its URL, server credential, and bucket pass local validation. This is configuration readiness, not proof of remote bucket connectivity.
- Both upload routes in [`server/admin-routes.js`](../server/admin-routes.js)—media upload and store-logo upload—require explicit `uploadAvailable: true` before calling the adapter. Missing status fails closed. They return a safe 503 otherwise.
- Admin JSON write requests containing new inline JPEG/PNG/WebP data URLs are also rejected with 503 when media storage is unavailable, closing the product/category/taxonomy image-field path around the binary upload routes. Existing media reads and HTTP(S)/site-relative URL edits remain available.
- The admin status endpoint reports the active adapter, configuration, persistence, upload availability, and limits without credentials. [`src/AdminMedia.jsx`](../src/AdminMedia.jsx), [`src/AdminProducts.jsx`](../src/AdminProducts.jsx), [`src/AdminThumbnailUpload.jsx`](../src/AdminThumbnailUpload.jsx), and [`src/AdminSettings.jsx`](../src/AdminSettings.jsx) disable file-upload controls when availability is false and explain the unavailable state. Development local fallback remains available with a warning. URL-based image entry/replacement remains available.
- The API serves its own `public/uploads` directory at `/uploads` in [`server/index.js`](../server/index.js). Product image fields store and return image URL strings; changing the active adapter does not move existing files or rewrite those fields.
- Focused offline tests cover production missing/invalid settings, development local fallback upload, no-write production behavior, status secrecy, upload-route rejection, preservation of existing image reads, and UI readiness mapping. They do not prove remote Supabase reachability or deployment filesystem behavior.

### Answers to the review questions

1. **Missing Supabase configuration in production:** The API config remains loadable, but reports storage unavailable. The adapter rejects uploads rather than selecting local storage.
2. **Can it silently fall back to local disk?** No, not through the production adaptive adapter or either upload route. The Admin UI reports unavailable status and disables file uploads. Development/test environments retain local fallback.
3. **Existing uploaded images on separate hosting or multiple instances:** Local uploads are written only to the API instance's filesystem. Replacing an instance or using ephemeral storage can lose them. With multiple instances and unshared disks, an upload handled by one instance may not be present on another. Furthermore, `/uploads/...` is a root-relative image URL; when rendered by a separately hosted storefront it resolves against the storefront origin unless that host routes `/uploads` to the API or another asset origin. Existing Supabase absolute URLs and other working absolute URLs are not moved by a configuration change. Existing local files and their database URL strings are not migrated to Supabase automatically.
4. **Safest default:** Keep production API availability independent from media-storage availability, but fail closed for media writes: if durable Supabase configuration is missing or invalid, report storage as unavailable and reject uploads. Do not select local storage automatically in production. This avoids turning a storage misconfiguration into a full storefront/API outage while preventing new media from being written to a non-durable location. A decision to allow local production storage should be a separate explicit opt-in with verified persistent/shared-volume topology.

## Policy options considered

### Option 1 — Fail API startup without durable Supabase configuration

**Behavior:** Production API configuration rejects missing, partial, invalid, or non-Supabase storage settings before the API starts. Development can retain its current local fallback. The policy should apply to API and combined processes that expose media upload routes; the standalone Worker does not serve these routes.

**Benefits**

- Strong fail-closed guarantee: a production API cannot accidentally accept uploads to ephemeral local disk.
- Misconfiguration is visible immediately in deployment/startup health.

**Risks**

- A media-only configuration mistake prevents the entire API from starting, potentially taking down unrelated storefront, account, and checkout API functions.
- Requires role-aware configuration so a Worker that does not serve media is not unnecessarily blocked.
- Does not migrate existing local files or guarantee that a valid Supabase configuration is reachable; configuration validation is not a storage connectivity test.

**Likely changes**

- In [`server/config.js`](../server/config.js), require complete, valid persistent-storage settings for production API/combined roles and report safe validation errors without values.
- In [`server/media-storage.js`](../server/media-storage.js), ensure runtime adapter selection cannot contradict the production policy if the factory is called independently of the validated config.
- Update [`server/config.test.js`](../server/config.test.js) and [`server/media-storage.test.js`](../server/media-storage.test.js). Add or update admin readiness tests in [`server/admin-media.test.js`](../server/admin-media.test.js).

**Regression tests**

- Production API/combined config fails for absent, partial, invalid URL, invalid bucket, or unsupported provider settings.
- Complete Supabase settings are accepted; secrets never appear in error messages or status.
- Development retains its intended local fallback.
- Worker config is not rejected solely for media settings it does not use.
- Adapter selection and admin status agree with the validated production policy.

### Option 2 — Start API, but disable uploads when durable storage is unavailable

**Behavior:** Production API starts normally, but missing or invalid Supabase settings select an unavailable storage state rather than a local adapter. The status endpoint reports storage as unavailable/non-persistent and the upload route returns a clear service-unavailable response. Existing read behavior is left unchanged.

**Benefits**

- Prevents new uploads from being lost on ephemeral or unshared disks.
- Keeps unrelated API and storefront functionality available during a media configuration problem.
- Provides an explicit operator-visible status and actionable upload error.

**Risks**

- Admin media uploads and any feature depending on new uploads are unavailable until configuration is corrected.
- Existing local `/uploads` images remain subject to the same hosting, instance, and persistence risks; disabling new uploads does not repair or migrate them.
- An unavailable status must be distinct from “local configured” so the UI cannot mistakenly enable uploads.

**Likely changes**

- In [`server/config.js`](../server/config.js), preserve safe config loading while representing the missing durable provider explicitly; do not describe the state as a successful local fallback.
- In [`server/media-storage.js`](../server/media-storage.js), add an unavailable/no-write adapter or equivalent production selection; it must not write files locally.
- In [`server/admin-routes.js`](../server/admin-routes.js), return a status that distinguishes unavailable storage; keep the upload endpoint's error safe and explicit.
- In [`src/AdminMedia.jsx`](../src/AdminMedia.jsx) and other upload surfaces such as [`src/AdminProducts.jsx`](../src/AdminProducts.jsx), disable upload controls and explain that persistent storage is not configured.
- Update [`server/config.test.js`](../server/config.test.js), [`server/media-storage.test.js`](../server/media-storage.test.js), and [`server/admin-media.test.js`](../server/admin-media.test.js); add focused UI coverage if the current UI test setup supports it.

**Regression tests**

- Production config without complete Supabase settings does not select local storage.
- API startup/config loading remains possible, while status reports unavailable and non-persistent.
- Upload attempts fail with the intended status and do not create files or call a provider.
- Admin upload controls are disabled and show the unavailable state.
- Development local fallback and fully configured Supabase behavior remain unchanged.
- No credential or configuration value leaks through status or errors.

### Option 3 — Allow local storage only when explicitly configured

**Behavior:** Production defaults to durable Supabase or unavailable storage. Local storage can be used only when an operator explicitly selects and authorizes it, for example through a documented provider setting plus an opt-in. The exact setting and topology gate would need design approval.

**Benefits**

- Supports a deliberate single-instance deployment with a persistent volume, or a verified shared volume, where local storage is operationally acceptable.
- Makes the fallback choice auditable instead of implicit.

**Risks**

- Explicit configuration does not make local disk durable. Ephemeral storage, replacement, backup gaps, and non-shared instance disks can still lose or hide assets.
- A mistaken or copied opt-in can enable unsafe storage in a different deployment topology.
- Separate frontend hosting still needs a correct route/origin for `/uploads`.
- Requires clear monitoring and deployment documentation that local storage is not equivalent to Supabase persistence.

**Likely changes**

- In [`server/config.js`](../server/config.js), parse and validate an explicit provider/opt-in policy; reject unsupported combinations rather than mapping them to local implicitly.
- In [`server/media-storage.js`](../server/media-storage.js), make adapter selection honor only explicit local selection and continue reporting `persistent: false`.
- In Admin status/UI, distinguish explicitly selected local storage from durable storage and maintain a prominent warning; do not label it production-persistent.
- Update the relevant config, adapter, admin route, and UI tests.

**Regression tests**

- Omitted provider or incomplete Supabase settings do not activate local storage in production.
- Explicit local opt-in selects local storage only in the permitted configuration and remains `persistent: false`.
- Invalid or conflicting provider/opt-in values fail safely.
- Admin status and UI identify local storage and warn; secrets are never exposed.
- Local writes work in the permitted fixture, while Supabase uploads and existing development behavior remain intact.

## Recommendation and decision boundary

**Selected and implemented: Option 2 — keep the production API running, disable media uploads until durable storage is configured, and never fall back automatically to local disk in production.** This limits the blast radius of a storage configuration error while preventing new uploads from being accepted under an unsafe persistence assumption.

If UVS Prime later needs production local storage for a specific deployment, treat that as a separate explicit exception under Option 3. Approve it only after confirming durable-volume persistence across deploys, shared visibility across all API instances, backup/recovery ownership, and correct `/uploads` routing from the storefront origin. Otherwise, use Supabase Storage for production media.

The user explicitly approved this policy before implementation. The focused offline tests listed below passed; they do not establish remote provider or production-host behavior.

## Implementation evidence

Changed application/test files:

- [`server/config.js`](../server/config.js) and [`server/config.test.js`](../server/config.test.js) — production media status and tests for missing, invalid, and configured storage without blocking otherwise valid API configuration.
- [`server/media-storage.js`](../server/media-storage.js) and [`server/media-storage.test.js`](../server/media-storage.test.js) — unavailable no-write adapter, production-safe local adapter guard, dev local upload regression, and safe status.
- [`server/admin-routes.js`](../server/admin-routes.js) and [`server/admin-media.test.js`](../server/admin-media.test.js) — both upload endpoints fail closed; status and existing media reads are covered.
- [`src/media-storage-status.js`](../src/media-storage-status.js), [`src/media-storage-status.test.js`](../src/media-storage-status.test.js), and [`src/useMediaStorageStatus.js`](../src/useMediaStorageStatus.js) — shared readiness mapping and offline status tests.
- [`src/AdminMedia.jsx`](../src/AdminMedia.jsx), [`src/AdminMediaUploader.jsx`](../src/AdminMediaUploader.jsx), [`src/AdminProducts.jsx`](../src/AdminProducts.jsx), [`src/AdminThumbnailUpload.jsx`](../src/AdminThumbnailUpload.jsx), and [`src/AdminSettings.jsx`](../src/AdminSettings.jsx) — disable file-selection/upload controls while unavailable; URL-based editing and current-image display are preserved.

Validation: the final focused config/storage/admin-media/UI-status run, including the inline image-data guard regression, passed **40 tests, 0 failures**. Oxlint passed with no diagnostics. `npm run build` succeeded; Vite emitted a large-chunk advisory, with no build error. Build success and offline mocks do not establish external provider/hosting behavior.

## Existing-media migration and staging follow-up

Changing the adapter does not copy files, alter product image URLs, or delete old assets. Before switching any deployment that already has local uploads:

1. Inventory the existing local upload paths and identify which product/content records reference them, using an approved environment and process.
2. Preserve a recoverable copy of the source files before any migration.
3. Copy only authorized media to the approved durable bucket and verify each resulting object URL.
4. Update references only through an approved application/data migration process; do not assume `/uploads/...` paths become Supabase URLs.
5. Test existing and newly uploaded images through the actual storefront origin, including the routing behavior for separately hosted frontend/API and every API instance.
6. Retain the old files until the new URLs have been verified and a rollback/retention decision has been approved.

Those are future operational steps, not actions performed by this audit. Actual Supabase access, object migration, database updates, and staging/hosting verification require separate explicit authorization.
