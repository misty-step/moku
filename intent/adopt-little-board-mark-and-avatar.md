# Adopt Locked Brand Mark & Companion Avatar: Little Board

1. I recognise the same Little Board mark and five-state dot-eyed companion from a browser tab to a phone, drawer, legal page or report.

## Why
Phaedrus reviewed five Go-board mark directions in the Moku Round 2 Exploratory Playground (`https://moku-marks-r2-c23038ca.overmind-labs.pages.dev`) and locked **01 Little Board** — a tiny framed Goban tile carrying a single crisp center stone — paired with its tidied companion avatar (the same little board tile with Moku's stone on the center intersection and two tiny dot eyes instead of tall chatbot pills).

This replaces the legacy two-stone Interval mark and the solid-circle pill-eyed companion across all of Moku so the product reads unmistakably as Go at every size, from a 16px browser tab to the desktop rail, phone header, legal pages, and installable app icon.

## Locked Visual Identity
The canonical vector geometry for **01 Little Board** lives at `https://moku-marks-r2-c23038ca.overmind-labs.pages.dev/marks.js` (direction `id: "board"`, `n: "01"`, `"Little Board"`) and should be recorded in [the design contract](design/contract.md) as Moku's living brand mark and companion specification:
- **Brand Mark:** A square rounded-corner framed Goban tile with a 3×3 inner grid and a single solid stone centered on the middle intersection, separated from the grid lines by a clean breathing halo.
- **Dedicated 16px Favicon:** A pixel-snapped redraw using a single center cross inside the framed tile rather than shrinking the 3×3 grid, keeping lines and stone razor-sharp in browser tabs.
- **Tidied Companion Avatar:** The same framed Little Board tile with Moku's center stone and **two tiny dot eyes** (never tall pills, never a mouth). Expression lives strictly in the eyes across Moku's five states — resting (slow blink), reading (eyes travel), asleep (calm closed horizontal lines), pleased (gentle upward arcs), and rueful (slightly lowered, flattened eyes) — with small, restrained motion that stops completely under `prefers-reduced-motion: reduce`.
- **Theme, Room & Surface Adaptation:** In-app marks and companion avatars track the active ink color and cleanly knock out or match the underlying surface behind the stone halo and eyes across both Light archival paper and Dark sumi themes, elevated sheets/drawers, and all six rooms (`Paper`, `Tatami`, `Clay`, `Indigo`, `Ink wash`, `Manaburn`).
- **Favicon & Raster App Icon Contrast:** The SVG favicon adapts natively to OS `prefers-color-scheme` (dark ink on light tabs, light ink on dark tabs). Static raster icons (`16px`, `32px`/`48px`, `192px`, `512px`, Apple touch icon, and installable PWA icons) sit on a crisp opaque warm archival paper tile backing so the dark-ink Little Board linework stays legible on both Light and Dark OS launchers, home screens, and fallback tab surfaces without disappearing into dark backgrounds.

## Product Coverage
- Update every surface that shows Moku's brand mark or companion avatar — desktop navigation rail, mobile header, coach speech row, voice and account/rank drawers, secondary portraits, legal reading pages (Privacy and Terms), browser favicons, and installable app manifest/icons — leaving zero legacy two-stone Interval marks or tall pill-eyed companions behind.
- Keep the square Little Board tile cleanly proportioned beside the Moku wordmark and coach text on both desktop and phone.

## Acceptance Criteria
- Independent blind verification across Light and Dark themes on Desktop (`1440px`) and Phone (`390px`) confirms:
  - The brand mark in the rail, mobile header, and legal pages matches **01 Little Board** with balanced alignment and crisp contrast.
  - Moku's companion avatar displays the framed Little Board with tiny dot eyes (zero tall pills) across all five moods, cleanly legible on both room canvas and elevated drawers, and freezes cleanly under reduced motion.
  - The adaptive SVG favicon (`16px` single-cross redraw and full mark) and opaque-backed PNG app icons load cleanly with zero 404s or vanishing dark-mode silhouettes.
