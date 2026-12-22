// Sign-in, on Better Auth over Moku's own D1 database: a one-time link by
// email, passkeys once signed in, and personal API keys for a player's agent.
import { betterAuth } from "better-auth";
import { magicLink } from "better-auth/plugins";
import { passkey } from "@better-auth/passkey";
import { apiKey } from "@better-auth/api-key";

export interface AuthEnv {
  DB: D1Database;
  /** Signs session cookies. Sign-in is off until it is set. */
  BETTER_AUTH_SECRET?: string;
  /** Cloudflare Email Sending, and the address sign-in links come from. */
  EMAIL?: SendEmail;
  EMAIL_FROM?: string;
}
/** What a personal API key may read. */
export const scopes = {
  profile: "Profile and rank",
  games: "Game history and moves",
  analysis: "KataGo analysis of your games",
} as const;
export type Scope = keyof typeof scopes;

export type Mail = (to: string, link: string) => Promise<unknown>;
const post =
  (env: AuthEnv): Mail =>
  (to, link) =>
    env.EMAIL!.send({
      from: { email: env.EMAIL_FROM!, name: "Moku" },
      to,
      subject: "Your Moku sign-in link",
      text: `Open this link to sign in to Moku. It works once, for the next ten minutes.\n\n${link}\n\nIf you didn't ask for it, you can ignore this email.`,
      html: `<p>Open this link to sign in to Moku. It works once, for the next ten minutes.</p><p><a href="${link}">Sign in to Moku</a></p><p>If you didn't ask for it, you can ignore this email.</p>`,
    });

/** An account made with a passkey alone has no address. Better Auth wants one
 * on every user, so these get a stand-in that can never receive mail. */
const nowhere = "@passkey.invalid";
const fresh = "new:";
/** The address a person gave, if they gave one. */
export const address = (email: string) =>
  email.endsWith(nowhere) ? null : email;

/** Whether this deployment can sign people in, and whether by email. */
export const signIn = (env: AuthEnv) => ({
  on: !!env.BETTER_AUTH_SECRET,
  email: !!(env.BETTER_AUTH_SECRET && env.EMAIL && env.EMAIL_FROM),
});

/** `origin` is the public address people use; `arrives` is the address
 * requests reach the Worker on when a proxy in front renames it. */
export function auth(
  env: AuthEnv,
  origin: string,
  arrives = origin,
  mail: Mail = post(env),
) {
  return betterAuth({
    database: env.DB,
    secret: env.BETTER_AUTH_SECRET,
    baseURL: origin,
    trustedOrigins: [origin, arrives],
    basePath: "/api/auth",
    session: { expiresIn: 60 * 60 * 24 * 90, updateAge: 60 * 60 * 24 },
    rateLimit: { enabled: true, storage: "database" },
    advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
    telemetry: { enabled: false },
    plugins: [
      magicLink({
        expiresIn: 600,
        storeToken: "hashed",
        // Per network address: a table of friends on one Wi-Fi can all sign in.
        rateLimit: { window: 60, max: 10 },
        sendMagicLink: ({ email, url }) => mail(email, url).then(() => {}),
      }),
      passkey({
        rpID: new URL(origin).hostname,
        rpName: "Moku",
        registration: {
          // A guest can make an account with a passkey and nothing else. The
          // account is only created once the passkey has proved itself.
          requireSession: false,
          resolveUser: () => ({
            id: fresh + crypto.randomUUID(),
            name: "Moku",
          }),
          afterVerification: async ({ ctx, user }) => {
            if (!user.id.startsWith(fresh)) return;
            const made = await ctx.context.internalAdapter.createUser(
              {
                name: "",
                email: crypto.randomUUID() + nowhere,
                emailVerified: false,
              },
              { method: "passkey" },
            );
            return { userId: made.id };
          },
        },
      }),
      apiKey({
        defaultPrefix: "moku_",
        requireName: true,
        // An agent reading a game history: generous, but not a firehose.
        rateLimit: { enabled: true, timeWindow: 60_000, maxRequests: 120 },
      }),
    ],
  });
}
export type Auth = ReturnType<typeof auth>;
