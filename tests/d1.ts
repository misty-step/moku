import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";

/** The real schema on in-memory SQLite, behind the slice of the D1 API Moku uses. */
export function d1() {
  const db = new DatabaseSync(":memory:");
  for (const file of readdirSync("migrations").sort())
    db.exec(readFileSync("migrations/" + file, "utf8"));
  const statement = (sql: string, args: (string | number | null)[] = []) => ({
    bind: (...next: (string | number | null)[]) => statement(sql, next),
    first: async () => db.prepare(sql).get(...args) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => ({ results: db.prepare(sql).all(...args) }),
  });
  return {
    prepare: (sql: string) => statement(sql),
    batch: async (list: ReturnType<typeof statement>[]) =>
      Promise.all(list.map((s) => s.all())),
  } as unknown as D1Database;
}
