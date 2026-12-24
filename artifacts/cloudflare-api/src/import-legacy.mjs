const quote = (value) => `'${String(value).replaceAll("'", "''")}'`;
const validEmail = (value) =>
  typeof value === "string" &&
  value.trim().length <= 254 &&
  /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value.trim()) &&
  !/[\u0000-\u001f\u007f]/.test(value);
const validText = (value, max) =>
  typeof value === "string" &&
  value.trim().length > 0 &&
  value.length <= max &&
  !/[\u0000-\u001f\u007f]/.test(value);

function normalizedRecords(rows, kind) {
  if (!Array.isArray(rows) || rows.length > 100000)
    throw new Error(`Invalid ${kind} export.`);
  const normalized = rows
    .map((row, index) => {
      const date = new Date(
        row?.[kind === "claims" ? "claimedAt" : "enteredAt"],
      );
      if (
        !validText(row?.id, 200) ||
        !validText(row?.name, 120) ||
        !validEmail(row?.email) ||
        !Number.isFinite(date.getTime())
      ) {
        throw new Error(
          `Invalid ${kind} record at index ${index}. No import was written.`,
        );
      }
      if (
        kind === "claims" &&
        !["MARCH20", "REFER20", "SPRING20"].includes(row.coupon)
      )
        throw new Error(`Unknown coupon at index ${index}.`);
      return {
        ...row,
        name: row.name.trim(),
        email: row.email.trim().toLowerCase(),
        date: date.toISOString(),
      };
    })
    .sort((a, b) => a.date.localeCompare(b.date));
  const unique = new Map();
  const ids = new Set();
  for (const row of normalized) {
    const key = kind === "claims" ? `${row.email}\n${row.coupon}` : row.email;
    if (unique.has(key)) continue; // Keep the earliest original claim/entry.
    if (ids.has(row.id)) throw new Error(`Conflicting IDs in ${kind} export.`);
    ids.add(row.id);
    unique.set(key, row);
  }
  return [...unique.values()];
}

export function buildLegacyImport({
  claims,
  giveaway,
  analytics,
  sourceId,
  now = new Date().toISOString(),
}) {
  if (!/^[a-zA-Z0-9_-]{1,100}$/.test(sourceId || ""))
    throw new Error(
      "Use a unique source ID containing letters, numbers, hyphens or underscores.",
    );
  if (
    ![analytics?.visits, analytics?.bookingClicks].every(
      (value) => Number.isSafeInteger(value) && value >= 0,
    )
  )
    throw new Error("Invalid analytics totals.");
  const cleanClaims = normalizedRecords(claims, "claims");
  const cleanGiveaway = normalizedRecords(giveaway, "giveaway");
  const sql = [
    "-- PRIVATE customer-data migration. Never commit this generated file.",
    "-- Re-runnable after interruption. No historical welcome emails are queued.",
  ];
  for (const row of cleanClaims)
    sql.push(
      `INSERT INTO coupon_claims(id, name, email, coupon, claimed_at) VALUES (${[row.id, row.name, row.email, row.coupon, row.date].map(quote).join(", ")}) ON CONFLICT(email, coupon) DO NOTHING;`,
    );
  for (const row of cleanGiveaway)
    sql.push(
      `INSERT INTO giveaway_entries(id, name, email, entered_at) VALUES (${[row.id, row.name, row.email, row.date].map(quote).join(", ")}) ON CONFLICT(email) DO NOTHING;`,
    );
  sql.push(
    `UPDATE analytics_totals SET visits = MAX(visits, ${analytics.visits}), booking_clicks = MAX(booking_clicks, ${analytics.bookingClicks}) WHERE id = 1 AND NOT EXISTS (SELECT 1 FROM legacy_imports WHERE source_id = ${quote(sourceId)});`,
  );
  sql.push(
    `INSERT OR IGNORE INTO legacy_imports(source_id, imported_at) VALUES (${quote(sourceId)}, ${quote(now)});`,
  );
  return {
    sql: sql.join("\n") + "\n",
    counts: {
      claims: cleanClaims.length,
      giveaway: cleanGiveaway.length,
      duplicateClaims: claims.length - cleanClaims.length,
      duplicateEntries: giveaway.length - cleanGiveaway.length,
      visits: analytics.visits,
      bookingClicks: analytics.bookingClicks,
    },
  };
}
