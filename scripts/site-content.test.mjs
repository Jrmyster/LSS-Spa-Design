import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { validateContent, siteRoot } from "./validate-site-content.mjs";
import previewWorker from "../cloudflare/preview-worker.mjs";

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lss-content-"));
  fs.mkdirSync(path.join(root, "src"));
  fs.cpSync(path.join(siteRoot, "src/content"), path.join(root, "src/content"), { recursive: true });
  fs.mkdirSync(path.join(root, "public/images"), { recursive: true });
  fs.cpSync(path.join(siteRoot, "public/images/promotions"), path.join(root, "public/images/promotions"), { recursive: true });
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return {
    root,
    edit(name, change) {
      const file = path.join(root, "src/content", `${name}.json`);
      const data = JSON.parse(fs.readFileSync(file, "utf8"));
      change(data);
      fs.writeFileSync(file, JSON.stringify(data));
    },
  };
}

test("valid edits, retired offers and reordered services are accepted", (t) => {
  const f = fixture(t);
  f.edit("business", data => { data.hours[0].opens = "15:00"; data.phone = "+12625550123"; });
  f.edit("promotions", data => { data.items[0].enabled = false; data.items.reverse(); });
  f.edit("services", data => data.facials.reverse());
  assert.equal(validateContent(f.root), true);
});

test("a deleted image prevents a broken promotion from deploying", (t) => {
  const f = fixture(t);
  fs.unlinkSync(path.join(f.root, "public/images/promotions/gift-certificates.jpg"));
  assert.throws(() => validateContent(f.root), /image is missing/);
});

test("invalid hours and missing linked services stop deployment", (t) => {
  const f = fixture(t);
  f.edit("business", data => { data.hours[0].opens = "20:00"; data.hours[0].closes = "14:00"; });
  f.edit("services", data => { data.facials = data.facials.filter(row => row.id !== "facials-4"); });
  assert.throws(() => validateContent(f.root), /close after it opens[\s\S]*Keep linked service facials-4/);
});

test("preview never submits coupons, reports success or exposes customer data", async () => {
  for (const [url, method] of [["/api/coupons/claim", "POST"], ["/api/coupons/claims", "GET"], ["/api/analytics/stats", "GET"]]) {
    const response = await previewWorker.fetch(new Request(`https://preview.example${url}`, { method }), {});
    assert.equal(response.status, 503);
    const data = await response.json();
    assert.equal(data.ok, false);
    assert.match(data.error, /preview/);
  }
});

test("preview passes website requests through to the existing assets", async () => {
  const request = new Request("https://preview.example/menu");
  const response = await previewWorker.fetch(request, { ASSETS: { fetch: (received) => {
    assert.equal(received, request);
    return new Response("existing website");
  } } });
  assert.equal(await response.text(), "existing website");
});
