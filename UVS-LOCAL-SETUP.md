# Local setup

This source copy excludes bundled credentials and generated dependencies.

1. Install the Node.js version supported by the project dependencies.
2. Run `npm ci`.
3. Provision a disposable PostgreSQL development database. Configure DATABASE_URL and DIRECT_URL in a new local .env file. Generate a unique AUTH_JWT_SECRET.
4. Set NODE_ENV=development, UVS_PROCESS_ROLE=api, SHIPPING_MODE=mock and EMAIL_MODE=mock. Choose PAYMENT_MODE=mock for simulation or use the Razorpay Test settings below. Configure FRONTEND_URL=http://127.0.0.1:5173 and PORT=4001.
5. Review migrations before applying them to the disposable database. Use the project's documented local migration workflow.
6. Run `npm run dev:all` once. This starts the storefront and API together. It leaves the scheduler off. Review eligible orders and queued work before starting a separate worker.
7. Check http://127.0.0.1:4001/api/health and open http://127.0.0.1:5173.

Run `npm run review:payments` to inspect unknown payment follow-ups in a read-only transaction. Match UTC timestamps to Admin Payments. An email claim can survive an interrupted send. A mock shipment ID indicates a simulated booking. Verify uncertain email and courier outcomes separately before retrying. This report covers unknown outcomes only and does not authorize worker startup.

Razorpay testing requires PAYMENT_MODE=razorpay, RAZORPAY_ENV=test, fresh test credentials, a matching database environment marker, and the configured capture mode. Follow the existing staging payment setup documentation for the marker and webhook setup. Never reuse credentials from the shared archive.

Validation used npm run lint, npm run test:services and npm run build. Eight database tests require a separately provisioned disposable database and explicit opt-in. No live payment, email or shipping requests were verified.
