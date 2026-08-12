import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = process.cwd();
const configPath = resolve(root, "deployment.config.json");
const manifestTemplatePath = resolve(root, "public/models/manifest.example.json");
const manifestPath = resolve(root, "public/models/manifest.json");
const wranglerPath = resolve(root, "wrangler.jsonc");

function configurationError(message) {
  throw new Error(`部署配置无效：${message}`);
}

function requiredString(config, key) {
  const value = config[key];
  if (typeof value !== "string" || !value.trim()) configurationError(`缺少 ${key}`);
  return value.trim();
}

function normalizeDomain(value) {
  const domain = value.trim().replace(/^https?:\/\//i, "").replace(/\/$/, "");
  if (!/^[a-z0-9.-]+$/i.test(domain) || domain.startsWith(".") || domain.endsWith(".")) {
    configurationError("siteDomain 必须是域名，不含协议或路径");
  }
  return domain;
}

function normalizeUrl(value, key) {
  let url;
  try {
    url = new URL(value);
  } catch {
    configurationError(`${key} 必须是完整的 http(s) URL`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    configurationError(`${key} 必须使用 http 或 https`);
  }
  return url.toString().replace(/\/$/, "");
}

function normalizeWorkerName(value) {
  if (!/^[a-z0-9][a-z0-9-]{0,62}$/i.test(value)) {
    configurationError("workerName 只能包含字母、数字和连字符");
  }
  return value;
}

async function readJson(path, label) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (path === configPath && error && typeof error === "object" && error.code === "ENOENT") {
      throw new Error("找不到 deployment.config.json。请先复制 deployment.config.json.example 并填入自己的域名。");
    }
    throw new Error(`无法读取 ${label}：${error instanceof Error ? error.message : String(error)}`);
  }
}

const config = await readJson(configPath, "部署配置");
const workerName = normalizeWorkerName(requiredString(config, "workerName"));
const siteDomain = normalizeDomain(requiredString(config, "siteDomain"));
const modelBaseUrl = normalizeUrl(requiredString(config, "modelBaseUrl"), "modelBaseUrl");
const ortBaseUrl = `${normalizeUrl(requiredString(config, "ortBaseUrl"), "ortBaseUrl")}/`;
const manifestTemplate = await readJson(manifestTemplatePath, "模型清单模板");

const manifest = {
  ...manifestTemplate,
  baseUrl: modelBaseUrl,
  ortBaseUrl,
};

const wrangler = {
  $schema: "./node_modules/wrangler/config-schema.json",
  name: workerName,
  main: "./worker/index.ts",
  compatibility_date: "2026-08-11",
  compatibility_flags: ["nodejs_compat"],
  workers_dev: true,
  routes: [{ pattern: siteDomain, custom_domain: true }],
  observability: { enabled: true },
};

await Promise.all([
  writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`),
  writeFile(wranglerPath, `${JSON.stringify(wrangler, null, 2)}\n`),
]);

console.log("已生成本地部署配置：wrangler.jsonc、public/models/manifest.json");
