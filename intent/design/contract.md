# Moku — Visual & Acoustic Craft Direction

- **Brand Mark:** **Little Board** — a square, rounded framed goban tile with a 3×3 inner grid and one solid stone on the centre point, cut free of the grid by a clean breathing halo. It reads as Go at every size and sits beside a clean **Neo-Grotesk** `Moku` wordmark (desktop rail, phone header, legal pages, coach report).
- **Moku, the companion:** The same Little Board tile with Moku as the centre stone and **two tiny dot eyes** — never tall pills, never a mouth. It has five states and no others, and expression lives only in the eyes: resting (dots, slow blink), reading (dots travel ±2px), asleep while a cold engine starts or a move waits on it, and at rest whenever Moku's voice is Silent (calm closed horizontal lines), pleased when Moku wins a game or the player solves a puzzle (gentle upward arcs), rueful when the player beats Moku or slips on a puzzle (dots lowered and flattened, still). The tile itself never moves; all motion stops under `prefers-reduced-motion: reduce`. Moku's portrait is also the control for how much it says.
- **Mark geometry (locked, `01 Little Board`):** Mark, 64-unit box: frame `rect 6,6 52×52 rx10` stroke 3.6; grid lines at 19/32/45 stroke 2.2, butt caps; stone `r10.5` at 32,32; halo knocked out to `r12.7`. Tab favicon, 16-unit box: frame `rect 1,1 14×14 rx3` stroke 1.4; a single centre cross stroke 1; stone `r3.4`; halo to `r4.2` (never shrink the 3×3 grid into a tab). Companion, 40-unit box: frame `rect 1.5,1.5 37×37 rx7` stroke 2.2; grid at 11/20/29 stroke 1.3; stone `r10.2`, halo to `r11.5`; eyes `r1.75` at (16.3, 19.6) and (23.7, 19.6).
- **Ink and surface:** In the app the mark and Moku draw in the active ink (`currentColor`), and the halo and eyes are SVG-mask knockouts, not painted fills, so the real surface — Light paper, Dark sumi, raised sheets and drawers, and all six rooms including the moving Manaburn field — shows through cleanly. `little-board.svg` follows the OS `prefers-color-scheme` (ink `#1f1e1a` on light tabs, `#f3efe5` on dark) and switches to the single-cross redraw at 32px and below. Raster icons (16, 32, 48, 180 Apple touch, 192, 512, 512 maskable) are dark ink on an opaque warm archival paper tile (`#f3efe5`) so they never vanish on dark launchers or tab strips.
- **Aesthetic Anchor:** Quiet `Manaburn` stillness (Kenya Hara _Ma_ + Dieter Rams restraint). Warm archival paper canvas in Light, sumi obsidian in Dark. The default room is plain paper.
- **Boards, stones, and rooms:** Eight boards (`Kaya`, `Hinoki`, `Walnut`, `Archival Paper`, `Celadon`, `Basalt`, `Indigo`, `Manaburn`), each a procedural grain with its own line colour (`Manaburn` adds vermilion star points and adapts cleanly between archival paper in Light and volcanic sumi in Dark); three stone finishes (`Classic` Slate & Clamshell, `Matte` Obsidian & Alabaster, `Manaburn` Vermilion Accent) previewed as paired Black/White swatches; and six rooms behind them (`Paper`, `Tatami`, `Clay wall`, `Indigo cloth`, `Ink wash`, `Manaburn`). The `Manaburn` room runs the slow organic ordered-dithered Manaburn field in both themes (with automatic quiet-zone feathering around play, Learn, Puzzles, and open drawers, pausing during analysis, and freezing on a calm still frame under reduced-motion).
- **Voice:** Moku says nothing unless the engine measured a cost and the coach judges it worth a word, and then two short sentences at most, naming the points it means. `Silent`, `Quiet` (default), `Key moments`, `Every move`. No greetings, no stock lines; when the coach has nothing to say, or cannot be reached, the line stays empty.
- **Moku's read:** The engine's candidates sit beside the board on desktop and intermediate laptop viewports (from `640px`, so also in half a laptop screen, and on a phone turned on its side) and cleanly under the board and review scrubber on an upright phone, never over the goban. While reading, Moku shows a calm live-thinking state and streams coach commentary progressively. Candidates are lettered on the board in the accent colour; the chosen variation plays back interactively move by move (`1 → 2 → 3`) with play/pause/step controls, unmistakable full-contrast Black and White stones, and bidirectional hover/tap highlighting between the coach's coordinates, variation steps, and board intersections. Lead with the score in points. A slim two-tone win-chance bar and figures are available inside the optional KataGo explanation. The number of continuations tried is always shown, in those words. Free players and guests see their remaining free coaching replies calmly near the composer and a quiet Moku Pro invite once the 3 free replies are used, while KataGo's board read and variation playback stay completely unlocked.
- **Navigation Discipline:** Use the Takenoma rail with labelled controls and a fixed table. Left sheets never resize play. On phones navigation moves below the thumb. Play, Puzzles and Learn are separate spaces. Signed-in rail chrome uses the checkmark profile icon alone (no redundant caption) and Games leads directly with active and finished boards without sign-in banners. Ranks read cleanly without hedging words (`27 kyu`). Puzzles share the club table on wide screens and fill the width of a 390px phone, with a fixed place for Moku’s words so the board never shifts; Learn anchors header, board slot, and chapter controls with zero layout shift across all six chapters. Show turn, move and captures together; coordinates toggle without changing grid pitch. A typographic **A1** toggles coordinates in a fixed 44px square. Pass pairs a stone and arrow with the same plain treatment as Undo; only resign uses a flag.
- **Reading:** Keep Moku’s name above the lesson. Explain small opening differences as choices of shape and space rather than alarming percentages. The continuation count opens an explanation of the estimate.
- **Account:** One drawer. A guest sees what is at stake, their remaining free AI coaching replies, one email field and one button, then two quieter rows for passkeys (make an account with one, or sign in with one); a signed-in player sees their address, rank, games, and coaching plan (free replies, Pro or Master with current usage, and a single Stripe portal for subscription changes), then three rows: add a passkey, personal API keys, sign out. A new API key is shown once, in mono, with two copy buttons (the key, and ready-made instructions for an agent).
- **Score:** A verdict in the serif face, a balance bar, then the sum as a table (stones, territory, the 6½ for playing second, total), the rank change and up to three turning points that open in review.
- **Acoustic Discipline:** `Quiet Woodblock Minimal` default procedural Web Audio; subtle tactile confirmation on every move, capture, and two-pass territory reveal; instant one-tap mute.
- **Legal reading:** Keep links at the foot of Settings and Learn, away from play. Use the Little Board mark and wordmark, a single theme control and one quiet column on paper, with the lesson serif for reading and short sans headings for scanning.

