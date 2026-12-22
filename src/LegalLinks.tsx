import type { ReactNode } from "react";

export function LegalLinks({ children }: { children?: ReactNode }) {
  return (
    <nav className="legal-links" aria-label="Legal">
      <a href="/privacy">Privacy Policy</a>
      <a href="/terms">Terms of Service</a>
      {children}
    </nav>
  );
}
