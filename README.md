# React + Vite

## UVS Prime shopping assistant

The storefront chat widget sends requests to `POST /api/chat`. The Express server adds the current shipping and return policies, FAQs, and up to six matching active, published public products before calling OpenAI. Client messages cannot supply system instructions or store context. Requests are rate-limited, and the assistant does not receive customer accounts or order records. Chat messages are sent to OpenAI for processing; customers should not share personal or payment details in chat.

To enable it locally or on Vercel, set the server-side `OPENAI_API_KEY` environment variable. In Vercel, add `OPENAI_API_KEY` under **Project Settings → Environment Variables** for each deployment environment you use, then redeploy. Do not name it `VITE_OPENAI_API_KEY` or expose it in browser code. `OPENAI_MODEL` is optional and defaults to `gpt-4o-mini`.

The assistant uses current UVS Prime store data as its only instructed source and is told to decline unrelated or unsupported questions. As with any generative model, prompt instructions cannot mathematically guarantee that every generated answer is factual; verify important answers against the store policies or product pages.

## API and background worker processes

For local development, `npm run dev:all` starts the storefront and API with the configured mock or Razorpay Test payments. It requires a development database on loopback and simulated shipping and email. The scheduler stays off. Review expired orders against provider payments and check queued notifications and shipments before running `npm run worker:local` separately. Each cycle can cancel orders, release stock and process queued work.

For a production API on Vercel, choose one scheduler. The default Vercel schedule runs daily for Hobby compatibility. For an always-on worker, run `npm run worker` with `UVS_PROCESS_ROLE=worker` on a persistent host and disable the Vercel schedule. On a Vercel plan supporting minute schedules, run `npm run cron:minute-config` before each CLI deployment and deploy with `vercel deploy --prod --local-config vercel.minute.json`. Set a random server-side `CRON_SECRET` of at least 32 bytes and verify the deployed schedule and successful invocations in Vercel. A deployment using the default config restores the daily schedule.

Monitor the worker log for `Worker cycle finished.` and check `failedJobs` for failures. Alert on missing cycles or HTTP errors from scheduled runs. Confirmed failures follow the existing retry delay. Review unknown outcomes in Admin Payments against the provider before taking action. Overlapping cron requests share a cycle within one API instance. Database leases protect payment follow-ups across instances.

The Express API and periodic background jobs can run as separate Node.js processes. Set `UVS_PROCESS_ROLE` explicitly in production:

- `api` starts the Express API without periodic jobs.
- `worker` starts the background worker without an HTTP listener.
- `combined` starts both in the API process and is reserved for controlled legacy rollback.

The API retains its existing request-triggered expired-order cleanup and payment-outbox calls; these execute independently of the periodic scheduler. The worker runs cleanup and outbox processing sequentially, first after 60 seconds and then 60 seconds after each completed cycle. Keep only one scheduler deployment active. `BACKGROUND_JOBS_ENABLED` is a deprecated compatibility setting: if provided, it must agree with the selected role; remove it from new role-based deployments.

Payment outbox claims use a five-minute lease refreshed every minute and a claim token. Follow-up provider actions remain at-least-once; a process failure after provider acceptance can still result in a retry. The additive migration `prisma/migrations/20261110170200_payment_outbox_worker_leases` must be separately reviewed and approved, then applied before deploying code that reads or writes `lockToken`. Before migration and rollout, quiesce all old API/worker processes that may process outbox events, apply the migration through a separately approved release procedure, regenerate Prisma Client, then deploy the compatible API and worker versions. Do not run old and new job processors concurrently: an old processor does not honor the ownership token. The migration is not applied by this code change.

Start the API with `UVS_PROCESS_ROLE=api npm run server` and the worker with `UVS_PROCESS_ROLE=worker npm run worker`. Configure the same intended database connection and required server-side settings for both processes. For rollback, stop the dedicated worker before starting the API with `UVS_PROCESS_ROLE=combined`. If rolling code back to a version predating process roles, stop the dedicated worker and restore that version's `BACKGROUND_JOBS_ENABLED=true` configuration; never run both schedulers together.

## Authentication configuration

### One-time initial administrator setup

