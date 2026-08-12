import { existsSync } from "node:fs";
import vinext from "vinext";
import { defineConfig } from "vite";

export default defineConfig(async ({ command }) => {
  // Keep Wrangler and Miniflare state inside the project when the Cloudflare
  // build plugin loads under restricted development environments.
  process.env.WRANGLER_WRITE_LOGS ??= "false";
  process.env.WRANGLER_LOG_PATH ??= ".wrangler/logs";
  process.env.MINIFLARE_REGISTRY_PATH ??= ".wrangler/registry";

  const plugins = [vinext()];

  // The Cloudflare plugin is only required for Worker output during production builds.
  if (command === "build") {
    const { cloudflare } = await import("@cloudflare/vite-plugin");
    const configPath = existsSync("./wrangler.jsonc") ? "./wrangler.jsonc" : "./wrangler.example.jsonc";
    plugins.push(
      cloudflare({
        configPath,
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
      }),
    );
  }

  return { plugins };
});
