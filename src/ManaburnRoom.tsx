import { useEffect, useRef, useState } from "react";
import { mountField, type FieldHandle } from "@misty-step/manaburn/field.mjs";
import { mountAmbient } from "@misty-step/manaburn/ambient.mjs";

function resolvedTheme(): "light" | "dark" {
  const explicit = document.documentElement.dataset.theme;
  if (explicit === "dark" || explicit === "light") return explicit;
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

/**
 * Authentic Manaburn living ambient room background.
 * Uses Manaburn's ordered-dithered WebGL2 halftone field with automatic
 * quiet-zone feathering around `[data-calm]` surfaces (mirrored outside
 * `main[inert]` so open drawers never break the board's quiet zone),
 * pausing during active analysis and freezing under reduced-motion.
 * Falls back cleanly to Manaburn's 2D canvas phosphor dot field when WebGL2
 * is unavailable.
 */
export function ManaburnRoom({
  active,
  paused = false,
  themePref,
}: {
  active: boolean;
  paused?: boolean;
  themePref: string;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<FieldHandle | null>(null);
  const [fallback2d, setFallback2d] = useState(false);

  useEffect(() => {
    if (!active) {
      setFallback2d(false);
      return;
    }
    const box = boxRef.current;
    const canvas = canvasRef.current;
    const mirror = mirrorRef.current;
    if (!box || !canvas || !mirror) return;

    // Keep mirror aligned with the primary [data-calm] region even when `main`
    // is marked `inert` while a Settings/Games sheet is open.
    const syncMirror = () => {
      const target = document.querySelector("[data-calm]") as HTMLElement | null;
      if (!target) {
        mirror.style.width = "0px";
        mirror.style.height = "0px";
        return;
      }
      const r = target.getBoundingClientRect();
      mirror.style.left = `${r.left}px`;
      mirror.style.top = `${r.top}px`;
      mirror.style.width = `${r.width}px`;
      mirror.style.height = `${r.height}px`;
    };
    syncMirror();

    const field = mountField(box, canvas, resolvedTheme(), () => {
      syncMirror();
      const els: Element[] = [mirror];
      document.querySelectorAll("dialog[open]").forEach((el) => els.push(el));
      return els;
    });

    if (field.inspect().ok) {
      // Pin the drifting organic form; otherwise dark mode picks caustics.
      field.setForm("organic");
      fieldRef.current = field;
      setFallback2d(false);
      field.setColors({
        canvas: ["#F5F2EA", "#13171C"],
        ink: ["#1B1A16", "#8F99A6"],
        accent: ["#D23F1E", "#E85B3A"],
      });
      field.tune({
        cell: 4,
        dot: 0.68,
        count: 4,
        speed: 0.32,
        balance: -0.05,
        calm: 48,
        lens: 0.2,
        ripple: 0.45,
      });
      field.pause(paused);

      const onMove = (e: PointerEvent) => {
        if (e.pointerType !== "mouse") return;
        field.pointer(e.clientX, e.clientY);
      };
      const onLeave = () => field.leave();
      const mq = window.matchMedia("(prefers-color-scheme: dark)");
      const syncTheme = () => field.setTheme(resolvedTheme());
      const remeasure = () => {
        syncMirror();
        field.measureCalm(false);
      };
      const observer = new MutationObserver(remeasure);
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["open", "class", "data-calm", "inert"],
      });

      window.addEventListener("resize", remeasure, { passive: true });
      window.addEventListener("pointermove", onMove, { passive: true });
      document.documentElement.addEventListener("pointerleave", onLeave);
      mq.addEventListener("change", syncTheme);

      return () => {
        observer.disconnect();
        window.removeEventListener("resize", remeasure);
        window.removeEventListener("pointermove", onMove);
        document.documentElement.removeEventListener("pointerleave", onLeave);
        mq.removeEventListener("change", syncTheme);
        field.destroy();
        fieldRef.current = null;
      };
    }

    // Software/headless fallback without WebGL2: Manaburn 2D living phosphor field.
    field.destroy();
    setFallback2d(true);
    const ambient = mountAmbient(canvas, {
      pitch: 20,
      size: 1.3,
      rest: 0.18,
      glow: 0.65,
      twinkle: 0.2,
      decay: 1.35,
      reach: 120,
      push: 6,
    });
    return () => {
      ambient.destroy();
    };
  }, [active]);

  useEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    field.setTheme(resolvedTheme());
  }, [themePref]);

  useEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    field.pause(paused);
  }, [paused]);

  if (!active) return null;

  return (
    <div
      ref={boxRef}
      className={"manaburn-room" + (fallback2d ? " fallback-2d" : "")}
      data-paused={paused ? "true" : undefined}
      aria-hidden="true"
    >
      <div ref={mirrorRef} className="manaburn-calm-mirror" />
      <canvas
        ref={canvasRef}
        className={fallback2d ? "mb-ambient" : undefined}
      />
    </div>
  );
}