The public customer registration endpoint cannot assign the admin role. For a new, empty project only, the owner can set a strong random `ADMIN_INITIAL_SETUP_KEY` (at least 32 characters) in the server environment and open `/admin/setup`. The form requires that key plus matching password fields; the server creates the initial admin through Prisma only when no admin exists. Setup attempts are rate-limited, and the endpoint returns unavailable when the key is not configured or does not match. Once any admin exists, the transactional provisioner refuses to create another. Remove the setup key from the server environment after initial setup. This flow does not repair or replace an existing admin.

Authenticated administrators can manage their name and login email at **Settings → Admin Account & Security** after confirming their current password. An email change invalidates active sessions and reset tokens, requiring sign-in again. The password form uses the shared password policy and hash helper, then revokes all sessions and outstanding reset tokens. The database `User.id` is an immutable primary key; the login email is editable, but changing the user ID is not supported.

Authenticated administrators can change their password at **Settings → Admin Account & Security**. The page posts the current password, new password, and confirmation to `/api/auth/admin/change-password`; the server derives the account from the authenticated session, verifies the current password, enforces the shared password policy, and revokes all active sessions and outstanding reset tokens so the administrator must sign in again. It never accepts a user ID or email to select the account.

Customer and administrator sign-in return HS256-signed JWT bearer tokens. Configure `AUTH_JWT_SECRET` with at least 32 random bytes before enabling authentication; generate a value with `node -e "console.log(require('node:crypto').randomBytes(64).toString('hex'))"` and keep it server-side. PostgreSQL stores only each token's SHA-256 hash in `AuthSession`, so authentication checks both the signature and persisted session: logout, password changes, password resets, and account updates can revoke sessions immediately. Tokens expire after seven days. Rotating the signing secret invalidates all existing JWT sessions; configure the same secret on every server instance.

Previously issued opaque session tokens remain usable until their stored session expires or is revoked, supporting deployments that upgrade without forcing an immediate sign-out.

## Product variations

Admin product forms support both simple and variable products. A variable product is a non-purchasable catalog parent; customers must select an active variant combination before adding it to the cart. Variant SKU, price, stock, dimensions, image, and combination are validated by the server, and checkout snapshots the selected variant while reserving its stock conditionally.

The additive Prisma migration `prisma/migrations/20261010100000_product_variations` adds variation attributes and variants, cart variant identity, and order-item snapshots without converting existing simple products or deleting catalog/order data. Before enabling this feature, confirm the configured database is the intended development project and take a usable backup. Generate the Prisma client and review/apply the migration through the project's normal deployment process; this migration has not been applied automatically. Variation generation is limited to 100 combinations per parent. Existing Admin product routes and simple-product checkout remain supported.

## Media uploads

Admin media uploads use Supabase Storage through the server-only media adapter. Create a public-read bucket for storefront media, restrict object writes/deletes to the server's service-role credential, and configure `MEDIA_STORAGE_PROVIDER=supabase`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_MEDIA_BUCKET` in the server environment. Never expose the service-role key through a `VITE_` variable. The server validates file signatures and size; supported formats are JPEG, PNG, WebP, AVIF, MP4, and WebM. The default limits are 10 MiB per image and 100 MiB per video; configured values are capped at 20 MiB and 100 MiB respectively.

The authenticated Admin API exposes `GET /api/admin/media/storage` for provider readiness and `POST /api/admin/media/upload` for raw file bytes (`Content-Type: application/octet-stream`, with `X-Media-Kind: image` or `video`). Uploads return a public URL and storage path; callers should persist the URL through the existing product, category, variant, or hero-slide Admin API. Existing external and site-relative media URLs remain supported.

This API phase does not provide remote object deletion: existing Admin updates can replace or remove media references, while objects remain stored. Physical cleanup is intentionally deferred until the UI phase can prevent deleting assets still referenced by products, variants, categories, hero slides, carts, or order snapshots.

### Store logo

Administrators can upload or remove the storefront logo under **Admin → Settings → Store logo**. Logo files use the same server-side media storage configuration and image-signature/size validation as product images. The stored public URL is saved in the `StoreConfig` table and shown in the storefront header/footer and Admin sidebar; if no logo is configured or the image cannot load, the UVS Prime wordmark is shown instead.

For persistence across redeployments, configure the Supabase Storage settings described above. The development local-storage fallback writes under `public/uploads` and is not durable on hosting platforms with ephemeral filesystems. The `20261010150000_store_config` migration must be reviewed and applied through the normal database deployment process before logo changes can be saved. The logo upload endpoint checks that this table is available before sending a file to storage, avoiding an unreferenced upload when the migration is pending.

