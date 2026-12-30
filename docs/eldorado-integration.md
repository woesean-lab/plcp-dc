# plcp-mng worker integration

After deployment, open Admin Settings → Connections → plcp-mng integration.
Confirm the HTTPS public monitor origin (prefilled from the browser) and choose
Generate API key. Copy the one-time key into plcp-mng Admin → plcp-dc along with
the deployed service origin, then save and test the connection. No integration
environment variables are required. The web service creates the additive
eldorado_integration_config and eldorado_integration_orders tables at startup.

Save URL updates the customer monitor origin. Rotate API key requires confirmation
and invalidates the old key immediately for subsequent requests. Update plcp-mng
with the new key to reconnect. In-flight requests already authenticated can finish.
Keys are generated with 32 random bytes. Only their SHA-256 hash and last four
characters are persisted; GET never returns a key or hash. A lost key must be
rotated. Settings writes use revisions so concurrent admins cannot silently
overwrite a newer key. Settings endpoints require an existing admin session:

- GET /api/admin/eldorado-integration: masked metadata and revision.
- PUT /api/admin/eldorado-integration: { publicBase, revision }.
- POST /api/admin/eldorado-integration/key: { publicBase, revision, rotate }.
  rotate must be true when replacing a configured key. Only this response returns
  apiKey. Responses are no-store. UI Kit preview never calls these endpoints.

Legacy PLCP_MNG_INTEGRATION_KEY and PLCP_PUBLIC_URL values, if present before
the first startup of this version, are imported once. Database settings take
precedence thereafter, including after key rotation and service restarts.
Provider credentials are separate from this integration key.

Integration routes require Authorization: Bearer <generated API key>:

- GET /api/integrations/eldorado/catalog: category IDs, names and allowed methods.
  `boostProviders` lists Dcord, Salta7, BoostsPanel, SolarixAIO and mBoosts. The same
  provider IDs appear in `capabilities.boostProviders`. SolarixAIO and mBoosts
  include `configured` from PLCP-DC Settings Connections. mBoosts also reports
  `maxAmount` and the supported `boostTypes`.
- POST /api/integrations/eldorado/validate: { kind, invite }. Boost join forms
  return code join_application; unknown verification results fail closed.
- POST /api/integrations/eldorado/orders: { externalId, kind, invite, amount,
  settings }. kind is members or boosts. Members settings: service, categoryId,
  delay, speedProfile, joinMethod, durationMonths, reactionLimit. Boost settings:
  duration, boostProvider, boostStockPool, rotatingDurationDays, removeTwoFactor.
  For BoostsPanel, send `settings: { "duration": 1, "boostProvider": "boostspanel", "boostStockPool": "regular" }`.
  BoostsPanel supports the regular 1- and 3-month pools. PLCP-DC supplies the
  stock accounts during delivery. Rotating requires Salta7.
  For SolarixAIO, send `settings: { "duration": 1, "boostProvider": "solarix-aio", "boostStockPool": "regular" }`.
  SolarixAIO supplies its own 1- or 3-month stock and accepts even amounts from
  2 to 1000 boosts. Set `boostProvider` to `solarix-aio` in `/validate` to check
  age restrictions as well as the invite and join application before submission.
  For mBoosts, send `settings: { "boostProvider": "macboosts", "boostType": "1m", "boostStockPool": "regular" }`.
  The package can be `1m`, `3m`, `2weeks` or `serverboost`. mBoosts accepts
  at most 30 boosts per Eldorado order, including all purchased units. The API
  checks the selected package, reseller balance, stock and odd-quantity setting
  before claiming the order. Set `boostProvider` to `macboosts` in `/validate`
  to include the age restriction check. Both providers repeat invite validation
  and read live stock before creating the order record. An unknown age or join
  application check blocks automated submission.
  Rotating duration is an integer from 7 to 87 days (default 30 for legacy
  requests); Regular orders keep their 1/3-month duration. The catalog advertises
  `capabilities.rotatingDurationDays: true`; deploy this integration update with
  the plcp-mng daily-duration controls. Saved Boost results include the pool and
  Rotating day count. Boost concurrency
  comes from Settings → Connections → Boost concurrency (1–15, default 4),
  capped for small orders. Per-request concurrency is ignored; existing orders
  keep their saved limit.
- GET /api/integrations/eldorado/orders/:externalId: sanitized status, counts,
  remote uniqid and deliveryMessage. Never returns account tokens or credentials.
  SolarixAIO status comes from its saved receipt. Full delivery returns
  `COMPLETED` and a delivery message. Partial, failed and unconfirmed results
  return `REVIEW`. The retired `solarix` identifier is reserved for historical
  records and their status can be read by external ID.
  mBoosts status includes `boostType` once the receipt is available. Only a
  matched receipt with the full confirmed boost count returns `COMPLETED` and a
  delivery message. Partial, failed and unconfirmed mBoosts results return `REVIEW`.
  The returned `uniqid` opens the read-only `/monitor/:uniqid` page for either
  provider after its receipt is saved. The monitor shows the package and delivery counts.

externalId is the Eldorado order ID. It is unique and durable. The remote uniqid
is reserved before the existing creation handler can touch stock. Retries reuse
the original order. An unconfirmed creation returns REVIEW and is not submitted
again. Operator review is intentional: checking the existing order and stock is
safer than consuming another package after an uncertain provider response.

The original admin creation endpoints retain session authentication and reuse
the same creation handlers. Boost integration cannot enable Continue anyway or
membership-screening bypass. Existing Members and Boost processing is unchanged.

Tests use mock orders; no real deliveries are created. Verify a controlled
end-to-end order after deploying both repos and integration-websocket.