## Second opinions

- Players read a position, not a chat log. Keep the goban in view. A follow-up replaces suggestions with the two lines under discussion; arrows show the forced choices, numbered stones the continuation. Keep the original reading and earlier questions one action away. On an upright phone the read is part of the page, never a box that scrolls inside it: the board stays under the top bar, and a hint shows its move, reason, follow-ups, question box and replies left before anything folded. A practice line says so under the board, next to **Back to game**; asking for a hint leaves practice.
- The compact opponent badge uses Go notation (24k, 1d). The accompanying label says whether the voice is quiet, speaking or switched off. After a result, keep New game above the board through review and prominent on the score sheet.
- An owner choosing a coach needs the decision, tradeoff and a board example before the statistics. Match the paper, ink, and Little Board mark. Put the evidence behind each decision next to that position, not in a separate log.

## Quiet by default

Go learners are deciding where to play, not watching two background processes.
Keep the board steady. Eyes follow KataGo; only a pending lesson says
“Thinking…”. Let short passive waits pass unnoticed. Show paid usage from zero
next to the composer and voice settings. Put free play before prices and keep
all buying decisions in Account. Use small Manaburn reveals, not looping
attention cues, and retain every state when motion is reduced.

## Find my rank and Your habits

A player may not know a Go rank yet. Leave the first move open. Offer one
quiet action by the board, also in Account and Learn. Use the same board,
stone finishes and lettered intersections for five untimed choices. Compare
the moves only after the check. Show the starting rank and opponent together.

A returning player wants to see what repeats and check it on the board.
In the habit drawer show the number of finished games behind each pattern.
Link the dated moves to review. Keep this evidence separate from the optional
coaching reply and show its cost before the player asks.

## Agreeing on the count

After two passes players want to know who leads, which stones no longer count,
and how to challenge a call without losing the position. Keep the goban in
view. A cross on a faded stone marks death; small squares show territory,
with shared points left bare. Put the margin opposite Scoring, align each
part of the count beside the board on laptops (820px and up) and on a phone
turned on its side, stack the count below on upright phones, and reserve room for the reason and the
two choices even while Moku reads. Never animate a disputed count into a win.

