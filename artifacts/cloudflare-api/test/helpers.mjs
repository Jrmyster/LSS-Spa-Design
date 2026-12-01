import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

export const schema = readFileSync(
  new URL("../migrations/0001_initial.sql", import.meta.url),
  "utf8",
);
export function database() {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON;" + schema);
  const statement = (sql, args = []) => ({
    bind: (...values) => statement(sql, values),
    async run() {
      const result = sqlite.prepare(sql).run(...args);
      return { success: true, meta: { changes: result.changes } };
    },
    async first() {
      return sqlite.prepare(sql).get(...args) ?? null;
    },
    async all() {
      return { success: true, results: sqlite.prepare(sql).all(...args) };
    },
    execute() {
      const stmt = sqlite.prepare(sql);
      if (stmt.columns().length)
        return {
          success: true,
          results: stmt.all(...args),
          meta: { changes: 0 },
        };
      const result = stmt.run(...args);
      return { success: true, results: [], meta: { changes: result.changes } };
    },
  });
  return {
    sqlite,
    prepare: (sql) => statement(sql),
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const results = statements.map((stmt) => stmt.execute());
        sqlite.exec("COMMIT");
        return results;
      } catch (error) {
        sqlite.exec("ROLLBACK");
        throw error;
      }
    },
  };
}

export const issuer = "https://lss-test.cloudflareaccess.com";
export const audience = "a".repeat(64);
export function environment(db) {
  return {
    DB: db,
    ACCESS_TEAM_DOMAIN: issuer,
    ACCESS_AUD: audience,
    PUBLIC_WRITES_ENABLED: "true",
    EMAIL_ENABLED: "false",
    GIVEAWAY_ENABLED: "false",
    ENABLED_COUPONS: "REFER20",
    CLAIM_LIMITER: {
      async limit() {
        return { success: true };
      },
    },
    EVENT_LIMITER: {
      async limit() {
        return { success: true };
      },
    },
    ASSETS: {
      async fetch() {
        return new Response("<html>asset</html>", {
          headers: { "content-type": "text/html" },
        });
      },
    },
  };
}
export function request(path, body, headers = {}) {
  return new Request(`https://spa.example${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      origin: "https://spa.example",
      "cf-connecting-ip": "192.0.2.1",
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
export const context = {
  waitUntil(promise) {
    promise.catch(() => {});
  },
};
