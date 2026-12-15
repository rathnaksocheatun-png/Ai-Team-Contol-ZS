import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";

const htmlUrl = new URL("../web/index.html", import.meta.url);
const jsUrl = new URL("../web/app.js", import.meta.url);
const cssUrl = new URL("../web/vanta-green.css", import.meta.url);
const specUrl = new URL("./DESIGN_SLIDE_FEATURE_SPEC_PHASE67.md", import.meta.url);

test("Design Slide is exposed as one workspace navigation tab", async () => {
  const html = await readFile(htmlUrl, "utf8");
  assert.match(html, /id="nav-design-slide"[^>]*href="#paid-access"[^>]*data-paid-feature="design_slide"[^>]*>[\s\S]*?Design Slide/);
  assert.match(html, /<section[^>]+id="design-slide"/);
  assert.match(html, /id="design-slide-prompt"/);
  assert.match(html, /id="design-slide-animation"/);
});

test("prototype accepts bounded PDF and PPTX files but never enables fake generation", async () => {
  const html = await readFile(htmlUrl, "utf8");
  const js = await readFile(jsUrl, "utf8");
  assert.match(html, /accept="\.pptx,\.pdf,application\/pdf,application\/vnd\.openxmlformats-officedocument\.presentationml\.presentation"/);
  assert.match(html, /id="design-slide-generate"[^>]*disabled/);
  assert.match(js, /const maxBytes=50\*1024\*1024/);
  assert.match(js, /isZipContainer/);
  assert.match(js, /isPdfSignature/);
  assert.match(js, /PDF to new editable slides/);
  assert.match(js, /fileName\.endsWith\("\.pdf"\)/);
  assert.match(js, /designSlideGenerate\.disabled=true/);
  const featureCode = js.slice(js.indexOf("// Phase 67: local-only Design Slide prototype."));
  assert.doesNotMatch(featureCode, /\bfetch\s*\(|\bFormData\b|XMLHttpRequest/);
});

test("Design Slide frontend JavaScript parses successfully", async () => {
  execFileSync(process.execPath, ["--check", jsUrl.pathname], { stdio: "pipe" });
});

test("Design Slide styling and product contract include preservation gates", async () => {
  const css = await readFile(cssUrl, "utf8");
  const spec = await readFile(specUrl, "utf8");
  assert.match(css, /Phase 67 — Design Slide workspace/);
  assert.match(spec, /Never overwrite the uploaded original/);
  assert.match(spec, /block the final export/);
  assert.match(spec, /editable PowerPoint/);
  assert.match(spec, /PDF-to-Slides/);
  assert.match(spec, /Render page images/);
  assert.match(spec, /OCR for scanned pages/);
  assert.match(spec, /Future feature ideas mentioned by the user are intentionally not added to scope/);
});
