// Runs only in a fresh disposable PostgreSQL schema. Never sends emails.
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
const require = createRequire(new URL('../../lib/db/package.json', import.meta.url));
const { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const schema = 'lss_test_' + randomBytes(6).toString('hex');
const password = randomBytes(32).toString('hex');
const secret = randomBytes(32).toString('hex');
const port = 19874;
const base = `http://127.0.0.1:${port}`;
let child;
const env = { ...process.env, PGOPTIONS: `-c search_path=${schema}`, ADMIN_PASSWORD: password, SESSION_SECRET: secret, NODE_ENV: 'production', LOG_LEVEL: 'silent', LEGACY_READ_ONLY: 'false', PORT: String(port), EMAIL_USER: '', EMAIL_PASS: '' };
async function stop() { if (child && child.exitCode === null) { const stopped = new Promise(r => child.once('exit', r)); child.kill(); await stopped; } }
async function start(overrides = {}) {
  child = spawn(process.execPath, ['artifacts/api-server/dist/index.mjs'], { env: { ...env, ...overrides }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error('Test server exited');
    try { await fetch(base + '/api/healthz'); return; } catch { await new Promise(r => setTimeout(r, 100)); }
  }
  throw new Error('Test server did not start');
}
let count = 0;
const check = (value, expected) => { assert.equal(value, expected); count++; };
async function request(path, { body, cookie, origin, method } = {}) {
  return fetch(base + '/api' + path, { method: method ?? (body === undefined ? 'GET' : 'POST'), headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(cookie ? { Cookie: cookie } : {}), ...(origin ? { Origin: origin } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}
try {
  await pool.query(`CREATE SCHEMA ${schema}`);
  await start({ ADMIN_PASSWORD: '' });
  for (const p of ['/coupons/claims', '/giveaway/entries', '/analytics/stats', '/admin/session']) check((await request(p)).status, 503);
  await stop(); await start();
  for (const p of ['/coupons/claims', '/giveaway/entries', '/analytics/stats', '/admin/session']) check((await request(p)).status, 401);
  check((await request('/admin/login', { body: { password: 'invalid' } })).status, 401);
  check((await request('/admin/login', { body: { password }, origin: 'https://untrusted.example' })).status, 403);
  const login = await request('/admin/login', { body: { password } }); check(login.status, 200);
  const setCookie = login.headers.get('set-cookie');
  assert.match(setCookie, /HttpOnly/i); assert.match(setCookie, /Secure/i); assert.match(setCookie, /SameSite=Strict/i); count += 3;
  const cookie = setCookie.split(';')[0];
  check((await request('/admin/session', { cookie })).status, 200);
  check((await request('/coupons/claims', { cookie: cookie + 'bad' })).status, 401);
  check((await request('/giveaway/enter', { body: { name: 'Security Test', email: 'lss-security@example.invalid' } })).status, 200);
  check((await request('/giveaway/enter', { body: { name: 'Security Test', email: 'LSS-SECURITY@example.invalid' } })).status, 409);
  // SMTP credentials are removed from this isolated child process.
  const claims = await Promise.all(Array.from({ length: 4 }, () => request('/coupons/claim', { body: { name: 'Security Test', email: 'claim-security@example.invalid', coupon: 'REFER20' } }).then(r => r.json())));
  check(claims.filter(c => c.alreadyClaimed === false).length, 1);
  check((await (await request('/coupons/claims', { cookie })).json()).count, 1);
  check((await request('/coupons/claim', { body: { name: 'x', email: 'bad' } })).status, 400);
  await Promise.all(Array.from({ length: 25 }, () => request('/analytics/visit', { method: 'POST' })));
  check((await (await request('/analytics/stats', { cookie })).json()).visits, 25);
  await stop(); await start();
  check((await (await request('/giveaway/entries', { cookie })).json()).count, 1);
  check((await (await request('/coupons/claims', { cookie })).json()).count, 1);
  check((await (await request('/analytics/stats', { cookie })).json()).visits, 25);
  check((await request('/admin/logout', { cookie, method: 'POST', origin: 'https://untrusted.example' })).status, 403);
  check((await request('/admin/logout', { cookie, method: 'POST' })).status, 200);
  check((await request('/admin/session', { cookie })).status, 401);
  for (let i = 0; i < 22; i++) await request('/admin/login', { body: { password: 'invalid' } });
  check((await request('/admin/login', { body: { password } })).status, 429);
  await stop(); await start({ LEGACY_READ_ONLY: 'true' });
  for (const p of ['/coupons/claim', '/giveaway/enter', '/analytics/visit', '/analytics/booking-click']) {
    const response = await request(p, { method: 'POST' });
    check(response.status, 503); check(response.headers.get('retry-after'), '300');
  }
  check((await request('/healthz')).status, 200);
  console.log(`PASS: ${count} security, concurrency and restart-persistence checks; no emails sent.`);
} finally {
  await stop();
  await pool.query(`DROP SCHEMA ${schema} CASCADE`);
  await pool.end();
}
