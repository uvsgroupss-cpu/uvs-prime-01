# UVS Prime Transactional Email Staging Verification Checklist

**Created:** 2026-11-11  
**Scope:** Order confirmation, payment success, payment failure, order cancellation, refund, and password reset.

This is a manual verification plan, not evidence that staging or any mail client has passed. Do not mark an item Pass until its steps have been performed and evidence captured. A missing result remains **Not tested**.

## Status and execution rules

- Status values: **Pass**, **Fail**, **Not tested**. Initial status for each staging/client check below is **Not tested**.
- The local preview is synthetic and embeds local image data. It cannot verify deployed HTTPS URLs, email delivery, URL destinations, or real mail-client rendering.
- Run staging checks only after the staging owner approves the test window, confirms safe staging email configuration, and provides dedicated test inboxes. Use synthetic orders/customers and test-only payment states. Never use real customer data or send to customer addresses.
- Keep `EMAIL_MODE=mock` for normal staging customer email. Actual test delivery is permitted only through `npm run email:staging-test -- <template> <allowlisted-recipient>` with `NODE_ENV=staging`, `EMAIL_TEST_MODE=true`, a separate staging Resend credential, an exact recipient allowlist, and the exact approved asset URL list. Test mode is disabled by default and must never be enabled in production.
- The one-shot command accepts only the six fixed templates (`order-confirmation`, `payment-success`, `payment-failure`, `order-cancellation`, `refund`, `password-reset`) and synthetic fixtures; the password-reset message uses a dummy code. Never pass order/customer data to the command. Do not broaden recipient or asset allowlists during a test run.
- Do not use production credentials or modify production settings. Do not include access tokens, reset codes, full personal data, or sensitive query values in screenshots, logs, or tickets. Redact inbox addresses and order details as appropriate.
- Use approved staging HTTPS endpoints only. Do not bypass certificate warnings or use HTTP. Do not infer success from the generated preview.
- For password reset, use an account dedicated to staging. Treat the delivered one-time reset code as sensitive and redact it from all evidence.
- If an item fails, record client/version, viewport, template, exact reproduction steps, expected and actual behavior, a redacted screenshot, and a sanitized message-source excerpt where useful. Stop using a failing or unsafe staging route until triaged.

## Test matrix and evidence record

Record one row for each template/client/viewport combination actually tested. Do not fill untested combinations by inference.

| Template | Client and version | Device/OS | Viewport | Images enabled/blocked | Status | Evidence reference / issue |
|---|---|---|---:|---|---|---|
|  |  |  |  |  | Not tested |  |

Suggested supported-client matrix:

| Client | Required coverage |
|---|---|
| Gmail web | Current supported desktop browser; wide and narrow browser widths |
| Gmail mobile | Gmail app on at least one current iOS device and one current Android device, if available |
| Outlook web / new Outlook | Current supported browser; wide and narrow widths |
| Outlook desktop classic | Current supported Windows desktop Outlook; test CTA and table rendering carefully |
| Outlook mobile | Outlook app on at least one current iOS device and one current Android device, if available |

Record exact app/browser and OS versions. If a client/device is unavailable, leave that row **Not tested** and state the limitation.

## A. Local preview verification

These are checks of the local synthetic preview only. Existing Chromium checks in the [email client compatibility audit](./email-client-compatibility-audit.md) are recorded separately from future staging verification.

| ID | What to verify | Exact manual steps | Expected result | Status | Evidence to capture | Staging HTTPS required? |
|---|---|---|---|---|---|---|
| L1 | Six preview variants exist | Open [`email-previews/index.html`](../email-previews/index.html); select each template from the Template control. | Order confirmation, payment success, payment failure, order cancellation, refund, and password reset each render. | Pass — previously verified in local preview | Preview file path and screenshot of each selected variant. | No |
| L2 | Local responsive widths and overflow | For each template, select 320, 360, 375, 390, 430, 768, 1024, and 1440 px. Inspect the complete content, including footer, and use browser DevTools to compare body/document `scrollWidth` with `clientWidth`. | No horizontal overflow; content, tables, totals, and actions stay inside the viewport. | Pass — 48/48 Chromium cases previously verified; not a Gmail/Outlook result | Date, browser version, viewport measurements, and screenshots for narrowest and widest widths. | No |
| L3 | Local logo and sample images | Select order confirmation, then inspect all six templates. Check the logo and sample product photos in the browser. | Original logo and embedded sample images render; missing-image fixture retains its neutral background and text details. This does not establish remote staging asset availability. | Pass — previously verified in local Chromium preview | Preview screenshots; note that assets are embedded data URIs. | No |
| L4 | Long synthetic strings | Inspect the preview order ID, product name and payment reference; inspect the long reset-code fixture. Repeat at 320 px. | Strings wrap without clipping or horizontal overflow. | Pass — included in previous local preview check; verify again when collecting a new baseline | Narrow-width screenshots and measured body/card widths. | No |

