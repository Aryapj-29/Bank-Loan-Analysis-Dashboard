import assert from "node:assert/strict";
import { stat } from "node:fs/promises";
import test from "node:test";

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request("http://localhost/", { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("server-renders the bank loan dashboard", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>Bank Loan Analysis Dashboard<\/title>/i);
  assert.match(html, /Upload Excel or CSV/);
  assert.match(html, /Portfolio performance/);
  assert.match(html, /Applications, approvals and risk/);
  assert.match(html, /Test different portfolio profiles/);
  assert.match(html, /data-testid="filter-status"/);
  assert.match(html, /href="\/Bank_Loan_Analysis_Dashboard\.xlsx"/);
});

test("ships all upload-ready synthetic Excel datasets", async () => {
  const files = [
    "Bank_Loan_Analysis_Dashboard.xlsx",
    "sample-datasets/Prime_Retail_Loans.xlsx",
    "sample-datasets/Balanced_Loan_Portfolio.xlsx",
    "sample-datasets/Higher_Risk_Loans.xlsx",
  ];

  for (const file of files) {
    const info = await stat(new URL(`../public/${file}`, import.meta.url));
    assert.ok(info.isFile(), `${file} should be a file`);
    assert.ok(info.size > 100_000, `${file} should contain workbook data`);
  }

  const html = await (await render()).text();
  assert.match(html, /href="\/sample-datasets\/Prime_Retail_Loans\.xlsx"/);
  assert.match(html, /href="\/sample-datasets\/Balanced_Loan_Portfolio\.xlsx"/);
  assert.match(html, /href="\/sample-datasets\/Higher_Risk_Loans\.xlsx"/);
});
