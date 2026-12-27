import { useEffect, useState } from "react";
import {
  Copy,
  Fingerprint,
  History,
  KeyRound,
  LogOut,
  ScanEye,
  Trash2,
  UserRound,
  UserRoundCheck,
} from "lucide-react";
import { CoachingBudget } from "./CoachingBudget";
import { rankLabel } from "./RankCheck";
import { track } from "./signals";
import type { ApiKey, useSync } from "./sync";
import { Row } from "./ui";
import type { Work } from "./work";

type Sync = ReturnType<typeof useSync>;

const ago = (t: number) => {
  const s = Math.round((Date.now() - t) / 1000);
  return s < 45
    ? "just now"
    : s < 3600
      ? Math.round(s / 60) + " min ago"
      : "earlier today";
};

// What a personal API key may read, as the player chooses it.
const keyScopes = [
  { id: "profile", name: "Profile and rank" },
  { id: "games", name: "Game history and moves" },
  { id: "analysis", name: "KataGo analysis of your games" },
];
const dated = (t: number) =>
  new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });
function forAgent(scopes: string[], key = "<api_key>") {
  return [
    "Read my Moku records using only the endpoints listed below.",
    `Documentation: ${location.origin}/agents.md`,
    `Send Authorization: Bearer ${key} only to ${location.origin}/api/v1/ endpoints. Keep this key private.`,
    scopes.includes("profile") &&
      "GET /api/v1/me for profile, rank and game counts.",
    scopes.includes("games") &&
      "GET /api/v1/games for history, then GET /api/v1/games/{id} for moves and SGF.",
    scopes.includes("analysis") && "Game details include KataGo analysis.",
  ]
    .filter(Boolean)
    .join("\n");
}

export function Account({
  sync,
  work,
  rank,
  games,
  justSignedIn,
  findRank,
  habits,
  openKeys,
}: {
  sync: Sync;
  work: Work;
  rank: string;
  games: number;
  justSignedIn: boolean;
  findRank: () => void;
  habits: () => void;
  openKeys: () => void;
}) {
  const synced = !!sync.me?.user;
  const coachingPlan = sync.me?.coaching;
  const [email, setEmail] = useState("");
  // The address a sign-in link was just sent to.
  const [mailed, setMailed] = useState("");
  const manage = (plan: "pro" | "master" | "portal") => {
    if (!synced || !coachingPlan) return;
    if (
      plan === "portal" ||
      coachingPlan.portal ||
      coachingPlan.plan !== "free"
    ) {
      void work.run(sync.openPortal);
    } else {
      track("pro_upgrade_clicked", { where: "account" });
      void work.run(() => sync.startCheckout(plan));
    }
  };
  return (
    <>
      <div className="portrait">
        {synced ? <UserRoundCheck /> : <UserRound />}
        <div>
          <h3>{synced ? "Signed in" : "You’re playing as a guest"}</h3>
          <p>
            {synced
              ? `${sync.me!.user!.email ?? "With a passkey"}. Games, rank and puzzle progress sync across devices. Last synced ${ago(sync.syncedAt)}.`
              : "Games, rank and puzzle progress stay in this browser. Sign in to sync them across devices."}
          </p>
        </div>
      </div>
      <dl className="facts">
        <div>
          <dt>Rank</dt>
          <dd>{rank}</dd>
        </div>
        <div>
          <dt>Games</dt>
          <dd>{games}</dd>
        </div>
      </dl>
      <Row icon={ScanEye} label={rankLabel} act={findRank} />
      <Row icon={History} label="Coach me on my habits" act={habits} />
      {justSignedIn && synced && !work.error && (
        <p role="status">
          You’re signed in. Your games and puzzle progress sync with this
          account.
        </p>
      )}
      <CoachingBudget
        surface="account"
        signedIn={synced}
        coaching={coachingPlan}
        busy={work.busy}
        onBilling={manage}
      />
      {synced ? (
        <fieldset disabled={work.busy}>
          <Row
            icon={KeyRound}
            label={
              sync.me!.user!.passkeys ? "Add another passkey" : "Add a passkey"
            }
            sub={
              sync.me!.user!.passkeys
                ? "This account can already sign in with your fingerprint, face or device PIN."
                : "Next time, sign in with your fingerprint, face or device PIN."
            }
            act={() =>
              work.run(async () => {
                await sync.addPasskey();
                work.say("Passkey added.");
              })
            }
          />
          <Row
            icon={ScanEye}
            label="Personal API keys"
            sub="Let your own agent read your games and analysis."
            act={openKeys}
          />
          <Row
            icon={LogOut}
            label="Sign out"
            sub="Games and puzzle progress stay in this browser."
            act={() => work.run(sync.leave)}
          />
          {work.notice && <p role="status">{work.notice}</p>}
        </fieldset>
      ) : !sync.me?.signIn.on ? (
        <p>Sign-in isn’t set up on this copy of Moku.</p>
      ) : mailed ? (
        <div className="code" role="status">
          <strong>Check your email</strong>
          <p>
            A sign-in link is on its way to {mailed}. It works once, for ten
            minutes. Open it on this device to bring your progress with you.
          </p>
          <button className="plain tinted" onClick={() => setMailed("")}>
            Use a different address
          </button>
        </div>
      ) : (
        <>
          {sync.me.signIn.email && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void work.run(async () => {
                  await sync.sendLink(email.trim());
                  setMailed(email.trim());
                });
              }}
            >
              <label>
                Email
                <input
                  type="email"
                  value={email}
                  required
                  autoComplete="email"
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                />
              </label>
              <button type="submit" className="primary" disabled={work.busy}>
                Email me a sign-in link
              </button>
              <p>New here? The link creates your account.</p>
            </form>
          )}
          <fieldset disabled={work.busy}>
            <Row
              icon={Fingerprint}
              label="Create an account with a passkey"
              sub="No email. If you lose all your passkeys, we can’t restore access."
              act={() =>
                work.run(async () => {
                  await sync.passkeyStart();
                  work.say(
                    "Account created. Your games and puzzle progress will sync.",
                  );
                })
              }
            />
            <Row
              icon={KeyRound}
              label="Sign in with a passkey"

              act={() => work.run(sync.passkeySignIn)}
            />
          </fieldset>
        </>
      )}
    </>
  );
}

