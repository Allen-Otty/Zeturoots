# Production hardening audit

Baseline main: 1b1d81c31c4fbb24d15ec96f4fd947cc6414e0cd. No deployment or database changes authorized.

## Verified source findings
- app.js uses legacy /api routes for auth, tracks, events, reactions, counties, charts, M-Pesa, tickets, uploads, copyright, ads, subscriptions, artists, podcasts, mixtapes, labels, genres and playlists. Repository tree contains no corresponding server implementation. External deployment routing remains unverified.
- zr-cloud.js uses Supabase RPC send_gift, artist_stats, request_cashout and record_play; zr-social.js uses set_fan_club_price and start_artist_subscription. zr-wallet.js also calls request_cashout. Only one draft migration is tracked; baseline schema and RPC definitions must be recovered from an authorized staging export.
- sw.js previously cached arbitrary GET responses; restricted to static shell. Legacy offline audio caching is intentionally removed pending rights and privacy review.
- Legacy authentication previously trusted cached identity after verification failure; now fails closed.
- Media URL parser accepted insecure and malformed YouTube links; tightened.
- Phase 1 SQL still needs insert ownership protection, profile insert checks, explicit function grants, idempotent gifts, balanced ledger, atomic playback deduplication and complete county mapping. Do not apply until baseline schema and staging tests are available.

## Release gates
1. Recover schema and RLS policies into version control; validate in isolated staging.
2. Map legacy navigation to existing cloud modules; disable unfinished transactional actions until secured replacements exist.
3. Verify real provider links, rights claims, regional filters and account recovery.
4. Implement payment intents, verified callbacks, reconciliation and payouts in sandbox only.
5. Run npm run test:hardening and existing Playwright suite from tests/. Add real staging integration and concurrency tests.
6. Verify Netlify preview configuration, monitoring, legal policies, backups and rollback. No production release until owner approval.

Tests added but not executed by the connector. No live endpoint crawl or production schema inspection performed.
