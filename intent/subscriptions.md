# One subscription

1. Only a free player starting a paid plan enters Stripe Checkout. Existing subscribers manage, switch or cancel in one Customer Portal.

## Acceptance

Keep STRIPE_PRICE_ID and STRIPE_MASTER_PRICE_ID distinct. Use STRIPE_PORTAL_CONFIG_ID
for paid changes, payment methods and cancellation. Protect concurrent checkout with an
account lease. Reconcile signed webhooks against current Stripe price and state in D1
despite retries or out-of-order events. Cover proration, upgrade, downgrade,
cancellation, resume, refresh and confirmation. Avoid duplicate subscriptions.
