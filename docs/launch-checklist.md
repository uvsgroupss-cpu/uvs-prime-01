# UVS Prime launch checklist

Run `npm run check:launch` against the intended production API environment. For Vercel Cron use `npm run check:launch -- --cron`. Exit code 1 identifies missing or incompatible settings by name. The command reads settings locally. A passing check still requires the operational tests below.

## Local validation

- Keep real COD capped at ₹3,000 including shipping and COD fees. Check that totals above the cap explain the limit and offer online payment. The higher simulated limit applies only to explicitly enabled development and test environments.
- Keep development, Razorpay Test and production credentials separate. Replace any previously shared Test credentials in the provider dashboard and your private server configuration. Keep API and webhook secrets out of frontend variables, screenshots and chat.
- Start one scheduler. Before running a general worker against existing orders, compare expired reservations with gateway payment records. Investigate uncertain attempts in Admin Payments. For uncertain email or shipment outcomes, check provider history before retrying to prevent duplicates.
- Verify the database backup by restoring to a fresh isolated target. Compare order, payment, stock movement and notification counts, then test a second worker cycle for duplicate stock releases. Document the restore time and who has access to the backup.

## Provider checks

1. Configure a public HTTPS endpoint ending in `/api/webhooks/razorpay` for Razorpay Test Mode. Configure a matching webhook secret and subscribe to `payment.authorized`, `payment.captured`, `payment.failed` and `order.paid`. Use a fresh test order. Verify the provider's delivery log, the stored webhook event and the order status. Authorization alone must leave the order unpaid. Confirm that capture queues one shipment and one payment confirmation. Keep the live database and live keys separate.
2. Configure Shiprocket API credentials, pickup location and pickup PIN in staging. Configure the matching token for `/api/webhooks/shiprocket`. Check prepaid and COD serviceability separately for the same PIN. Check one unsupported PIN and one eligible cart with a final total within ₹3,000. Booking a shipment, testing COD collection and verifying settlement each require separate operational confirmation.
3. Set the HTTPS storefront and password reset URLs. Configure the sender and SMTP account in the server environment. Port 465 starts with TLS. Port 587 requires STARTTLS. Check a designated test inbox for an order confirmation, cancellation and password reset. Verify the reset code works once and the logo loads.
4. Deploy one continuously running worker or configure the authenticated cron route. Verify at least two successful cycles, test a controlled failure in staging and check the next cycle. For cron, use a private random secret of at least 32 bytes. The default daily schedule can delay retries. See the worker section in the README for the minute schedule.
5. Confirm production database identity, migrations and a restore rehearsal before enabling live checkout. Verify customer, admin and vendor logins, order creation, inventory, tracking, cancellation and returns on the deployed site using dedicated test accounts.
