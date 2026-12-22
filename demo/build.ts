import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const OUT = join(ROOT, "dist-demo");
const base = process.env.DEMO_BASE ?? "/";

if (base !== "/") {
  console.error(`demo:build: DEMO_BASE must be "/" (got "${base}")`);
  process.exit(1);
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(join(OUT, "media"), { recursive: true });

const built = await Bun.build({
  entrypoints: [join(ROOT, "demo/main.ts")],
  outdir: OUT,
  naming: "demo.js",
  target: "browser",
  format: "esm",
  minify: true,
});

if (!built.success) {
  for (const log of built.logs) console.error(log);
  process.exit(1);
}

cpSync(join(ROOT, "public/style.css"), join(OUT, "style.css"));
cpSync(join(ROOT, "public/tokens.css"), join(OUT, "tokens.css"));
cpSync(join(ROOT, "public/fonts"), join(OUT, "fonts"), { recursive: true });
cpSync(join(ROOT, "demo/demo.css"), join(OUT, "demo.css"));
cpSync(join(ROOT, "demo/media"), join(OUT, "media"), { recursive: true });

const wasm = join(ROOT, "node_modules/sql.js/dist/sql-wasm.wasm");
if (!existsSync(wasm)) {
  console.error("demo:build: missing sql.js/dist/sql-wasm.wasm, run bun install");
  process.exit(1);
}
cpSync(wasm, join(OUT, "sql-wasm.wasm"));

let html = readFileSync(join(ROOT, "public/index.html"), "utf8");
const replacements: [string, string][] = [
  ["script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'"],
  ['<link rel="stylesheet" href="./style.css" />', '<link rel="stylesheet" href="./style.css" />\n    <link rel="stylesheet" href="./demo.css" />'],
  ['<script type="module" src="./app.ts"></script>', '<script type="module" src="./demo.js"></script>'],
];
for (const [from, to] of replacements) {
  if (!html.includes(from)) {
    throw new Error(`demo:build: public/index.html no longer contains ${from}`);
  }
  html = html.replace(from, to);
}
writeFileSync(join(OUT, "index.html"), html);

console.log(`demo:build: ${OUT}`);
