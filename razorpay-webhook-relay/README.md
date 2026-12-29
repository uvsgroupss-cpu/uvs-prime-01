# UVS Prime Razorpay Test Webhook Relay

This is a dedicated, single-endpoint Vercel project intended only for Razorpay **Test Mode** webhook ingress. Project `uvs-razorpay-webhook-relay` (`prj_KiocSeshqEJvR2EZTyRS6eJWW6BH`) has been created in the existing Vercel account. UVS Preview now trusts only this project's Preview deployment for Preview-to-Preview calls; UVS Preview SSO remains enabled.

The relay verifies Razorpay's HMAC against the exact original request bytes, then forwards those same bytes, signature, and event ID to the fixed Preview endpoint. It obtains a short-lived Vercel OIDC token at request time and sends it using `x-vercel-trusted-oidc-idp-token`. The Preview application verifies the signature again and remains responsible for durable event-ID/digest idempotency and changed-payload quarantine.

## Local checks

From this directory, run `npm test`. The tests use synthetic secrets/tokens and mocked network calls; they do not contact Razorpay, Vercel, or Supabase.

## Owner configuration required before any deployment

No relay environment variables, deployments, or Razorpay webhook settings have been added. Remaining configuration:

1. **Resolve public Preview ingress.** The relay project's default Vercel Authentication currently protects all non-custom-domain deployment URLs. The Dashboard offered Standard Protection or All Deployments; it did not offer a Preview-only public scope. Razorpay cannot provide Vercel OIDC, so the Test webhook cannot reach the protected `.vercel.app` Preview endpoint. Do not disable project protection, add a protection exception or bypass token, or weaken UVS Preview SSO. Obtain an owner-approved Vercel-supported ingress option that exposes only relay Preview while retaining Production protection; otherwise stop. The Preview deployment must also not run in Production.
2. Add only `RAZORPAY_ENV=test` and `RAZORPAY_TEST_WEBHOOK_SECRET` to the relay project's **Preview** environment. Enter the existing matching UVS Preview Test webhook secret through a secure method without displaying, logging, or persisting it locally. Do not add API credentials or configure Production variables.
3. The UVS Preview project's **Deployment Protection > Trusted Sources** now contains only this relay project's **Preview → Preview** rule. The existing UVS Preview SSO remains enabled; no relay Production or Development rule was added.
4. Once safe ingress is established and a Preview deployment exists, configure Razorpay **Test Mode** webhook URL `https://<relay-preview-deployment>.vercel.app/api/razorpay-webhook` with `payment.authorized`, `payment.captured`, `payment.failed`, and `order.paid`. Keep Live webhook configuration untouched. Do not put credentials, secrets, signatures, or Vercel bypass tokens in the URL.
5. After deployment and webhook configuration are separately verified, test signed delivery, invalid-signature rejection, backend idempotency, and changed-payload quarantine. Do not use Production/Live resources.

The relay destination is fixed in code as `https://uvs-prime-preview-git-preview-razorpay-test-infinity-bot.vercel.app/api/webhooks/razorpay`; it cannot be overridden by environment configuration. Confirm that this domain still resolves to the approved Preview project before enabling delivery. If it does not, stop and request a code review rather than pointing the relay at another URL.

The project exists and the Preview-to-Preview Trusted Source is configured. Until safe public Preview ingress is available, the relay is **not deployed**, environment variables and Razorpay webhook settings are **not configured**, and webhook delivery is **not verified**.
