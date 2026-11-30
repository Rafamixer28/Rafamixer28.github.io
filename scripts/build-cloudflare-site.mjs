import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const output = resolve(root, "dist");
const staticFiles = [
  "index.html",
  "styles.css",
  "app.js",
  "site-config.js",
  "logo.png",
  "capa.png",
  "pix.png"
];

await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
for (const file of staticFiles) await cp(resolve(root, file), resolve(output, file));
await cp(resolve(root, "Imagens"), resolve(output, "Imagens"), { recursive: true });
await writeFile(
  resolve(output, "_routes.json"),
  JSON.stringify({ version: 1, include: ["/api/*"], exclude: [] }, null, 2),
  "utf8"
);

console.log("Cloudflare Pages output created in dist/ without the stock database or catalog seed.");
