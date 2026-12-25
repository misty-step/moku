// The invite a friend can scan across the table or tap in a chat.
import { useEffect, useMemo, useState } from "react";
import { Check, Copy, Share2 } from "lucide-react";
import qrcode from "qrcode-generator";
import { positionPrefix, positionToken } from "./positionLink";
import type { Position } from "./types";
import { Drawer } from "./ui";

export const inviteLink = (code: string) => location.origin + "/?join=" + code;

/** A QR code is read by a camera, so it stays dark on white in every theme. */
function Code({ text }: { text: string }) {
  const { size, path } = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(text);
    qr.make();
    const size = qr.getModuleCount();
    let path = "";
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++)
        if (qr.isDark(y, x)) path += `M${x} ${y}h1v1h-1z`;
    return { size, path };
  }, [text]);
  return (
    <svg
      className="qr"
      viewBox={`-4 -4 ${size + 8} ${size + 8}`}
      role="img"
      aria-label="QR code that opens this game"
      shapeRendering="crispEdges"
    >
      <rect x="-4" y="-4" width={size + 8} height={size + 8} fill="#fff" />
      <path d={path} fill="#111" />
    </svg>
  );
}

export function Share({ code, yours }: { code: string; yours: 1 | 2 }) {
  const [said, setSaid] = useState("");
  const link = inviteLink(code);
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setSaid("Link copied.");
    } catch {
      setSaid("Select the link to copy it.");
    }
  }
  async function share() {
    if (!navigator.share) return copy();
    try {
      await navigator.share({
        title: "Play Go with me on Moku",
        url: link,
      });
    } catch (e) {
      if ((e as Error).name !== "AbortError") await copy();
    }
  }
  return (
    <div className="share">
      <Code text={link} />
      <p>
        <strong>Scan to play me.</strong> Your friend opens the link and takes{" "}
        {yours === 1 ? "White" : "Black"}. No account needed.
      </p>
      <div className="actions">
        <button className="primary" onClick={() => void share()}>
          <Share2 /> Share link
        </button>
        <button onClick={() => void copy()}>
          <Copy /> Copy
        </button>
      </div>
      <p role="status">{said}</p>
      <input
        className="share-link"
        readOnly
        aria-label="Invite link"
        value={link}
        onFocus={(e) => e.target.select()}
      />
      <p className="share-code">
        Or type the code <b>{code}</b> under Join a game.
      </p>
    </div>
  );
}

/** One gesture opens the system sheet, or copies directly on desktop. */
export function SharePosition({
  p,
  played,
  best,
}: {
  p: Position;
  played: number;
  best?: number;
}) {
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState("");
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 2400);
    return () => clearTimeout(id);
  }, [copied]);
  async function send() {
    const token = positionToken(p, played, best);
    if (!token) return;
    const url = location.origin + "/" + positionPrefix + token;
    if (navigator.share) {
      try {
        await navigator.share({ title: "Where would you play? · Moku", url });
        return;
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setManual(url);
    }
  }
  return (
    <div className="share-position">
      <button onClick={send} aria-label="Share this position">
        {copied ? <Check /> : <Share2 />}
        <span role="status">
          {copied ? "Link copied" : "Share this position"}
        </span>
      </button>
      <span>Move {p.moves.length + 1} hidden</span>
      {manual && (
        <Drawer title="Share this position" close={() => setManual("")}>
          <p>
            Select and copy this link. Your friend plays before seeing the game
            move.
          </p>
          <input
            className="share-link"
            readOnly
            aria-label="Position link"
            value={manual}
            onFocus={(e) => e.target.select()}
          />
        </Drawer>
      )}
    </div>
  );
}