Every mark on the count has a name in the key: dead, territory, unsettled,
disputed. A question mark sits on a chain KataGo cannot call; a red ring sits
on a chain the player and Moku count differently. Give the 6½ its own column,
called komi, and explain it as the points for playing second. Say in one line
that captures add nothing by themselves; the space they leave does.

## Aiming

A thumb is wider than three lines of a 19 × 19 board on a phone. The whole
goban, wood included, takes the finger and answers with the nearest point.
Nothing is played until the finger lifts. While it rests, a red crosshair marks
the lines, and a round magnifier above the thumb shows the stone in place and
names the point. Sliding off the board cancels. Where points are under 24px
apart (19 × 19 on a phone) a quick tap only marks the point and says so; a
second tap plays it. With a mouse the stone's ghost
is always on the point a click would play, right up to the corners.

## Puzzles

A solver wants to know why the tempting move fails, so show it: the wrong stone
stays down and KataGo's refutation follows, numbered, one stone at a time. The
heading names the state (Hint, Not that one, That's a trap, Solved) and the
sentence under it uses only the position and KataGo's figures. A hint gives the
theme and the part of the board; the answer is a second, separate ask. Each card
has a number and a goal you can picture (capture, save, trap), never “best move”.
A lesson board that looks playable is. Ranks
are a ladder of buttons, weakest first, each with its count; board and theme are
native selects with counts. The list turns in pages of 24. A trap says what it
costs: winning chances when they fall, points when they don't. Green is for solved and nothing else.

## Leaving a game

**New game** sits opposite Moku's name in every unfinished game, with the board
size under it, on every screen. Other actions (See why, Invite, Try again) go
beside it, never instead of it. Say what a pass does now: the count starts when
both players pass in a row, never “next time”.

## Club table

On a wide screen (1000px up, at least 7:5) play, reading, review and counting
use one board size with everything else beside it, so the position never moves.
An invite is a QR code on white in every theme, then a link and the code. Until
a guest's colour is known the page says only “Joining…”. A hint
is one point and one reason; other candidates wait behind a disclosure.
Imagined variation stones carry a dashed ring so they never pass for real ones.
Threatened-stone rings and cues appear only in solo Beginner games when Beginner cues are turned on; stronger games and friend games stay a clean goban.

## Swapping the room

Keep [Moku’s identity](identity.md) and the [locked Little Board geometry](../adopt-little-board-mark-and-avatar.md).
A new room may change surface, grain, type, spacing, easing and acoustic colour
together. Keep the same rules, names, labels, themes, visible states, touch
geometry, privacy, limits and addresses. A style change must still pass the
[same walks](../../automations/simulacra) with sound off and motion reduced.
The board remains the largest object. Keep mastheads, newspaper columns and
decorative card borders out of play. Use Manaburn's current tokens, tactile
controls and quiet field. Keep serif type for lessons and verdicts.

Open these originals in [Marmalade](https://marmalade.mistystep.io/) or by
their studio reference IDs with `overmind look`.

| Reference | Apply to Moku |
| --- | --- |
| Swiss interaction · `ref-rauno-freiberg` | One precise focus under the finger. Move the magnifier as the aim moves, leaving the grid fixed. |
| Manaburn · `ref-manaburn-motion-eclipse` | Time the change of light to the event. Let a capture settle before revealing territory. Keep the marks legible on a still frame. |
| Moku · `thing-06hb2mnf7i13o0u4` | Check the 390×844 dark composer against the repaired reference. The prompt measured 5.90∶1. Keep secondary copy at least 4.5∶1 on both surfaces. |

Check paired light and dark captures on 1440×900 and 390×844, including
a read and the count. Check 390×664, 640–720 split view, 844×390, 960–1180
(including 1024×768 and 1100×760), 1280×720 and 1280×800 for reach,
contrast and movement. Keep sheet edges flush, target at least 44px for
phone actions and give stone swatches room to hover above the Room divider.

The later Little Board decision replaced the circle and Interval sketches.
The owner chose the typographic A1 after trying the grid icon. Preserve its
stable “Board coordinates” label, pressed state and on/off title. The eight
current boards include the seven Takenoma favourites plus Manaburn. Bamboo's
second grid stays out of the picker.
