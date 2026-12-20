import type { Checkpoint } from "./rank";

export function checkpoint(db: D1Database, account: string) {
  return db
    .prepare("SELECT grade, updated FROM placement WHERE account = ?")
    .bind(account)
    .first<Checkpoint>();
}

export async function saveCheckpoint(
  db: D1Database,
  account: string,
  value: unknown,
) {
  const x = value as Checkpoint | null;
  if (
    !x ||
    !Number.isInteger(x.grade) ||
    x.grade < 0 ||
    x.grade > 25 ||
    !Number.isSafeInteger(x.updated) ||
    x.updated < 1 ||
    x.updated > Date.now() + 60000
  )
    return false;
  await db
    .prepare(
      `INSERT INTO placement (account, grade, updated) VALUES (?, ?, ?)
    ON CONFLICT(account) DO UPDATE SET grade = excluded.grade, updated = excluded.updated
    WHERE excluded.updated > placement.updated`,
    )
    .bind(account, x.grade, x.updated)
    .run();
  return true;
}
