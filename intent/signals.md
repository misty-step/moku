# Knowing when something broke

1. Moku reports its own product events to PostHog and errors to Sentry without transmitting private content or holding up a move.

## Acceptance

Keep the closed event vocabulary, Moku project tag, service and release identifiers and
first-party /api/events delivery receipt. Exclude prompts, credentials and sign-in
links. Mark automated browsers MistyStep-QA/1.0. A missing or failing telemetry
destination must leave play intact.