## B. Staging HTTPS checks — assets, content, and link safety

Use the approved staging version of each email and synthetic test order. Where one template does not contain a field (for example, payment reference in failure/cancellation/refund), record **Not applicable** in the evidence notes; do not mark the entire message as failed for absent optional data.

| ID | What to verify | Exact manual test steps | Expected result | Status | Evidence to capture | Staging HTTPS required? |
|---|---|---|---|---|---|---|
| S1 | Original logo over HTTPS and correct proportions | In each of the six delivered staging test messages, load images. Open/copy the logo image URL from message source or image properties without sharing secrets; verify its scheme is `https:` and host is the approved staging/public asset host. Compare its visible width/height ratio with the original asset and inspect at narrow and wide widths. | Original UVS Prime image loads, remains proportional and responsive, is not replaced by a text logo, and has no broken-image indicator. | Not tested | Redacted image URL showing scheme and approved host only; screenshots at narrow and wide viewports; note visible dimensions. | Yes |
| S2 | Correct product image belongs to each order item | For order confirmation, payment success, payment failure, cancellation, and refund where items are included: create/use an approved synthetic staging order with at least two distinct products and known image snapshots. Compare each rendered photo against that test order's item data. | Each item has its own correct image; no unrelated/sample image is shown as a customer's order item. | Not tested | Synthetic order fixture identifier (non-sensitive), item-to-image comparison notes, redacted screenshots. | Yes |
| S3 | Product image HTTPS, availability, and proportional fit | Inspect rendered image source for each displayed product. Confirm HTTPS and approved public host; open images only in the approved staging test. Check desktop and narrow mobile widths. | Every available image loads over HTTPS, preserves proportions, and fits without pushing the content wider. | Not tested | Redacted URL host/scheme; client and viewport; screenshots and any failed image response details with identifiers removed. | Yes |
| S4 | Missing/unavailable product image fallback | In a dedicated staging fixture, use an item with no image and, if safely supported, a controlled unavailable image URL. Do not alter production data. | A neutral placeholder area appears; product name, quantity, and prices remain readable; no broken-image icon or layout break displaces adjacent content. | Not tested | Fixture description, screenshot with images enabled, and whether the unavailable-image case was actually exercised. | Yes |
| S5 | Logo and product image blocked | In a dedicated test client, block remote images or use the client's “download pictures” disabled mode. Open each applicable template. | Order/account text remains readable; image alt text or neutral image area is understandable; layout does not collapse or overflow. | Not tested | Client setting used, screenshot with images blocked, and template name. | Yes |
| S6 | HTTPS application/action URLs | Inspect the action link target for each template from the received message (without activating it first). Check host and scheme against the approved staging allowlist. For password reset, verify the reset action is HTTPS and does not contain the one-time code/token in the URL query or fragment. | Every applicable web link uses an approved HTTPS host; no localhost, internal hostname, HTTP URL, credential, reset code, or token is present. The support link may be `mailto:`. | Not tested | Redacted host/scheme and path category; remove query values, tokens, recipient data, and reset codes. | Yes |
| S7 | Action destinations and link behavior | From each message, activate the main CTA using the dedicated staging account/session. For payment failure, verify the CTA reaches the supported account/payment-options destination. For reset, confirm the intended reset page opens over HTTPS. Do not complete a real payment or reset another user's account. | Each link opens the expected staging page; no unsupported retry behavior is promised; navigation does not leak reset codes or sensitive values. | Not tested | Destination host/path category, client, and screenshot after redacting identifiers and query values. | Yes |

## C. Staging responsive layout and content checks

Repeat viewport checks for **all six templates**. On a physical phone, record device/model and browser/app; a desktop browser resized to a mobile width does not replace physical-device testing.

