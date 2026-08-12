import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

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

test("server-renders the local OCR workbench", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>Browser OCR \| 本地文字识别<\/title>/i);
  assert.match(html, /图片不上传/);
  assert.match(html, /原图/);
  assert.match(html, /识别结果/);
  assert.match(html, /Tiny/);
  assert.match(html, /Small/);
  assert.match(html, /Medium/);
  assert.doesNotMatch(html, /codex-preview|react-loading-skeleton|SkeletonPreview/);
  assert.doesNotMatch(html, /\/api\/upload|FormData/);
});

test("keeps model resources and product docs explicit", async () => {
  const [manifest, deploymentConfig, wranglerConfig, gitignore, readme, prd, design, development, packageJson, viteConfig, page, lineLayout, models, engine] = await Promise.all([
    readFile(new URL("public/models/manifest.example.json", root), "utf8"),
    readFile(new URL("deployment.config.json.example", root), "utf8"),
    readFile(new URL("wrangler.example.jsonc", root), "utf8"),
    readFile(new URL(".gitignore", root), "utf8"),
    readFile(new URL("README.md", root), "utf8"),
    readFile(new URL("docs/PRD.md", root), "utf8"),
    readFile(new URL("docs/TECHNICAL-DESIGN.md", root), "utf8"),
    readFile(new URL("docs/DEVELOPMENT.md", root), "utf8"),
    readFile(new URL("package.json", root), "utf8"),
    readFile(new URL("vite.config.ts", root), "utf8"),
    readFile(new URL("app/page.tsx", root), "utf8"),
    readFile(new URL("app/ocr/line-layout.ts", root), "utf8"),
    readFile(new URL("app/ocr/models.ts", root), "utf8"),
    readFile(new URL("app/ocr/engine.ts", root), "utf8"),
  ]);

  const parsed = JSON.parse(manifest);
  assert.deepEqual(Object.keys(parsed.models).sort(), ["medium", "small", "tiny"]);
  assert.deepEqual(Object.values(parsed.models).map((model) => model.recMaxWidth), [1600, 1600, 1600]);
  assert.equal(JSON.parse(deploymentConfig).siteDomain, "ocr.example.com");
  assert.match(wranglerConfig, /ocr\.example\.com/);
  assert.match(gitignore, /^\/deployment\.config\.json$/m);
  assert.match(gitignore, /^\/wrangler\.jsonc$/m);
  assert.match(gitignore, /^\/public\/models\/manifest\.json$/m);
  assert.match(readme, /不上传用户图片/);
  assert.match(prd, /FR-02/);
  assert.match(design, /Cloudflare R2/);
  assert.match(development, /NEXT_PUBLIC_OCR_MODEL_BASE_URL/);
  assert.match(packageJson, /"onnxruntime-web"/);
  assert.match(packageJson, /"dev": "vinext dev --port 3003"/);
  assert.match(packageJson, /"start": "vinext start --port 3003"/);
  assert.match(packageJson, /"configure:deployment": "node scripts\/sync-deployment-config\.mjs"/);
  assert.match(packageJson, /"test:ocr-sample": "python scripts\/verify-snipaste-ocr\.py"/);
  assert.match(viteConfig, /if \(command === "build"\)/);
  assert.match(viteConfig, /plugins\.push\(\s*cloudflare\(/);
  assert.match(page, /new BrowserOcrEngine/);
  assert.match(page, /groupOcrItemsByLine/);
  assert.match(page, /按原图行/);
  assert.doesNotMatch(page, /privacy-badge/);
  assert.match(page, /dropzone-upload-trigger/);
  assert.match(page, /aria-label="选择图片"/);
  assert.match(lineLayout, /export function groupOcrItemsByLine/);
  assert.match(lineLayout, /overlapRatio >= 0\.45/);
  assert.match(lineLayout, /left\.box\[0\] - right\.box\[0\]/);
  assert.match(models, /recMaxWidth: 1600/);
  assert.match(engine, /Math\.round\(box\.height \* 0\.5\)/);
  assert.match(engine, /const canvas = createCanvas\(width, descriptor\.recInputHeight\)/);
  await assert.rejects(access(new URL("app/_sites-preview/SkeletonPreview.tsx", root)));
  await access(new URL("examples/ocr-slow-down/snipaste-slow-down.png", root));
  await access(new URL("examples/ocr-slow-down/expected.txt", root));
});

test("keeps runtime assets and failure status independent from the toolbar", async () => {
  const [models, engine, styles] = await Promise.all([
    readFile(new URL("app/ocr/models.ts", root), "utf8"),
    readFile(new URL("app/ocr/engine.ts", root), "utf8"),
    readFile(new URL("app/globals.css", root), "utf8"),
  ]);

  assert.doesNotMatch(models, /manifest\.ortBaseUrl \|\| "\/ort\/"/);
  assert.match(engine, /const ortBaseUrl = resolveOrtBaseUrl\(this\.manifest\);\s+if \(ortBaseUrl\) ort\.env\.wasm\.wasmPaths = ortBaseUrl;/);
  assert.match(styles, /\.control-panel\s*{\s*display:\s*grid;/);
  assert.match(styles, /\.status-row\s*{[\s\S]*?grid-column:\s*1\s*\/\s*-1;/);
  assert.match(styles, /\.status-row\s*{[\s\S]*?overflow-wrap:\s*anywhere;/);
  assert.doesNotMatch(styles, /\.privacy-badge/);
  assert.match(styles, /\.dropzone-upload-trigger:focus-visible/);
});