The `server/store-brand.test.js` unit tests use an in-memory StoreConfig fixture and do not connect to or write to a database. They do not require `DATABASE_URL` or `.env`. Any future database-backed integration test must use a dedicated, disposable non-production database configured through `TEST_DATABASE_URL`; verify its project and database identity independently, keep it distinct from application `DATABASE_URL` and `DIRECT_URL`, and require an explicit test-only opt-in and production-environment refusal in the test harness before allowing writes. Never point integration tests at a developer, staging, or production database containing user data.

Homepage hero video references use the nullable `HeroSlide.videoUrl` field. The additive migration `prisma/migrations/20261010140000_hero_slide_video` is included but has not been run. To preserve compatibility with the current database/client, hero-video reads and writes are disabled by default. After reviewing and applying the migration through the normal deployment process, regenerate Prisma Client and set `HERO_VIDEO_ENABLED=true`. No upload succeeds until a real Supabase Storage bucket and server credentials are configured and tested.

Customer emails use the shared branded email service in `server/email.js`. It generates responsive UVS Prime HTML and text templates and is wired to supported order lifecycle events. Email mode defaults to mock; no external email is sent outside explicitly enabled production delivery.

- `EMAIL_MODE`: defaults to `mock`; no provider request is made in mock mode or outside production. Set to `smtp` only when intentionally enabling production delivery.
- `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`: Hostinger SMTP settings; use port `465` with implicit TLS. Keep credentials server-side.
- `EMAIL_FROM`: verified sender identity configured for your Hostinger mailbox, for example `UVS Prime <no-reply@example.com>`.
- `PASSWORD_RESET_URL`: frontend password-reset page URL. Reset emails link to the page without a token in the URL and include the one-time reset code in the email body for manual entry.
- `PUBLIC_SITE_URL`: optional public HTTPS site URL used to construct account links in customer order emails.
- `EMAIL_LOGO_URL`: optional HTTPS URL for the email-header logo. The template uses a UVS Prime text wordmark when this is not set.
- `EMAIL_SUPPORT_EMAIL`: optional real support email address shown in the email footer.

For password-reset delivery, `EMAIL_MODE=smtp`, `NODE_ENV=production`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, and `PASSWORD_RESET_URL` must be configured. Otherwise forgot-password returns a generic service-unavailable response and does not issue a reset token. The `/admin/login` page uses a dedicated admin-only reset-request endpoint and administrators must enter their registered email address, not their user ID. Reset codes are single-use, expire after one hour, and are stored only as hashes; email links contain no reset code, and the code is entered manually on the reset page. In development/mock mode, direct email-service calls return a server-side preview result and never contact an SMTP server. Delivery failures are logged server-side without exposing recipients, message content, reset codes, or provider credentials; failed password-reset delivery discards the pending reset token. Do not add provider credentials to frontend `VITE_` variables. Login and authentication rate limits currently use the Express in-memory store; production deployments with multiple API instances should enforce shared limits at the gateway or use a shared rate-limit store.

## WhatsApp notification architecture

Order lifecycle WhatsApp notification templates and dispatch are implemented in `server/whatsapp.js` and `server/whatsapp-templates.js`. `WHATSAPP_MODE` defaults to `mock`; mock mode does not require credentials, makes no external requests, and only logs safe metadata with masked phone numbers. The intended message is returned as a simulated result for internal testing.

The WhatsApp Business Platform and all paid providers are intentionally not connected. The provider configuration variables below are reserved for a future integration and are not used to send messages in this release. Real production messaging requires an approved WhatsApp Business Platform/provider setup. The actual WhatsApp sender/display name is controlled and approved by WhatsApp/Meta, not by this code; message content uses UVS Prime branding but does not guarantee the sender display name.

```env
WHATSAPP_MODE=mock
WHATSAPP_PROVIDER=
WHATSAPP_BUSINESS_NUMBER=
WHATSAPP_ACCESS_TOKEN=
WHATSAPP_VERIFY_TOKEN=
```

## Browser notification inbox

