# UVS Prime staging handoff

## Local rehearsal

Run `npm run check:staging` from the project root on Node 24.2+ or the current development Node 26 runtime. It uses synthetic settings from `docs/staging-preview.example`, checks the migration sequence, and builds the storefront in a unique temporary folder. Keep that fixture synthetic. The check performs no deployment, database migration or provider call. The storefront output alone cannot serve API routes.

## Before deploying

1. Rotate the previously exposed Razorpay Test credentials. Keep secrets in private account settings. Generate separate random signing and authentication secrets of at least 32 bytes each.
2. Confirm control of the Supabase project identified by STAGING_PROJECT_REFERENCE in server/database-target.js. Compare its project reference to the dashboard. Stop if they differ. Verify backup recovery, migration history and checksums including StoreConfig, and the primary PaymentDataEnvironment marker (test). The old handoff covers 40 migrations. Confirm which of the 42 are applied before approving any remote writes. Never run the local migration command against staging.
3. Reserve a stable HTTPS Preview address. Scope variables to the trusted staging branch in Vercel Preview. Vercel supplies VERCEL_ENV. Verify NODE_ENV resolves to production. Use the example as a field list. Replace both site origins, JWT secret, database connection, staging storage bucket and service key, Razorpay Test credentials and webhook secret. Use the staging pooler connection for DATABASE_URL. Keep DIRECT_URL for approved migration operations only. Only VITE_API_URL=/api belongs in client configuration.
4. Deploy the full application root with vercel.json as a Preview. Keep the worker disabled, production credentials absent and the site protected. Confirm /api/health and the store load. Preview uses production runtime rules, which disable mock shipping. Enable Manual Courier in Admin for prepaid checkout, or configure Shiprocket and verify serviceability. Manual Courier does not support COD. Mock email simulates delivery. Shiprocket and SMTP can wait for this prepaid rehearsal.

## Test payment callback

Allow Razorpay to reach only the signed webhook endpoint through the hosting protection layer. Verify an unsigned POST reaches the application and is rejected. Do not disable protection for the entire storefront. Use the stable Preview origin followed by `/api/webhooks/razorpay`. In Razorpay Test mode use the matching independent webhook secret and automatic capture. Select payment.authorized, payment.captured, payment.failed and order.paid.

Use a synthetic customer and test payment. Verify the provider delivery log and Admin Payments agree after closing checkout before the browser callback. Verify a failed payment separately. Check for duplicate stock changes and follow-ups. Review the queue before enabling any worker. Keep live payments disabled throughout.
