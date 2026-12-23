# Garmin Business readiness

Draft, not a compliance certification.

## P0
- Verify controller identity, legal notice, contact and actual processing purposes.
- Audit all outbound requests in index.html and API handlers: Supabase, Vercel, map tiles, elevation, weather, AI, logs, backups. Record payloads, providers, regions, contracts, retention and transfers. Never put secrets or user data in this document.
- Existing api/garmin/personal.js is single-owner Personal API, not Business. Do not expose it to other users or reuse its key.
- Confirm Garmin eligibility for an unregistered project, permitted retention, sharing/rankings and AI use. No Garmin Business data to AI until explicitly permitted and verified.
- Finalize privacy.html and link from index footer; verify anonymous production HTTP 200 before submitting.

## P1
- Obtain official Business OAuth and push specifications and credentials; implement per-user authorization, server-only tokens, revocation and authenticated callback verification according to those specifications.
- Use durable inbox with unique provider event ID; verify replay, retry and out-of-order delivery. Match activity by provider account and activity ID; reconcile manual FIT and Strava without double XP. Do not auto-merge ambiguous matches.
- Keep existing manual archive import. Starter has no historical backfill according to application overview.
- Implement authenticated deletion and revocation, including dependent rankings, feeds, trophies, backups and logs according to verified schema and retention policy. Test cross-user isolation.
- Test all four requested APIs independently; do not claim activation before approval.
- FAQ draft in garmin-faq.html; link from existing help.

## Release gates
No production deployment or SQL migration from this draft. Confirm actual processors before completing Garmin form. Test anonymous privacy access, mobile layout, authorization, duplicate imports, deletion and regression of existing functionality.
