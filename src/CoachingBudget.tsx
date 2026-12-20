import type { CoachingStatus } from "./billing";

export const FREE_FOREVER_NOTE =
  "KataGo play, puzzles, Learn & engine reads stay free forever.";

/** Honest remaining free-tier budget pulled directly from server limits. */
export function formatFreeBudget(coaching: CoachingStatus): string {
  const unit = coaching.freeLimit === 1 ? "reply" : "replies";
  return `${coaching.freeRemaining} of ${coaching.freeLimit} free coaching ${unit} left`;
}

/** Transparent Pro fair-use budget showing both daily and monthly counts from 0 upward. */
export function formatProBudget(coaching: CoachingStatus): string {
  return `${coaching.proDailyUsed} / ${coaching.proDailyLimit} today · ${coaching.proMonthlyUsed} / ${coaching.proMonthlyLimit} this month`;
}

const dated = (t: number) =>
  new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });

export interface CoachingBudgetProps {
  coaching?: CoachingStatus;
  variant: "insight" | "voice" | "account";
  signedIn?: boolean;
  busy?: boolean;
  /** Set in Ask Moku when free allowance is exhausted or server returned paywall. */
  paywalled?: boolean;
  /** Set in Ask Moku when a Pro fair-use window has been reached. */
  fairUseReached?: boolean;
  /** Optional server notice for fair-use pause. */
  noticeText?: string;
  onUpgrade?: () => void;
  onOpenAccount?: () => void;
  onCancel?: () => void;
  onResume?: () => void;
  onManageBilling?: () => void;
}

/** Single shared coaching budget display used across Ask Moku, Voice drawer,
 * and Account drawer. Reads every limit and counter dynamically from server
 * `CoachingStatus` with zero hardcoded limits. */
