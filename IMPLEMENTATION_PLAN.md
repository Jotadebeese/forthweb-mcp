# ForthWeb MCP — Implementation Plan & Release Runbook

`forthweb-mcp` brings [ForthWeb](https://forthweb.dev) utilities into AI coding agents (Antigravity, Claude Code, Codex CLI, Cursor, VS Code, Windsurf) as a local-first **Model Context Protocol (MCP)** server distributed via `npx -y forthweb-mcp`.

---

## Core Architecture & Non-Negotiable Invariants

1. **Stdio-Only JSON-RPC:** `stdout` belongs exclusively to the MCP transport (`StdioServerTransport`). Never write `console.log` anywhere in `src/` — route all logs through `src/lib/logger.ts` (`process.stderr`).
2. **Local File Paths, Never Base64 Blobs:** Media tools take `inputPath` + optional `outputPath` and return compact structured JSON (`outputPath`, `beforeBytes`, `afterBytes`, `savedPercent`, `width`, `height`, `durationMs`). Agents save thousands of context tokens and files stay off external servers.
3. **Root Scoping:** Enforce `--root <dir>` CLI boundaries and client `roots/list` checks (including realpath/symlink checks where applicable) so reads and writes cannot escape allowed project directories.
4. **Non-Destructive Defaults + Atomic Writes:** Never overwrite `inputPath` or any existing destination file unless `overwrite: true` is explicitly passed. Always write to a staging temp file and rename atomically.
5. **Tiny Package Footprint:** Bundle TypeScript into ESM `dist/index.js` via `tsup`, keep native addons (`sharp`, `onnxruntime-node`) external in `dependencies`, and never ship 50–180 MB ONNX models inside the npm tarball.

---

## Phased Roadmap

### Phase 1 — Core MCP Server, `generate_secret`, `optimize_image` (Done in this scaffold)

- [x] Standalone ESM/TypeScript repository (`Node >= 20`), MIT license, `SECURITY.md`, `AGENTS.md`.
- [x] `src/lib/logger.ts` — `stderr`-only logger.
- [x] `src/lib/paths.ts` — case-safe cross-OS (Windows/macOS/Linux) root boundary guard and non-destructive output naming.
- [x] `src/lib/model-cache.ts` — OS cache path resolver (`~/.cache/forthweb/models` / `%LOCALAPPDATA%\forthweb\models`) and pinned engine metadata (`isnet`, `ormbg`, `modnet`).
- [x] `src/tools/generate-secret.ts` — `node:crypto` CSPRNG secrets: RFC 9562 `uuid-v7`, `uuid-v4`, `api-key` (`hex` / `base64url`), and `password`.
- [x] `src/tools/optimize-image.ts` — `sharp` optimizer (WebP, AVIF, JPEG, PNG, auto-EXIF `.rotate()`, inside resize without enlargement, metadata stripping, atomic temp-file swap).
- [x] `src/server.ts` + `src/index.ts` — `@modelcontextprotocol/sdk` `McpServer` (`registerTool` + `zod`), MCP tool annotations (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`), `doctor` command, `--root`, `--version`, `--help`.
- [x] Multi-provider distribution files (`server.json`, `skills/forthweb/SKILL.md`, `.claude-plugin/marketplace.json`, `plugins/claude/*`, `plugins/antigravity/*`, `.github/workflows/{ci,release}.yml`).
- [x] Verification suite (`tests/invariants.test.mjs` + `tests/mcp-e2e.test.mjs` spawning real `dist/index.js` over stdio).

---

### Phase 2 — Local AI Background Remover (`remove_background`)

Goal: Bring ForthWeb's browser ONNX cutout engines to coding agents with zero Python/`rembg` setup.

1. **Add dependency:** `onnxruntime-node` (kept `external` in `tsup.config.ts`). Note: keep `sharp` as the image tensor decoder/encoder so zero Canvas/Browser DOM globals are needed.
2. **Complete `src/lib/model-cache.ts` download pipeline:**
   - Pin exact HuggingFace ONNX file URLs + **SHA-256 checksums** for ForthWeb's 3 engines:
     - `general` (`isnet`, default): `xrds/isnet-general-onnx-int8`
     - `studio` (`ormbg`): `onnx-community/ormbg-ONNX`
     - `portrait` (`modnet`): `Xenova/modnet`
   - Support `FORTHWEB_MODEL_DIR` / `--model-dir` for air-gapped environments.
   - Stream download to `<model>.onnx.tmp`, verify SHA-256, then atomic rename.
   - Emit MCP `notifications/progress` during first-time weight download if the client passes `_meta.progressToken`.
3. **Implement `src/tools/remove-bg.ts`:**
   - Pre-process input via `sharp` into normalized `Float32Array` CHW tensor (`1024x1024` for IS-Net/ORMBG, `512x512` for MODNet).
   - Run inference with `onnxruntime-node` (CPU EP cleanly by default; optional DirectML/CoreML acceleration later).
   - Post-process alpha matte: optional morphological erode/feather edge refinement and PNG/WebP output (`<stem>-cutout.png` by default).
   - Return structured metrics: `{ outputPath, engine, cachedModelUsed, width, height, durationMs }`.
4. **Tests:** Add mocked/fixture unit tests for tensor normalization & SHA-256 mismatch rejection, plus an optional live-cache E2E smoke test.

---

### Phase 3 — Public Release (`v0.1.0`) & Ecosystem Listings

1. **Create public GitHub repo:** `Jotadebeese/forthweb-mcp` and push `main`.
2. **Verify cross-OS CI:** Confirm `.github/workflows/ci.yml` passes on `ubuntu-latest`, `macos-latest`, and `windows-latest`.
3. **Configure npm Trusted Publishing (OIDC):**
   - Publish `0.1.0` once manually (`npm publish --access public`) OR configure Trusted Publisher on npmjs.com for `Jotadebeese/forthweb-mcp` -> workflow `release.yml`.
   - From then on, `git tag v0.1.0 && git push --tags` runs `npm publish --provenance --access public` automatically with a verified provenance badge.
4. **Publish to Official MCP Registry (`registry.modelcontextprotocol.io`):**
   - `package.json` already contains `"mcpName": "io.github.jotadebeese/forthweb-mcp"` matching `server.json`.
   - Install `mcp-publisher`, authenticate with GitHub (`mcp-publisher login github`), validate `server.json`, and run `mcp-publisher publish`.
5. **Cross-agent skill & plugin installs:**
   - Claude Code marketplace via `/plugin marketplace add Jotadebeese/forthweb-mcp`.
   - OpenAI Codex / Gemini CLI / Cursor skills via `npx skills add Jotadebeese/forthweb-mcp`.
   - Add a **"For Agents (MCP)"** block on `https://forthweb.dev` linking to GitHub + copy-paste install commands.

---

### Phase 4 — `v0.2.0` Video Compressor (`compress_video`) & MCP App Preview

1. **Implement `src/tools/compress-video.ts`:**
   - Locate `ffmpeg` via `FFMPEG_PATH` or `PATH` (clean actionable install message if absent — no forced 80 MB download).
   - Support presets (`web-balanced`, `fit-under-mb`, `trim-only`), codec (`h264`, `vp9`), `maxSizeMb`, `startSec`/`endSec`, `stripAudio`, H.264 `+faststart`.
   - Stream `ffmpeg -progress pipe:1` progress updates into MCP `notifications/progress`.
2. **Optional MCP App UI:** Attach a tiny interactive before/after image comparison & size-savings card for clients supporting MCP Apps (Antigravity, Claude Desktop) while preserving clean plain JSON + text fallback for CLI agents.

---

## Step-by-Step Publishing & User Install Reference

### Maintainer Release Commands

```bash
# 1. Verify locally
npm run verify
node dist/index.js doctor

# 2. First-time npm publish (if Trusted Publishing OIDC isn't bound yet)
npm login
npm publish --access public

# 3. Tag-based CI release with npm Provenance
git tag v0.1.0
git push origin v0.1.0

# 4. Register on Official MCP Registry (one-time per release)
mcp-publisher login github
mcp-publisher publish
```

### How End Users Install It

- **Any MCP client (generic):** command `npx`, args `["-y", "forthweb-mcp"]`
- **Antigravity:** add `"forthweb"` to MCP config or install `plugins/antigravity`
- **Claude Code CLI:** `claude mcp add forthweb -- npx -y forthweb-mcp` (or `/plugin marketplace add Jotadebeese/forthweb-mcp`)
- **OpenAI Codex CLI (`~/.codex/config.toml`):** `[mcp_servers.forthweb]` with `command = "npx"`, `args = ["-y", "forthweb-mcp"]`
- **Cross-agent Skill (`SKILL.md`):** `npx skills add Jotadebeese/forthweb-mcp`
