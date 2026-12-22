import type { CoachingStatus } from "./billing";

const name = { free: "Free", pro: "Moku Pro", master: "Moku Master" };
const tiers = ["pro", "master"] as const;
const count = new Intl.NumberFormat("en-US");

type Props = {
  coaching?: CoachingStatus | null;
  surface: "account" | "voice" | "insight";
  signedIn?: boolean;
  onAccount?: () => void;
  onBilling?: (plan: "pro" | "master" | "portal") => void;
  busy?: boolean;
};

function Usage({ status }: { status: CoachingStatus }) {
  if (status.plan === "free")
    return (
      <span>
        {status.freeRemaining} of {status.freeLimit} free Ask Moku replies left
      </span>
    );
  const monthly =
    status.heavyUsed >= status.heavyLimit ||
    status.proMonthlyUsed >= status.heavyMonthlyLimit;
  return (
    <>
      <div className="budget-counts">
        <span>
          <b>
            {status.proDailyUsed} / {status.proDailyLimit}
          </b>{" "}
          today
        </span>
        <span>
          <b>
            {status.proMonthlyUsed} / {status.proMonthlyLimit}
          </b>{" "}
          this month
        </span>
      </div>
      {status.steppedDown && (
        <span role="status">
          Every move has switched to Key moments until{" "}
          {monthly ? "next month" : "midnight UTC"}.
        </span>
      )}
    </>
  );
}

// Only Account can start a transaction. The other surfaces keep the board in
// view and open that same comparison, including the limits, before checkout.
export function CoachingBudget({
  coaching: status,
  surface,
  signedIn,
  onAccount,
  onBilling,
  busy,
}: Props) {
  if (!status) return null;
  const { plan, plans } = status;
  const account = surface === "account";
  const portal = status.portal || plan !== "free";
  const canBill = signedIn && status.billingOn && onBilling;
  const renewal =
    status.currentPeriodEnd &&
    new Date(status.currentPeriodEnd).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  const masterRule = (
    <p className="budget-rule">
      Every move switches to Key moments at {status.heavyDailyLimit}{" "}
      replies/day, {status.heavyMonthlyLimit}/month or{" "}
      {count.format(status.heavyLimit)} tokens/month.
    </p>
  );
  const comparison = account && (
    <div className="budget-options">
      {tiers
        .filter((tier) => tier !== plan)
        .map((tier) => {
          const { priceUsd, daily, monthly } = plans[tier];
          return (
            <div key={tier} className="budget-tier">
              <div className="budget-heading">
                <strong>{name[tier]}</strong>
                <span>${priceUsd}/mo</span>
              </div>
              <p>
                {tier === "pro"
                  ? "Ask Moku, review the game so far and get tips at Key moments. Quiet by default."
                  : "Everything in Pro, plus Every move coaching."}
              </p>
              <b>
                {daily} replies/day · {monthly}/month
              </b>
              {tier === "master" && masterRule}
              {canBill && (plan !== "free" || !portal) && (
                <button
                  type="button"
                  disabled={busy}
                  className={portal ? "plain tinted" : "primary"}
                  onClick={() => onBilling(portal ? "portal" : tier)}
                >
                  {portal ? "Switch to" : "Choose"} {name[tier]}
                </button>
              )}
            </div>
          );
        })}
      <p>
        Tokens measure the length of board analysis and replies. Limits reset at
        midnight UTC, daily or on the first of the month. Up to{" "}
        {status.minuteLimit} coaching requests per minute.
      </p>
      {!signedIn ? (
        <b>Sign in below to choose a paid plan.</b>
      ) : !status.billingOn ? (
        <b>Billing is currently unavailable.</b>
      ) : null}
    </div>
  );

  return (
    <section className={`budget budget-${surface}`} aria-label="Coaching plan">
      {surface !== "insight" ? (
        <p>
          Unlimited KataGo play, puzzles, Learn and board reads stay free
          forever.
        </p>
      ) : (
        plan === "free" &&
        !status.freeRemaining && (
          <p>
            You’ve used your {status.freeLimit} free coaching replies. Play on:
            KataGo’s moves, lines and territory stay free forever, on every
            turn.
          </p>
        )
      )}
      <div className="budget-current">
        <div className="budget-heading">
          {surface === "insight" && plan === "free" ? (
            <Usage status={status} />
          ) : (
            <strong>
              {name[plan]} {plan === "free" ? "coaching" : "· replies used"}
            </strong>
          )}
          {account ? (
            <span>
              {plan === "free" ? "$0" : `$${plans[plan].priceUsd}/mo`}
            </span>
          ) : (
            <button type="button" onClick={onAccount}>
              {portal ? "View plan" : "View plans"}
            </button>
          )}
        </div>
        {!(surface === "insight" && plan === "free") && (
          <Usage status={status} />
        )}
        {account && plan === "master" && (
          <>
            <span>
              Every move · {count.format(status.heavyUsed)} /{" "}
              {count.format(status.heavyLimit)} tokens
            </span>
            {masterRule}
          </>
        )}
        {account && plan !== "free" && (
          <span>
            {status.cancelAtPeriodEnd
              ? `Ends ${renewal || "after this billing period"}`
              : renewal
                ? `Renews ${renewal}`
                : "Active"}
          </span>
        )}
        {account && portal && plan === "free" && (
          <span>Check your subscription in Stripe to restore coaching.</span>
        )}
        {account && canBill && portal && (
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => onBilling("portal")}
          >
            Manage billing or cancel
          </button>
        )}
      </div>
      {account && !signedIn ? (
        <details>
          <summary>
            Compare Pro ${plans.pro.priceUsd}/mo · Master $
            {plans.master.priceUsd}/mo
          </summary>
          {comparison}
        </details>
      ) : (
        comparison
      )}
    </section>
  );
}
