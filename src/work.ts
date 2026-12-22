import { useEffect, useState } from "react";

/** One thing at a time that can take a moment or fail, and the short word
 * about it that the player sees. */
export function useWork(first: { notice?: string; error?: string }) {
  const [busy, setBusy] = useState(false);
  const [notice, say] = useState(first.notice ?? "");
  const [error, setError] = useState(first.error ?? "");
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => say(""), 4100);
    return () => clearTimeout(timer);
  }, [notice]);
  const fail = (e: unknown) =>
    setError(e instanceof Error ? e.message : "Try again in a moment.");
  return {
    busy,
    notice,
    error,
    say,
    fail,
    clear() {
      say("");
      setError("");
    },
    async run(task: () => Promise<unknown>) {
      setBusy(true);
      setError("");
      try {
        await task();
      } catch (e) {
        fail(e);
      } finally {
        setBusy(false);
      }
    },
  };
}
export type Work = ReturnType<typeof useWork>;