Customer order notifications are stored in the authenticated UVS Prime inbox. `BROWSER_NOTIFICATION_MODE` defaults to `mock`; mock mode is free, makes no external requests, and requires no credentials. The inbox supports unread counts and marking notifications as read. Browser permission is requested only after an explicit user action; permission does not subscribe the browser to push or send OS notifications. No real push messages are sent. A future Web Push/FCM/provider adapter can be added separately using `BROWSER_NOTIFICATION_PROVIDER`; credentials and provider code are intentionally absent.

```env
BROWSER_NOTIFICATION_MODE=mock
BROWSER_NOTIFICATION_PROVIDER=
```

## Local development admin

The one-time setup command creates a separate first admin account in a Development PostgreSQL database. It never promotes or changes an existing account and does not reset the database or apply migrations. It requires `NODE_ENV=development`, and accepts only a loopback IP database URL (`127.0.0.1` or `[::1]`). `DATABASE_URL` and `DIRECT_URL` must identify the same loopback host, port, and database; remote hosts, `localhost`, and connection parameters that can override the database identity are rejected.

The Development API and worker startup paths enforce the same loopback-only rule before constructing a Prisma client whenever a Development database URL is configured.

The Supabase project `UVSPRIME`, reference `awsmydslvxuujzetlptc`, is Production and must never be used for Development Admin provisioning, recovery, or account updates. There is currently no independently verified remote Development Supabase project approved. `ADMIN_SETUP_SUPABASE_PROJECT_REF` does not permit remote provisioning.

```powershell
$env:NODE_ENV = "development"
$secure = Read-Host "New admin password" -AsSecureString
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
$setupExitCode = 1
try {
  $env:ADMIN_SETUP_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  npm run admin:setup
  $setupExitCode = $LASTEXITCODE
} finally {
  Remove-Item Env:ADMIN_SETUP_PASSWORD -ErrorAction SilentlyContinue
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
  $secure.Dispose()
}
if ($setupExitCode -ne 0) { throw "Admin setup failed with exit code $setupExitCode." }
```

Before making a database connection, the command displays the database name and asks you to type it to confirm the local target. It then prompts for the admin name and email. The password is entered without echo by PowerShell, supplied only to the setup process, hashed with the same bcrypt cost and password rules used by customer authentication, and never printed.

The command creates an account only when there is no existing admin. It is safe to rerun: if an admin already exists, it reports that fact without changing accounts or passwords. If the requested email belongs to an existing customer, setup stops without promoting or modifying that account. Public signup and customer profile APIs do not accept a role field. Sign in using the existing customer login with the new admin credentials, then open `/admin`; admin APIs independently verify the persisted `admin` role. The admin identity endpoint is `GET /api/admin/me`.

The Development setup page is `/admin/setup-development`. Its `POST /api/auth/admin-setup-development` endpoint additionally requires a server-only `ADMIN_INITIAL_SETUP_KEY` of at least 32 characters, `NODE_ENV=development`, matching loopback runtime/direct PostgreSQL targets, and typed database-name confirmation. The Preview-only `/admin/setup` and `/api/auth/admin-setup` flow remains separate. Enter the setup key manually into the password-masked field; it is not embedded in frontend code or returned by the API. Remove the key from the backend environment and restart the backend after setup.

### Recover access to an existing development admin

Use this only if you are independently authorized to administer the UVS Prime application. Supabase dashboard access alone is not proof that the existing application admin belongs to you. Verify authority using trusted project/business records or the responsible application owner. If that authorization is uncertain, stop and do not reset credentials.

The recovery command never creates a user or changes a role. Its default mode is a read-only dry run. It requires `NODE_ENV=development`, matching loopback `DATABASE_URL` and `DIRECT_URL`, an owner-authorization attestation, and typed confirmation of the database name before it constructs Prisma. It refuses all remote targets, including the Production Supabase project and the approved Preview Staging project.

Run the dry run from the project directory in PowerShell. It reports only whether exactly one admin exists and performs no writes:

```powershell
$previousNodeEnv = $env:NODE_ENV
try {
  $env:NODE_ENV = "development"
  npm run admin:recover
  if ($LASTEXITCODE -ne 0) { throw "Admin recovery dry run failed." }
} finally {
  if ($null -eq $previousNodeEnv) { Remove-Item Env:NODE_ENV -ErrorAction SilentlyContinue } else { $env:NODE_ENV = $previousNodeEnv }
}
```

