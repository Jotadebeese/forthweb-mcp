import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TEMPLATE_PATH = path.join(ROOT_DIR, "src", "ui", "studio.html");
const ENTRY_TS = path.join(ROOT_DIR, "src", "ui", "app.ts");
const OUT_DIR = path.join(ROOT_DIR, "dist", "ui");
const OUT_HTML = path.join(OUT_DIR, "studio.html");

const result = await esbuild.build({
  entryPoints: [ENTRY_TS],
  bundle: true,
  format: "esm",
  target: "es2022",
  minify: true,
  write: false,
});

const bundledJs = result.outputFiles[0]?.text;
if (!bundledJs) {
  throw new Error("esbuild produced empty output for src/ui/app.ts");
}

const templateHtml = await fs.readFile(TEMPLATE_PATH, "utf8");
const safeInlineScript = bundledJs.replace(/<\/script>/gi, "<\\/script>");
const marker = "<!-- __FORTHWEB_APP_SCRIPT__ -->";

if (!templateHtml.includes(marker)) {
  throw new Error(`Template ${TEMPLATE_PATH} missing ${marker} placeholder.`);
}

const finalHtml = templateHtml.replace(
  marker,
  () => `<script type="module">\n${safeInlineScript}\n</script>`,
);

await fs.mkdir(OUT_DIR, { recursive: true });
await fs.writeFile(OUT_HTML, finalHtml, "utf8");