export function Keys({ sync, work }: { sync: Sync; work: Work }) {
  const [keys, setKeys] = useState<ApiKey[] | null>(null);
  // A name is already there, so one press makes a key.
  const [keyName, setKeyName] = useState("My agent");
  const [keyMay, setKeyMay] = useState(keyScopes.map((k) => k.id));
  // A key just made: shown once, here, and never again.
  const [made, setMade] = useState<ApiKey | null>(null);
  useEffect(() => {
    sync
      .keys()
      .then(setKeys, () => work.fail(new Error("Couldn’t load your keys.")));
  }, []);
  const copy = (text: string, done: string) =>
    navigator.clipboard.writeText(text).then(
      () => work.say(done),
      () => work.fail(new Error("Couldn’t copy. Select the text instead.")),
    );
  return (
    <>
      <p>
        Choose what a trusted agent can read. A key can’t play moves, change
        games or delete anything.{" "}
        <a href="/agents.md" target="_blank" rel="noreferrer">
          How the API works
        </a>
      </p>
      {made?.key && (
        <div className="code key">
          <strong>Copy this key now</strong>
          <code>{made.key}</code>
          <p>
            Moku shows the key only once and keeps only its fingerprint.
          </p>
          <div className="actions stacked">
            <button onClick={() => copy(made.key!, "Key copied.")}>
              <Copy />
              Copy key
            </button>
            <button
              onClick={() =>
                copy(
                  forAgent(made.scopes),
                  "Instructions copied without the key.",
                )
              }
            >
              <Copy />
              Copy instructions only
            </button>
            <button
              onClick={() =>
                copy(
                  forAgent(made.scopes, made.key),
                  "Instructions and key copied. Share only with a trusted agent.",
                )
              }
            >
              <Copy />
              Copy instructions with key
            </button>
          </div>
          {work.notice && <p role="status">{work.notice}</p>}
        </div>
      )}
      <h3>Your keys</h3>
      {keys === null ? (
        <p>Loading…</p>
      ) : keys.length ? (
        <ul className="keys">
          {keys.map((k) => (
            <li key={k.id}>
              <span>
                {k.name}
                <small>
                  {k.start}… · made {dated(k.created)} ·{" "}
                  {k.used ? "last used " + dated(k.used) : "never used"}
                </small>
                <small>
                  Reads:{" "}
                  {keyScopes
                    .filter((x) => k.scopes.includes(x.id))
                    .map((x) => x.name)
                    .join(" · ")}
                </small>
              </span>
              <button
                className="plain tinted"
                aria-label={"Revoke " + k.name}
                disabled={work.busy}
                onClick={() =>
                  work.run(async () => {
                    await sync.revokeKey(k.id);
                    if (made?.id === k.id) setMade(null);
                    setKeys(await sync.keys());
                  })
                }
              >
                <Trash2 />
                Revoke
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p>No keys yet.</p>
      )}
      <h3>New key</h3>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void work.run(async () => {
            work.say("");
            setMade(await sync.createKey(keyName.trim(), keyMay));
            setKeyName("My agent");
            setKeys(await sync.keys());
          });
        }}
      >
        <label>
          Name
          <input
            value={keyName}
            required
            maxLength={32}
            autoComplete="off"
            onChange={(e) => setKeyName(e.target.value)}
            placeholder="My agent"
          />
        </label>
        <fieldset className="checks">
          <legend>It may read</legend>
          {keyScopes.map((k) => (
            <label key={k.id}>
              <input
                type="checkbox"
                checked={keyMay.includes(k.id)}
                disabled={k.id === "analysis" && !keyMay.includes("games")}
                onChange={(e) =>
                  setKeyMay(
                    e.target.checked
                      ? [...keyMay, k.id]
                      : keyMay.filter(
                          (x) =>
                            x !== k.id &&
                            !(k.id === "games" && x === "analysis"),
                        ),
                  )
                }
              />
              {k.name}
              {k.id === "analysis" &&
                !keyMay.includes("games") &&
                " (requires game history)"}
            </label>
          ))}
        </fieldset>
        <button
          type="submit"
          className="primary"
          disabled={work.busy || !keyMay.length}
        >
          Create key
        </button>
      </form>
    </>
  );
}