Before applying recovery, ensure you have a recoverable backup of the local Development database. If authorization is uncertain, do not apply recovery. The local mocked tests can be run without a database using `node --test server/admin-recovery.test.js`.

To request the write operation, use this separate PowerShell block. It prompts for the replacement password without echoing it and passes it only through the current process environment. The script repeats the exact-one-admin check and requires a separate typed apply confirmation before changing anything:

```powershell
$previousNodeEnv = $env:NODE_ENV
$previousRecoveryPassword = $env:ADMIN_RECOVERY_PASSWORD
$secure = Read-Host "New admin password" -AsSecureString
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
$recoveryExitCode = 1
try {
  $env:NODE_ENV = "development"
  $env:ADMIN_RECOVERY_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  npm run admin:recover -- --apply
  $recoveryExitCode = $LASTEXITCODE
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
  $secure.Dispose()
  if ($null -eq $previousRecoveryPassword) { Remove-Item Env:ADMIN_RECOVERY_PASSWORD -ErrorAction SilentlyContinue } else { $env:ADMIN_RECOVERY_PASSWORD = $previousRecoveryPassword }
  if ($null -eq $previousNodeEnv) { Remove-Item Env:NODE_ENV -ErrorAction SilentlyContinue } else { $env:NODE_ENV = $previousNodeEnv }
}
if ($recoveryExitCode -ne 0) { throw "Admin recovery failed with exit code $recoveryExitCode." }
```

The apply path rechecks that exactly one admin exists inside a serializable transaction, updates only that user's password hash using the existing bcrypt helper and password policy, revokes that user's active sessions, and consumes that user's outstanding password-reset tokens. It does not read or print the admin email, name, password hash, reset tokens, or environment values; does not create users or change roles; and requires no schema changes. The tool does not recover or reveal the admin email.

### Update an existing development admin account

Use this only if you are independently authorized to administer the application and have confirmed the target is a local Development database. Remote targets are rejected. Confirm a usable local backup before applying changes.

The update command never creates an account or changes a role. It reuses the local-only recovery target validation: `NODE_ENV=development` and matching loopback `DATABASE_URL` and `DIRECT_URL` are required. It requires an explicit owner authorization confirmation and typed database and verified admin user-ID confirmations before constructing Prisma. Set `ADMIN_ACCOUNT_UPDATE_USER_ID`, `ADMIN_ACCOUNT_UPDATE_NAME`, and `ADMIN_ACCOUNT_UPDATE_EMAIL` in the current PowerShell session after verifying the target admin ID and replacement details. The replacement email must not already belong to any account (checked case-insensitively).

After setting those variables and independently verifying the environment and backup, enter the new password through the hidden PowerShell prompt:

```powershell
$secure = Read-Host "New admin password" -AsSecureString
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
  $env:ADMIN_ACCOUNT_UPDATE_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
  npm run admin:update-account
} finally {
  Remove-Item Env:ADMIN_ACCOUNT_UPDATE_PASSWORD -ErrorAction SilentlyContinue
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
  $secure.Dispose()
}
```

The command validates the existing password policy, hashes with the shared bcrypt helper, and atomically updates only the selected admin's name, email, and password hash. It also revokes that admin's active sessions and consumes outstanding reset tokens. Do not run it until authorization, target environment, and backup are independently confirmed.

## Payment and shipping development modes

Local development must explicitly set `PAYMENT_MODE=mock` and `SHIPPING_MODE=mock`. Mock payments are available only with an explicitly recognized `NODE_ENV=development`, `test`, or `staging`; a missing or unrecognized runtime or payment mode disables online payments. Mock mode never contacts Razorpay or Shiprocket and does not need their credentials. Mock payments and shipments are disabled in production, so a live deployment must explicitly select and configure the real provider modes. Online checkout creates a server-side payment attempt; the development checkout can simulate a successful, failed, cancelled, malformed, or invalid-signature result. Only a verified server-generated result can change payment state. COD remains available independently.

Mock shipping calculates rates from the configured `ShippingConfig`, simulates serviceability and courier assignment, creates an AWB, and stores tracking events for the order owner. To test a non-serviceable PIN code, set `MOCK_SHIPPING_UNSERVICEABLE_PINCODES` to a comma-separated list of six-digit PIN codes. Authenticated mock-only routes support shipment status simulation and retry.

