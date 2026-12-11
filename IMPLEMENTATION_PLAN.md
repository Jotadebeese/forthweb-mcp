# ForthWeb MCP — Implementation Plan & Release Runbook

`forthweb-mcp` brings [ForthWeb](https://forthweb.jotadebeese.com) utilities into AI coding agents (Antigravity, Claude Code, Codex CLI, Cursor, VS Code, Windsurf) as a local-first **Model Context Protocol (MCP)** server distributed via `npx -y forthweb-mcp`.

---

## Core Architecture & Non-Negotiable Invariants

1. **Stdio-Only JSON-RPC:** `stdout` belongs exclusively to the MCP transport (`StdioServerTransport`). Never write `console.log` anywhere in `src/` — route all logs through `src/lib/logger.ts` (`process.stderr`).
2. **Local File Paths, Never Base64 Blobs:** Media tools take `inputPath` + optional `outputPath` and return compact structured JSON (`outputPath`, `beforeBytes`, `afterBytes`, `savedPercent`, `width`, `height`, `durationMs`). Agents save thousands of context tokens and files stay off external servers.
3. **Root Scoping:** Enforce `--root <dir>` CLI boundaries and client `roots/list` checks (including realpath/symlink checks where applicable) so reads and writes cannot escape allowed project directories.
4. **Non-Destructive Defaults + Atomic Writes:** Never overwrite `inputPath` or any existing destination file unless `overwrite: true` is explicitly passed. Always write to a staging temp file and rename atomically.
5. **Tiny Package Footprint:** Bundle TypeScript into ESM `dist/index.js` via `tsup`, keep native addons (`sharp`, `onnxruntime-node`) external in `dependencies`, and never ship 50–180 MB ONNX models inside the npm tarball.

---

## Phased Roadmap

### Phase 1 — Core MCP Server & `optimize_image` (Done in scaffold)

- [x] Standalone ESM/TypeScript repository (`Node >= 20`), MIT license, `SECURITY.md`, `AGENTS.md`.
- [x] `src/lib/logger.ts` — `stderr`-only logger.
- [x] `src/lib/paths.ts` — case-safe cross-OS (Windows/macOS/Linux) root boundary guard and non-destructive output naming.
- [x] `src/lib/model-cache.ts` — OS cache path resolver (`~/.cache/forthweb/models` / `%LOCALAPPDATA%\forthweb\models`) and pinned engine metadata (`isnet`, `ormbg`, `modnet`).
- [x] `src/tools/optimize-image.ts` — `sharp` optimizer (WebP, AVIF, JPEG, PNG, auto-EXIF `.rotate()`, inside resize without enlargement, metadata stripping, atomic temp-file swap).
- [x] `src/server.ts` + `src/index.ts` — `@modelcontextprotocol/sdk` `McpServer` (`registerTool` + `registerResource` `forthweb://guide` + `registerPrompt` workflows), `doctor` command, `--root`, `--model-dir`, `--custom-model`, `--version`, `--help`.
- [x] Multi-provider distribution files (`server.json`, `skills/forthweb/SKILL.md`, `.claude-plugin/marketplace.json`, `plugins/claude/*`, `plugins/antigravity/*`, `.github/workflows/{ci,release}.yml`).
- [x] Verification suite (`tests/invariants.test.mjs` + `tests/mcp-e2e.test.mjs` spawning real `dist/index.js` over stdio).

---

### Phase 2 — Local AI Background Remover (`remove_background`) (Done in v0.1)

Goal: Bring ForthWeb's browser ONNX cutout engines to coding agents with zero Python/`rembg` setup.

- [x] **Add dependency:** `onnxruntime-node` (kept `external` in `tsup.config.ts`), using `sharp` for RGB/alpha tensor decoding/encoding.
- [x] **Complete `src/lib/model-cache.ts` download pipeline:**
  - Pin exact HuggingFace ONNX file URLs + **SHA-256 checksums** for ForthWeb's 3 engines (`general`: `xrds/isnet-general-onnx-int8`, `studio`: `onnx-community/ormbg-ONNX`, `portrait`: `Xenova/modnet`).
  - Support `FORTHWEB_MODEL_DIR` / `--model-dir` for air-gapped environments.
  - Stream download to `<model>.onnx.<rand>.tmp`, verify SHA-256, then atomic rename, forwarding MCP `notifications/progress` when `_meta.progressToken` is present.
- [x] **Implement `src/tools/remove-background.ts`:**
  - Pre-process input via `sharp` into normalized `Float32Array` NCHW tensor (`1024x1024` for IS-Net/ORMBG, shortest-edge `512` divisible by `32` for MODNet), with Bring-Your-Own-Model (`modelPath`, `--custom-model`, `FORTHWEB_CUSTOM_MODEL`, `inputSize`, and `normalization`: `imagenet` / `unit` / `signed` / `isnet`).
  - Run inference with cached `onnxruntime-node` CPU session.
  - Post-process alpha matte: cubic upscale, morphological `edgeTrim`, 2-pass separable `feather`, and transparent or `#RRGGBB` compositing (`<stem>-cutout.png` by default).
- [x] **Tests:** Unit tests for tensor math, morphological trim, feathering, compositing, and local HTTP model download + SHA-256 rejection, plus MCP stdio E2E coverage.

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
   - Add a **"For Agents (MCP)"** block on `https://forthweb.jotadebeese.com` linking to GitHub + copy-paste install commands.

---

### Phase 4 — Video Compressor (`compress_video`) & Future Enhancements

- [x] **Implement `src/tools/compress-video.ts`:**
  - Locate `ffmpeg` / `ffprobe` via `FFMPEG_PATH` / `FFPROBE_PATH` or `PATH` (clean actionable install message if absent — no forced 80 MB download).
  - Support presets (`quality` CRF, `target-size` fit-under-MB, `bitrate` Mbps), format (`mp4` H.264 `+faststart` / `webm` VP9), `maxDimension`, `fps`, `startSec`/`endSec` trim, and `stripAudio`.
  - Stream `ffmpeg -progress pipe:1` progress updates into MCP `notifications/progress`, and write atomically via `.tmp.<ext>` + rename without overwriting existing files.
- [x] **Interactive MCP App UI (`ui://forthweb/studio.html`):** Built single-file `@modelcontextprotocol/ext-apps` UI with draggable before/after split slider, zero-token live tuner (`app.callServerTool`), hidden app-only `_forthweb_preview` thumbnail endpoint, and Antigravity `aux_pane` + `global` entrypoints via `open_forthweb_studio` while keeping plain text + JSON fallback for CLI agents.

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
