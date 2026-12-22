// What the board and stones are made of, drawn procedurally.
import { useLayoutEffect, useRef } from "react";

export const finishes = [
  "Kaya",
  "Hinoki",
  "Walnut",
  "Archival Paper",
  "Celadon",
  "Basalt",
  "Indigo",
  "Manaburn",
] as const;
export type Finish = (typeof finishes)[number];

export const stoneStyles = [
  { id: "classic", name: "Classic", sub: "Slate & Clamshell" },
  { id: "matte", name: "Matte", sub: "Obsidian & Alabaster" },
  { id: "manaburn", name: "Manaburn", sub: "Vermilion Accent" },
] as const;
export type StoneStyle = (typeof stoneStyles)[number]["id"];

// How each surface is made: long wood fibres, dyed cloth, pooled glaze,
// architectural halftone cotton-paper, or plain mineral fleck.
const make: Record<
  Finish,
  ["wood" | "weave" | "glaze" | "fleck" | "halftone", number]
> = {
  Kaya: ["wood", 1],
  Hinoki: ["wood", 0.72],
  Walnut: ["wood", 0.95],
  Indigo: ["weave", 1],
  Celadon: ["glaze", 1],
  Basalt: ["fleck", 1],
  "Archival Paper": ["fleck", 1],
  Manaburn: ["halftone", 1],
};

// Cut long, gently wandering fibres from a common grain. Cache the tile once per finish.
const tiles = new Map<Finish, HTMLCanvasElement>();
function grain(finish: Finish) {
  const cached = tiles.get(finish);
  if (cached) return cached;
  const tile = document.createElement("canvas"),
    n = 1024;
  tile.width = tile.height = n;
  const ctx = tile.getContext("2d")!;
  const bitmap = ctx.createImageData(n, n);
  let seed = 2179;
  const noise = () => (seed = Math.imul(seed, 16807) >>> 0) / 4294967296 - 0.5;
  const ribbon = Array.from({ length: n + 128 }, () => noise());
  const [kind, depth] = make[finish];
  const wood = kind === "wood";
  for (let y = 0; y < n; y++) {
    const shift = 2 * Math.sin(y * 0.006) + 0.8 * Math.sin(y * 0.018);
    for (let x = 0; x < n; x++) {
      const u =
        x +
        50 +
        shift * (0.65 + 0.55 * Math.sin(x * 0.014)) +
        6 * Math.sin(x * 0.023 + y * 0.004);
      const ix = Math.floor(u);
      const fiber = ribbon[ix] * (ix + 1 - u) + ribbon[ix + 1] * (u - ix);
      const ring = Math.sin(u * 0.32 + 2 * Math.cos(u * 0.09));
      const fleck = noise();
      let pigment = fleck;
      if (wood)
        pigment =
          (fiber * 0.61 +
            ring * 0.18 +
            Math.sin(u * 0.067) * 0.12 +
            fleck * 0.55) *
          depth;
      else if (kind === "weave")
        pigment =
          Math.sin((x * Math.PI) / 3) * Math.sin((y * Math.PI) / 3) * 0.75 +
          fleck * 0.5;
      else if (kind === "glaze")
        pigment =
          fleck * 0.35 +
          0.5 *
            Math.sin(x * 0.011 + 3 * Math.sin(y * 0.004)) *
            Math.sin(y * 0.013 + 2 * Math.sin(x * 0.005));
      else if (kind === "halftone") {
        // Subtle archival paper grain with whisper-quiet editorial screen cadence.
        const dot =
          ((x + (y & 4)) % 8 === 0 && y % 8 === 0 ? -0.45 : 0) +
          Math.sin(x * 0.015) * Math.sin(y * 0.015) * 0.14;
        pigment = fleck * 0.36 + dot;
      }
      const k = (y * n + x) * 4;
      bitmap.data[k] = pigment > 0 ? 255 : 51;
      bitmap.data[k + 1] = pigment > 0 ? 246 : 30;
      bitmap.data[k + 2] = pigment > 0 ? 206 : 13;
      bitmap.data[k + 3] =
        Math.abs(pigment) * (wood ? 52 : kind === "halftone" ? 28 : 34);
    }
  }
  ctx.putImageData(bitmap, 0, 0);
  tiles.set(finish, tile);
  return tile;
}
export function Surface({ finish }: { finish: Finish }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = ref.current!;
    const swatch = canvas.clientWidth < 120;
    const n = swatch ? 120 : 1024;
    canvas.width = canvas.height = n;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(grain(finish), 0, 0, n, n);
    // Give the Manaburn board swatch its unmistakable editorial hairline + vermilion hoshi mark.
    if (swatch && finish === "Manaburn") {
      ctx.strokeStyle = "rgba(36, 34, 29, 0.34)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, n / 2);
      ctx.lineTo(n, n / 2);
      ctx.moveTo(n / 2, 0);
      ctx.lineTo(n / 2, n);
      ctx.stroke();
      ctx.fillStyle = "#d23f1e";
      ctx.beginPath();
      ctx.arc(n / 2, n / 2, 7.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }, [finish]);
  return <canvas aria-hidden ref={ref} data-finish={finish} />;
}

/** Tactile paired Black + White stone preview swatch for Settings and the dock. */
export function StoneSwatch({ styleId }: { styleId: StoneStyle }) {
  return (
    <span className="stone-chip" data-stones={styleId} aria-hidden>
      <span className="stone c1 last" />
      <span className="stone c2" />
    </span>
  );
}
