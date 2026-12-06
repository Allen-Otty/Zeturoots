# Payment infrastructure (draft)
The core is a server-side verification contract, not a payment gateway or settlement implementation. Never expose provider credentials in the static site.
Create intents server-side from authenticated user and server-owned pricing. Persist reference, owner, amount in KES minor units, currency and provider before initiating checkout.
Adapters must retrieve authoritative provider status using server credentials. Paystack, Pesapal and M-Pesa require separate adapters; none are implemented yet. Do not trust redirects or raw callback fields.
Settlement must atomically lock the intent, enforce unique provider transaction ID and reference, append balanced ledger entries and credit the wallet exactly once. Coin conversion must be stored on the intent. A verified payment result alone does not credit a wallet.
Callbacks must authenticate according to provider requirements and trigger independent verification. Reconcile pending intents against provider status; handle reversals with compensating entries, never deleting historical entries.
Keep funding and withdrawals disabled until staging database tests, provider sandbox tests and operational reconciliation pass.
Run from tests/: npm run test:payments. No real credentials or payments required.