| ID | What to verify | Exact manual test steps | Expected result | Status | Evidence to capture | Staging HTTPS required? |
|---|---|---|---|---|---|---|
| R1 | Narrow mobile layout | In staging webmail on a desktop browser, inspect each template at 320, 360, 375, 390, and 430 CSS px. Then inspect in Gmail and Outlook mobile apps on available devices. Scroll vertically through header, item list, totals, button, and footer. | No sideways scrolling, clipped content, overlapping text, or cropped action. | Not tested | Per-template width and client matrix rows; screenshots at 320px and on physical phones. | Yes |
| R2 | Tablet and desktop layout | Inspect each template at 768px and at representative desktop widths (1024px and 1440px or the actual target device width). | Card remains centered/readable; no excessive fixed-width table, clipping, horizontal scroll, or loss of hierarchy. | Not tested | Per-template viewport dimensions and screenshots. | Yes |
| R3 | Long order IDs and payment references | Use a synthetic staging fixture with a long order ID and, for payment success, a long non-sensitive test reference. Inspect order confirmation and payment success at 320px and in every client type. | IDs/references wrap or otherwise remain fully readable without widening the message or overlapping labels/values. | Not tested | Fixture description, client/version, narrow screenshots, overflow observation. | Yes |
| R4 | Long product names and email addresses | Use synthetic long product names (including a long unbroken segment) and a long staging test recipient/support address where safe. Inspect order-related templates and footer in narrow widths and images-blocked mode. | Text wraps safely; values do not escape the card, overlap columns, or cause horizontal scrolling. | Not tested | Redacted fixture values or length description, client/version, screenshots. | Yes |
| R5 | Long password-reset code | Use a dedicated staging reset request and inspect the received reset email at 320px and in each mail-client category. Never paste the code into evidence or tickets. | Code remains fully readable/copyable in the email body, with wrapping or safe line breaks; no horizontal overflow; code is absent from the action URL. | Not tested | Redacted screenshot showing layout only; record URL query/fragment check as pass/fail without recording the code. | Yes |
| R6 | Tables and totals alignment | In order confirmation and payment success, compare item quantities, unit/line amounts, subtotal, taxable value, GST, discount, shipping, and total with the synthetic order fixture. Inspect failure, cancellation, and refund for their applicable details. | Labels and amounts remain associated, readable, and unclipped; values match the fixture and persisted test state. | Not tested | Redacted source fixture summary and screenshots showing complete totals. | Yes |
| R7 | Button visibility and tap/click area | At 320px and desktop width, inspect each message's main CTA in Gmail web/mobile, Outlook web/desktop/mobile. Click/tap once using only the dedicated staging account. Check that the full visible button area is interactive. | Button text is legible, background/contrast is acceptable, click/tap target is usable, and destination is the expected HTTPS staging route. | Not tested | Client/version, viewport, screenshot, and destination host/path category. | Yes |

## D. Mail-client verification matrix

Run all six templates in each available client. For each client, perform checks D1–D5 at the narrowest and representative desktop width, then add all remaining width rows to the test matrix where the client supports resizing.

| ID | What to verify | Exact manual test steps | Expected result | Status | Evidence to capture | Staging HTTPS required? |
|---|---|---|---|---|---|---|
| D1 | Gmail web | Open each dedicated staging test message in Gmail web. Inspect normal and narrow browser widths, all content, images, CTA, and links. | No visual breakage; all message content remains readable and action links behave as expected. | Not tested | Gmail/browser versions, per-template screenshots, matrix rows. | Yes |
| D2 | Gmail mobile | Open each dedicated staging message in Gmail app on available iOS and Android devices. Inspect at device width, scroll the full message, test image display and CTA. | No horizontal scrolling or clipped content; images and links behave safely. | Not tested | App/OS/device versions, per-template screenshots and matrix rows. | Yes |
| D3 | Outlook web / new Outlook | Open each dedicated staging message in the current Outlook web/new Outlook client. Inspect normal/narrow widths, blocked images, tables, totals, and CTA. | Content remains intact; action, links, and images behave safely. | Not tested | Client/browser versions, per-template screenshots and matrix rows. | Yes |
| D4 | Outlook desktop classic | Open each message in the installed classic desktop Outlook version. Inspect table width, logo dimensions, image format, wrapping, totals, background colors, CTA styling and click area. | No card expansion, clipped/overlapping strings, broken images, or nonfunctional button. Record any CSS difference, especially media-query, `max-width`, wrapping, and anchor-padding behavior. | Not tested | Outlook build/version, Windows version, screenshots, source excerpt if needed, matrix rows. | Yes |
| D5 | Outlook mobile | Open each message in the Outlook mobile app on available iOS and Android devices. Inspect full message, image behavior, CTA, and narrow layout. | No horizontal scrolling, clipping, or broken links; content stays readable with images on or blocked. | Not tested | App/OS/device versions, per-template screenshots and matrix rows. | Yes |

## E. Per-template content and state checks

The status applies to the actual staging test, not to code inspection or a local preview.

