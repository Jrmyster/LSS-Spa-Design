import { pgTable, text, jsonb, integer, timestamp } from "drizzle-orm/pg-core";

// Match durableStore.ts so publishing preserves existing runtime tables.
export const runtimeState = pgTable("lss_runtime_state", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
});
export const adminSessions = pgTable("lss_admin_sessions", {
  tokenHash: text("token_hash").primaryKey(),
  credentialVersion: text("credential_version").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});
export const requestLimits = pgTable("lss_request_limits", {
  key: text("key").primaryKey(),
  attempts: integer("attempts").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});
