import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function walkTsFiles(dirPath) {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkTsFiles(full));
    } else if (entry.isFile() && entry.name.endsWith(".ts")) {
      files.push(full);
    }
  }
  return files;
}

test("stdio-safety: zero console.log calls under src/", () => {
  const srcFiles = walkTsFiles(path.join(ROOT_DIR, "src"));
  assert.ok(srcFiles.length > 0, "Expected TypeScript source files in src/");

  for (const file of srcFiles) {
    const content = fs.readFileSync(file, "utf8");
    assert.equal(
      /\bconsole\.log\s*\(/.test(content),
      false,
      `Found forbidden console.log in ${path.relative(ROOT_DIR, file)}`,
    );
  }
});

test("build artifact: dist/index.js exists and starts with #!/usr/bin/env node", () => {
  const distEntry = path.join(ROOT_DIR, "dist", "index.js");
  assert.equal(
    fs.existsSync(distEntry),
    true,
    "dist/index.js missing — run npm run build before tests",
  );
  const firstLine = fs.readFileSync(distEntry, "utf8").split(/\r?\n/)[0];
  assert.equal(firstLine, "#!/usr/bin/env node");
});

test("build artifact: dist/ui/studio.html is self-contained, CSP-safe, and under 10 MiB", () => {
  const studioHtmlPath = path.join(ROOT_DIR, "dist", "ui", "studio.html");
  assert.equal(
    fs.existsSync(studioHtmlPath),
    true,
    "dist/ui/studio.html missing — run npm run build before tests",
  );
  const stat = fs.statSync(studioHtmlPath);
  assert.ok(stat.size > 1000 && stat.size < 10 * 1024 * 1024);

  const html = fs.readFileSync(studioHtmlPath, "utf8");
  assert.match(html, /<!DOCTYPE html>/i);
  assert.match(html, /<script type="module">/i);
  assert.equal(/<(script|link)\b[^>]+(?:src|href)\s*=\s*["']https?:/i.test(html), false);
});

test("mcp-registry: package.json mcpName and version match server.json", () => {
  const pkg = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, "package.json"), "utf8"),
  );
  const serverJson = JSON.parse(
    fs.readFileSync(path.join(ROOT_DIR, "server.json"), "utf8"),
  );

  assert.equal(pkg.mcpName, serverJson.name);
  assert.equal(pkg.version, serverJson.version);
  assert.equal(serverJson.packages[0]?.identifier, pkg.name);
  assert.equal(serverJson.packages[0]?.version, pkg.version);
  assert.ok(
    typeof serverJson.description === "string" &&
      serverJson.description.length > 0 &&
      serverJson.description.length <= 100,
    `server.json description must be <= 100 chars (got ${serverJson.description?.length})`,
  );
});

test("manifests: all JSON manifests parse cleanly and Antigravity plugin uses allowed keys only", () => {
  const manifestPaths = [
    "server.json",
    ".claude-plugin/marketplace.json",
    "plugins/claude/.claude-plugin/plugin.json",
    "plugins/claude/.mcp.json",
    "plugins/antigravity/plugin.json",
    "plugins/antigravity/mcp_config.json",
  ];

  for (const relPath of manifestPaths) {
    const absPath = path.join(ROOT_DIR, relPath);
    assert.equal(fs.existsSync(absPath), true, `Missing manifest: ${relPath}`);
    JSON.parse(fs.readFileSync(absPath, "utf8"));
  }

  const agyPlugin = JSON.parse(
    fs.readFileSync(
      path.join(ROOT_DIR, "plugins/antigravity/plugin.json"),
      "utf8",
    ),
  );
  const allowedTopLevelKeys = new Set([
    "name",
    "displayName",
    "description",
    "version",
    "author",
    "homepage",
    "repository",
    "logo",
    "suggestedPrompts",
    "disabled",
  ]);

  for (const key of Object.keys(agyPlugin)) {
    assert.equal(
      allowedTopLevelKeys.has(key),
      true,
      `Unsupported top-level field in plugins/antigravity/plugin.json: ${key}`,
    );
  }

  if (typeof agyPlugin.logo === "string") {
    const logoPath = path.join(ROOT_DIR, "plugins/antigravity", agyPlugin.logo);
    assert.equal(
      fs.existsSync(logoPath),
      true,
      `plugins/antigravity/plugin.json logo not found on disk: ${agyPlugin.logo}`,
    );
  }
});
