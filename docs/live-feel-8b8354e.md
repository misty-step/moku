# Moku production cache check · 27 December 2026

**Passed twice** on [moku.mistystep.io](https://moku.mistystep.io/) in Chrome
151 with fresh guest profiles. Cloudflare served Moku 0.17.0. Before and after
the checks, `/api/health` reported `8b8354e9c447e613673db2e039a701926a97c637`.

All nine fingerprinted opening assets (five fonts, two scripts and two
stylesheets) started before the first asset response in both studio runs.
Each returned HTTP 200 with an ETag and
`Cache-Control: public, max-age=31536000, immutable`. Chrome made **zero
network requests for those files on the second visit**. Separate requests
with `If-None-Match` returned 304 for all nine.

The HTML still required revalidation (`public, max-age=0, must-revalidate`).
The anonymous `/api/me` response was 401 with `no-store`. The puzzle bank
was absent from the opening requests.

| Chrome check | Cold TTFB | Warm TTFB | C7 feedback | Warm asset transfer |
| --- | ---: | ---: | ---: | ---: |
| Studio probe | 234 ms | 123 ms | 15.3 ms | 0 B |
| Studio repeat | 247 ms | 132 ms | 16.9 ms | 0 B |
| Desktop 1440 × 900 | 652 ms | 147 ms | 56.8 ms | 0 B |
| Touch emulation 390 × 844 | 260 ms | 119 ms | 38.6 ms | 0 B |

The studio probe measures the first visual change. Moku's own check waits
for a black stone at C7. No run reloaded or scrolled during the five seconds
after input. Both studio traces recorded gaps between animation frames after
initial feedback, the longest lasting 351 ms and 301 ms respectively.

## Repeat after deployment

From the Moku checkout with dependencies installed, set `SUPERCORTEX` to
the studio checkout. Check the live SHA against the intended release.
Use a fresh guest and leave Chrome's HTTP cache enabled.

```sh
site=https://moku.mistystep.io
curl -fsS "$site/api/health"
node "$SUPERCORTEX/scripts/live-feel-probe.mjs" "$site/" \
  --selector '.intersection[aria-label="C7"]'
MOKU_TEST_URL="$site/" npx tsx tests/live-feel.ts
```