export function CoachingBudget({
  coaching,
  variant,
  signedIn = false,
  busy = false,
  paywalled = false,
  fairUseReached = false,
  noticeText,
  onUpgrade,
  onOpenAccount,
  onCancel,
  onResume,
  onManageBilling,
}: CoachingBudgetProps) {
  if (variant === "insight") {
    if (fairUseReached) {
      return (
        <div
          className="pro-invite budget budget-insight"
          data-plan="pro"
          role="status"
          aria-live="polite"
        >
          <strong>Moku Pro coaching paused for now</strong>
          {coaching && (
            <small className="budget-usage">{formatProBudget(coaching)}</small>
          )}
          <p>
            {noticeText ||
              "You’ve reached your Pro coaching allowance for this window. KataGo’s board read is still unlimited."}
          </p>
        </div>
      );
    }

    if (paywalled) {
      return (
        <div
          className="pro-invite budget budget-insight"
          data-plan="free"
          role="region"
          aria-label="Moku Pro"
        >
          <div className="budget-head">
            <strong>Keep coaching with Moku Pro</strong>
            {coaching && <span className="pro-pill">Free</span>}
          </div>
          {coaching && (
            <p className="budget-count">{formatFreeBudget(coaching)}.</p>
          )}
          <p>
            {FREE_FOREVER_NOTE}
            {coaching
              ? ` Ongoing AI coaching is $${coaching.priceUsd}/month, cancel in one click.`
              : ""}
          </p>
          {signedIn && coaching?.billingOn && onUpgrade ? (
            <button type="button" className="primary" onClick={onUpgrade}>
              Upgrade to Moku Pro · ${coaching.priceUsd}/mo
            </button>
          ) : !signedIn && onOpenAccount ? (
            <button type="button" className="primary" onClick={onOpenAccount}>
              {coaching
                ? `Sign in to upgrade · $${coaching.priceUsd}/mo`
                : "Sign in to upgrade"}
            </button>
          ) : (
            <>
              <p className="pro-note">
                {coaching
                  ? `Moku Pro ($${coaching.priceUsd}/month, 1-click cancel) opens here once billing is enabled on this server.`
                  : "Moku Pro opens here once billing is enabled on this server."}
              </p>
              {onOpenAccount && (
                <button
                  type="button"
                  className="plain tinted"
                  onClick={onOpenAccount}
                >
                  View plan in Account
                </button>
              )}
            </>
          )}
        </div>
      );
    }

    if (!coaching) return null;

    if (coaching.plan === "pro") {
      return (
        <div className="budget budget-insight" data-plan="pro">
          <div className="budget-row">
            <strong className="budget-plan">Moku Pro</strong>
            <span className="budget-usage">{formatProBudget(coaching)}</span>
          </div>
        </div>
      );
    }

    return (
      <div className="budget budget-insight" data-plan="free">
        <div className="budget-row">
          <span className="budget-count">{formatFreeBudget(coaching)}</span>
          {onOpenAccount && (
            <button
              type="button"
              className="meta-link"
              onClick={onOpenAccount}
            >
              Moku Pro
            </button>
          )}
        </div>
        <p className="budget-free-note">{FREE_FOREVER_NOTE}</p>
      </div>
    );
  }

  if (variant === "voice") {
    if (!coaching) {
      return <p className="budget-free-note">{FREE_FOREVER_NOTE}</p>;
    }
    const isPro = coaching.plan === "pro";
    return (
      <div
        className="pro-card budget budget-voice"
        data-plan={coaching.plan}
        role="region"
        aria-label="Coaching budget"
      >
        <div className="pro-card-head">
          <strong>{isPro ? "Moku Pro" : "AI coaching"}</strong>
          <span className={"pro-pill" + (isPro ? " active" : "")}>
            {isPro ? (coaching.cancelAtPeriodEnd ? "Canceling" : "Active") : "Free"}
          </span>
        </div>
        {isPro ? (
          <>
            <p className="pro-usage budget-usage">{formatProBudget(coaching)}</p>
            <p className="budget-free-note">{FREE_FOREVER_NOTE}</p>
          </>
        ) : (
          <p>
            <strong className="budget-count">{formatFreeBudget(coaching)}.</strong>{" "}
            {FREE_FOREVER_NOTE} Ongoing AI coaching is ${coaching.priceUsd}
            /month, cancel in one click.
          </p>
        )}
        {onOpenAccount && (
          <button
            type="button"
            className="plain tinted budget-action"
            onClick={onOpenAccount}
          >
            {isPro
              ? "Manage in Account"
              : `Upgrade in Account · $${coaching.priceUsd}/mo`}
          </button>
        )}
      </div>
    );
  }

  // variant === "account"
  if (!coaching) return null;
  const isPro = coaching.plan === "pro";

  return (
    <div
      className="pro-card budget budget-account"
      data-plan={coaching.plan}
      role="region"
      aria-label="Moku Pro"
    >
      <div className="pro-card-head">
        <strong>{isPro ? "Moku Pro" : "AI coaching"}</strong>
        <span className={"pro-pill" + (isPro ? " active" : "")}>
          {isPro ? (coaching.cancelAtPeriodEnd ? "Canceling" : "Active") : "Free"}
        </span>
      </div>
      {isPro ? (
        <>
          <p>
            ${coaching.priceUsd}/month ·{" "}
            {coaching.cancelAtPeriodEnd && coaching.currentPeriodEnd
              ? `Ends ${dated(coaching.currentPeriodEnd)} — you keep Pro until then.`
              : coaching.currentPeriodEnd
                ? `Renews ${dated(coaching.currentPeriodEnd)}. Cancel anytime in one click.`
                : "Ongoing AI coaching active. Cancel anytime in one click."}
          </p>
          <small className="pro-usage budget-usage">
            {formatProBudget(coaching)}
          </small>
          {coaching.billingOn && (
            <div className="actions">
              {coaching.cancelAtPeriodEnd
                ? onResume && (
                    <button
                      type="button"
                      className="primary"
                      disabled={busy}
                      onClick={onResume}
                    >
                      Keep Moku Pro
                    </button>
                  )
                : onCancel && (
                    <button type="button" disabled={busy} onClick={onCancel}>
                      Cancel subscription
                    </button>
                  )}
              {onManageBilling && (
                <button type="button" disabled={busy} onClick={onManageBilling}>
                  Manage billing
                </button>
              )}
            </div>
          )}
        </>
      ) : (
        <>
          <p>
            <strong className="budget-count">{formatFreeBudget(coaching)}.</strong>{" "}
            {FREE_FOREVER_NOTE} Ongoing AI coaching is ${coaching.priceUsd}
            /month, cancel in one click.
          </p>
          {signedIn ? (
            coaching.billingOn && onUpgrade ? (
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={onUpgrade}
              >
                Upgrade to Moku Pro · ${coaching.priceUsd}/mo
              </button>
            ) : (
              <small className="pro-usage">
                Moku Pro billing activates here once Stripe keys are connected.
              </small>
            )
          ) : (
            <small className="pro-usage">
              Sign in below to upgrade and sync across devices.
            </small>
          )}
        </>
      )}
    </div>
  );
}
