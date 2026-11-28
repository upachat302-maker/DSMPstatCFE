# Donut Capital 2.3 — On-demand dashboard

Complete website/backend package, built from 2.2 Intelligence. Upload these files and folders directly into the existing deployed project directory (the directory containing wrangler.jsonc). The ZIP has no enclosing folder. Keep the existing Worker, database identifiers, build root, API keys and player keys. No mod recompile is needed for this UI change. The latest live-sync backend remains included; the actual client reporting interval depends on the installed mod version.

- Overview: team balance graph and market trends visible by default; balances, asset values and portfolio intelligence are collapsed.
- Activity: purchase/sale observations, unusual changes and inventory changes are individually expandable.
- Items: storage, catalog and model watchlist are collapsed. Click a market or inventory item to open its individual analysis; use Close item to dismiss it. Unpriced items are explicitly labelled.
- Team: team balance graph visible, with member details and forecasts collapsed.
- Tools / AI: conversational assistant opens when you select the tab; projections and calculator are expandable. AI is called only after submitting a question and providing consent.
- Live data collection continues while details are closed. No automatic popups, tour or model inference requests. The tour remains available on demand. Statistical panels are evaluated when opened and refreshed while visible. This is a display preference, not an access-control boundary.
- Health check: version `2.3`, `onDemandUI: true`, `statisticalIntelligence: true`.

Verification: 10/10 backend tests passed. Chromium simulation with mocked team data passed all five tabs, collapsed details, opening/closing, team graph placement, item drilldown (including unpriced items), forecasts and scenario calculations; no page errors. Live Cloudflare deployment, economy provider and AI inference were not tested.

## Previous intelligence update (retained)
## Models and boundaries
- Ordinary least squares fits recent observations. Walk-forward evaluation compares it with a last-observation baseline and selects the trend only if historical average absolute error improves by more than 5%. Ten distinct observations are required, up to 30 retained observations used. Stale or highly irregular observations suppress forecasts. Forecast target is one typical observation interval ahead. Market sparkline points are assumed daily because individual timestamps are unavailable; this is a limitation.
- The displayed range is estimate ± maximum historical selected-model absolute error, floored at zero. It is descriptive, not a calibrated confidence/prediction interval. No guarantee of future performance.
- Unusual balance-change rates use median and MAD, with minimum history and no flag when dispersion is zero. An alert is not proof of profit, fraud, or other cause.
- Portfolio concentration uses fresh quoted inventory types only (quotes no older than three days); ender chests excluded from concentration to avoid overlapping snapshots. Unknown values are not invented.
- Scenario stress tests vary hypothetical revenue ±25%; these are not forecasts. Actual balances and quantities remain provider and mod observations; no model overwrites records.
- League AI uses the same deterministic models and read-only tools, subject to existing AI consent and quota. No credentials or additional AI account required. Models operate on existing cached data without additional market API requests. Server-wide coverage is limited to what the provider has supplied.

