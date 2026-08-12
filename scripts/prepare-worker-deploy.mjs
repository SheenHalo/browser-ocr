import { readdir, rm } from "node:fs/promises";
import { join, resolve } from "node:path";

const assetsDirectory = resolve("dist/client");
const removedFiles = [];

async function removeBundledWasm(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  await Promise.all(entries.map(async (entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return removeBundledWasm(path);
    if (entry.isFile() && (entry.name.endsWith(".wasm") || entry.name.endsWith(".onnx"))) {
      await rm(path);
      removedFiles.push(path);
    }
  }));
}

await removeBundledWasm(assetsDirectory);
console.log(`Removed ${removedFiles.length} bundled ONNX/WASM file(s); the browser loads them from the R2 runtime URL.`);
