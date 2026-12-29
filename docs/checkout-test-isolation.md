# Isolated checkout integration tests

`server/orders.test.js` and `server/phase5.test.js` require a disposable local PostgreSQL database. They skip by default to protect the store database and its immutable stock history.

1. Create a new local database named `uvs_checkout_test_<hex>` and apply the Prisma migrations.
2. Set `DATABASE_URL` and `DIRECT_URL` to that same disposable database, `NODE_ENV=test`, and `UVS_ISOLATED_CHECKOUT_TESTS=1` in the test process environment.
3. Run `node --test --test-concurrency=1 server/orders.test.js server/phase5.test.js`.
4. Discard only the database you created for this run after the tests finish. The tests retain their records because stock movements are immutable.

The fixture supplies synthetic shipping and payment responses and blocks nonlocal fetches outside its in-memory Shiprocket stub. It never contacts the live Shiprocket service. COD is tested with the simulated Shiprocket configuration, while mock shipping must report COD unavailable.