Real provider requests are opt-in and are made only after explicitly setting `PAYMENT_MODE=razorpay` or `SHIPPING_MODE=shiprocket`. Razorpay also requires `RAZORPAY_ENV=test` outside production or `RAZORPAY_ENV=live` in production, an explicitly confirmed `RAZORPAY_CAPTURE_MODE=automatic|manual`, plus the matching `RAZORPAY_TEST_KEY_ID`, `RAZORPAY_TEST_KEY_SECRET`, and `RAZORPAY_TEST_WEBHOOK_SECRET` or `RAZORPAY_LIVE_KEY_ID`, `RAZORPAY_LIVE_KEY_SECRET`, and `RAZORPAY_LIVE_WEBHOOK_SECRET`. The application rejects legacy generic Razorpay credentials and mixed Test/Live credential sets. Migrate deployment configuration to the explicit variables before releasing this configuration change; until then online payments are unavailable. Shiprocket requires either `SHIPROCKET_TOKEN` or `SHIPROCKET_EMAIL` and `SHIPROCKET_PASSWORD`, along with pickup-location configuration for shipment creation. Keep all provider credentials server-side; never use a `VITE_` prefix for them.

### Razorpay payment lifecycle safeguards

Local development and staging must use a dedicated non-production PostgreSQL database and Razorpay Test credentials. Production must use a separate production database, credentials, webhook endpoint, and Razorpay Live credentials. Do not share payment tables between these environments and do not point either deployment at an unrelated Hostinger database. The selected environment is also stored on newly created payment attempts and verified webhook events. Legacy payment attempts and events remain unclassified; they are not automatically reused or reconciled. The migration adds an initially unconfigured `PaymentDataEnvironment` marker. Payment creation, callback verification, webhook processing, and webhook reprocessing fail closed until an authorized database operator independently verifies the database identity and provisions that marker as `test` or `live` for the correct isolated database.

Checkout options hide Razorpay until the stored marker matches the selected provider environment, and order creation checks the marker before reserving stock, consuming a coupon, or clearing the cart. Only after an authorized operator independently verifies the exact isolated database and separately approves the marker write should the guarded Test Mode verification command be used: `npm run payments:verify-test-db`. It requires typed project/database confirmations where available and refuses to overwrite a marker for another environment. Do not run it against an unverified or production database.

Payment attempts are persisted before the Razorpay order request. If the provider request times out or returns an ambiguous response, the operation stays unresolved and automatic retry is blocked. If Razorpay returns a known order ID but the transaction saving it fails, UVS Prime makes one guarded database-only recovery write to attach that ID and mark the attempt unknown; this does not retry the Razorpay request. If that recovery write also fails, the attempt remains unresolved and requires manual reconciliation. No provider idempotency, lookup, or duplicate-capture guarantee is assumed. Confirm those behaviors with Razorpay before enabling provider-connected integration tests. UVS Prime does not call a payment-capture API; Option A relies on Razorpay account-side automatic capture, which must be independently verified in Test Mode before staging checkout. An authorized-but-not-captured payment remains unpaid and unfulfilled until matching captured evidence is verified. Captured provider evidence must match the requested payment ID, provider order ID, exact amount, INR currency, and captured status.

Signed webhook requests are stored with a digest and minimized payment evidence rather than the raw payload. Identical event deliveries are deduplicated; a reused event ID with a different digest is quarantined. Events without an exact provider-order-ID match remain in the reconciliation queue. Reprocessing is restricted to administrators granted the `paymentReconciliationEnabled` permission and only retries that exact match; it never assigns payments by amount, customer, or timing. This permission defaults off and must be granted through an audited owner-approved process after the unapplied payment lifecycle migration is reviewed.

Payment follow-up actions use a durable outbox and are retried after failures. These actions are at-least-once: an external email or messaging provider may have accepted a notification before a network failure is observed, so notification duplication remains possible until downstream idempotency is established. Shipment creation continues to use the existing order shipment claim and provider behavior.

The Prisma model and migration `prisma/migrations/20261101130000_payment_lifecycle_durability` are code artifacts only and have not been applied. Review Prisma relations, PostgreSQL uniqueness and locking behavior, and legacy-row handling; rehearse the migration against disposable isolated data; and separately approve migration execution. Never use a production or customer-data database for tests or migration rehearsal.

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and Oxlint's TypeScript related rules in your project.
