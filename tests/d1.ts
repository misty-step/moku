import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";

type Value = string | number | bigint | null;
/** The real schema on in-memory SQLite, behind the slice of the D1 API that
 * Moku and Better Auth's D1 dialect use. */
export function d1() {
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").sort())
    db.exec(readFileSync("migrations/" + file, "utf8"));
  const run = (sql: string, args: Value[]) => {
    const statement = db.prepare(sql);
    // Like D1, answer rows for a query and a change count for a write.
    const results = statement.all(...args);
    const changes = Number(
      (db.prepare("SELECT changes() AS n").get() as { n: number }).n,
    );
    return { results, success: true, meta: { changes, last_row_id: null } };
  };
  const statement = (sql: string, args: Value[] = []) => ({
    bind: (...next: Value[]) => statement(sql, next),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => run(sql, args),
    run: async () => run(sql, args),
  });
  return {
    prepare: (sql: string) => statement(sql),
    exec: async (sql: string) => db.exec(sql),
    batch: async (list: ReturnType<typeof statement>[]) =>
      Promise.all(list.map((s) => s.all())),
  } as unknown as D1Database;
}