| Template | What to verify and exact manual steps | Expected result | Status | Evidence to capture | Staging HTTPS required? |
|---|---|---|---|---|---|
| Order confirmation | Place/use an approved synthetic staging order with multiple distinct items. Compare customer greeting, order number/date, item names/images/quantities/prices, subtotal, shipping, discount, available taxable value/GST, total, and order-view action against the staging fixture. | All fields match that synthetic order; missing optional values are handled cleanly; no data from another order/customer appears. | Not tested | Redacted fixture comparison, screenshot in at least one Gmail and one Outlook client, and matrix rows. | Yes |
| Payment success | Use an approved test-mode payment flow or a staging fixture that records a successful payment. Compare paid status, order ID, payment amount, and available payment reference to the test record. | Email is clearly successful only for the recorded paid state; amount/reference are correct; no secret credentials or unrelated payment data appears. | Not tested | Redacted test record comparison, screenshot, and client/version. | Yes |
| Payment failure | Use a test-mode failed/cancelled payment or approved fixture. Compare state and order details; activate the CTA only with the staging test account and verify the supported account/payment-options route. | Message clearly says payment could not be completed; it does not claim success or offer an unsupported direct payment retry. | Not tested | Redacted test state, screenshot, destination host/path category, and client/version. | Yes |
| Order cancellation | Use an approved staging order with persisted cancelled status. Compare order ID, item information, and any payment/refund wording to the actual test state. | Cancellation is reported only for the cancelled test order; refund completion/amount is not claimed unless supported by the recorded state. | Not tested | Redacted state comparison and screenshot. | Yes |
| Refund | Use an approved staging test record with the recorded refunded status and any supported reference/amount. Compare all shown fields to that record. | Copy does not claim an unsupported refund amount, completion time, or reference; any displayed value matches the test record. | Not tested | Redacted state comparison and screenshot. | Yes |
| Password reset | Request reset only for a dedicated staging account. Inspect sender/content/expiry and reset action; verify code is in the message body and absent from URL query/fragment. Use the code only in the dedicated staging reset page, then verify expiry/one-time behavior according to the implemented flow. | Reset link uses HTTPS; code is not leaked in URL or evidence; code is usable only under the existing reset policy; message does not expose internal diagnostics. | Not tested | Redacted content/URL inspection, screenshot with code obscured, and result of the dedicated test-account flow. | Yes |

## F. Security, privacy, and final sign-off

| ID | What to verify | Exact manual test steps | Expected result | Status | Evidence to capture | Staging HTTPS required? |
|---|---|---|---|---|---|---|
| C1 | Customer/order data correctness and isolation | Compare each message only to its synthetic staging order and dedicated test account. Inspect all six templates for unexpected recipient, address, order, or item data. | Recipient and message data correspond only to the fixture; no cross-order/customer data is present. | Not tested | Redacted comparison and issue reference if mismatch occurs. | Yes |
| C2 | Secrets and internal diagnostics absent | Inspect rendered messages and sanitized message source for API keys, passwords, reset tokens in URLs, database/provider errors, internal hostnames, stack traces, debug output, or private image query values. | No secrets, internal URLs, stack traces, debug details, credentials, or unintended sensitive values appear. Reset code may appear only in its intended body location and is redacted from evidence. | Not tested | Redacted source excerpts and checklist result; never attach raw sensitive content. | Yes |
| C3 | Link scheme and host allowlist | Inspect every web link in each template, including logo/image sources, action links, tracking link if applicable, and reset link. Compare host to the approved staging allowlist. | Web links/assets use HTTPS and approved hosts. Support contact may use `mailto:`. No localhost, private-network, unapproved, or production destination appears. | Not tested | Scheme and hostname only, with query/fragment removed. | Yes |
| C4 | Images-blocked readability and privacy | Repeat each template with remote images disabled. Check alt text, textual order details, neutral fallback, and whether image URLs expose signed/query credentials. | Email remains understandable without images; URLs contain no credential/query secret; no content is falsely represented by a placeholder image. | Not tested | Redacted screenshots and scheme/host-only URL notes. | Yes |
| C5 | Sign-off and unresolved defects | Review all recorded matrix rows. Confirm each required client/viewport is either Pass or explicitly Not tested with a reason; link all failures to tracked issues. | No item is represented as tested without evidence. Known failures have owners and remediation/retest plans. Launch approval is separate and belongs to the staging/production owner. | Not tested | Completed checklist, evidence index, issue references, approver/date. | Yes |

## Previously observed local results (not staging sign-off)

The [email client compatibility audit](./email-client-compatibility-audit.md) records that the local Chromium preview passed 48 template/viewport combinations (six templates × eight widths, including 1024px and 1440px), with no measured horizontal overflow. Images were embedded local data URIs. The focused email tests passed **29 tests**, and Oxlint passed. None of those results verifies real HTTPS assets, actual message delivery, Gmail, Outlook, image proxying/blocking behavior, or production configuration.

## Completion criteria

Do not treat staging email verification as complete until:

1. All six template rows in section E have been checked against dedicated synthetic staging data.
2. Applicable rows in sections B, C, D, and F have results for the required client/device matrix, or are explicitly documented as Not tested with an owner-approved limitation.
3. There are no unresolved critical content, privacy, HTTPS, link, or layout failures.
4. The evidence is stored in an approved restricted location with reset codes, credentials, full customer details, and sensitive query values removed.
5. The staging owner records final approval and any explicitly accepted client/device coverage gaps.

This checklist does not authorize live email sends, production tests, or any production configuration changes.
