# Moku

Open a board and play Black. Moku takes White. Use **More** for a hint or review,
**Menu** for a game or puzzle, and **Games** to switch boards. A tap plays a stone;
keyboard players can focus the board, move with the arrows and press Enter.

## Develop

Use Node 24, npm and Chrome. Run `npm ci`, `npm test`, `npm run build` and
`npm run preview`. With that local Worker running, `npm run test:browser`
exercises two headed Chrome profiles, including real online moves. It creates
temporary matches, so use a non-production environment. Screenshots go in
`test-results/`. Run `npm run build` again after client changes.

The Cloudflare Worker serves Vite assets and serializes each invite in its own
SQLite Durable Object. The server authenticates seats by the hash of a random
browser key and enforces move order, deadlines and legal play. Never share the
key. Share an invite code only with the intended opponent: the first other
browser to join claims White. Timers start on join: 2 minutes per move live or
3 days in correspondence. Both expire on server time, including between visits.
Clients refresh active games while the tab is visible.

Local storage holds move records, practice results, settings and the seat key.
Clearing site data removes access; there is no account recovery or cross-device
sync for the same player. Use separate browser profiles for two seats.
Solo and shared-device games need no match service.

## Rules and teaching

9, 13 and 19 lines. Positional superko, no suicide, area scoring, White +6.5.
Capture dead stones before passing; two consecutive passes score the position
as played. Review recalculates from the game record; variations are exploratory
and do not alter the game.

Moku is a local tactical player, not a professional rank service. It reads
captures, rescues, ladders and shape. A device-local practice grade changes
reading depth and precision as you finish solo games of at least two board
widths in moves. Personal puzzles revisit capture opportunities in the last
twelve finished games, preferring misses.

## Release

The release target is the Cloudflare custom domain in wrangler.jsonc.
On an authorized, verified checkout, `npm run deploy` builds and sets the
revision exposed by `/api/health`. Compare that value against the reviewed
commit and test the HTTPS site before marking a release live.
