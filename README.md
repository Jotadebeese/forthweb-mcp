# forthweb-mcp

Local-first [Model Context Protocol (MCP)](https://modelcontextprotocol.io) server and agent skill bundle for **[ForthWeb](https://forthweb.jotadebeese.com)** — run image optimization, AI background removal (including your own custom local `.onnx` models), and local `ffmpeg` video compression directly inside your coding agent with **zero file uploads**.

Created by [Juan Diego Bedoya](https://jotadebeese.com).

---

## Privacy & Safety Model

- **100% Local Processing:** `optimize_image` runs locally on `sharp` (libvips); `remove_background` runs locally via `onnxruntime-node` (first run downloads SHA-256-verified ONNX weights into your OS cache; override with `FORTHWEB_MODEL_DIR` or `--model-dir` for air-gapped use); `compress_video` wraps your local `ffmpeg` binary (`PATH` or `FFMPEG_PATH`). Zero user files or telemetry leave your machine.
- **No Secrets in LLM Context:** Secret generation is intentionally excluded so API keys and passwords never enter AI chat transcripts.
- **Non-Destructive Defaults:** Media tools never overwrite your source file or existing outputs unless you explicitly pass `overwrite: true` (`hero.png` -> `hero.webp` or `hero-cutout.png`).
- **Workspace Sandboxing & Local-Only BYOM:** Pass `--root <dir>` (repeatable) to lock filesystem access to approved directories. Custom `.onnx` models (`modelPath` / `--custom-model`) only load local `.onnx` files and reject remote URLs.
- **Clean `stdio` Transport:** Diagnostics only go to `stderr`; `stdout` is strictly JSON-RPC.

---

## Available Tools (`v0.1.0`)

| Tool | Engine | What it does |
| :--- | :--- | :--- |
| **`optimize_image`** | `sharp` | Convert and compress images to WebP, AVIF, JPEG, or PNG, resize inside max dimensions, auto-orient EXIF, strip metadata, and report exact byte/percent savings. |
| **`remove_background`** | `onnxruntime-node` | Remove image backgrounds locally using cached ONNX models (`general` IS-Net 1024px, `studio` ORMBG 1024px, `portrait` MODNet 512px) or Bring Your Own Model (`modelPath` + `normalization`: `"imagenet"` / `"unit"` / `"signed"` / `"isnet"`) with optional `edgeTrim`, `feather`, or hex backdrop. |
| **`compress_video`** | local `ffmpeg` | Compress, resize, and trim MP4 (H.264 `+faststart` + AAC) or WebM (VP9 + Opus) videos with `quality`, `target-size` (fit under MB), `bitrate`, `maxDimension`, `fps`, `startSec`/`endSec`, and `stripAudio`. |
| **`open_forthweb_studio`** | MCP App (`ui://`) | Open the interactive ForthWeb Studio UI (before/after split slider + zero-token parameter tuner) inline or in Antigravity's side pane / sidebar. |

### Interactive MCP App & Discoverability
- **MCP App UI `ui://forthweb/studio.html`:** Supported hosts (including Antigravity) render an interactive before/after split slider and live tuner directly on tool results (`optimize_image`, `remove_background`, `compress_video`) without using LLM tokens; CLI agents fall back to clean text + structured JSON.
- **Resource `forthweb://guide`:** Markdown reference explaining tools, safe defaults, BYOM presets, and video modes so agents can self-orient cleanly.
- **Prompts `optimize-assets`, `cutout-image`, & `compress-video`:** Slash-style guided workflow templates exposed to MCP clients.

---

## Quick Install by Client

You do not need to clone this repository — `npx` pulls and runs the signed npm package automatically.

### Antigravity / Cursor / Claude Desktop / Windsurf (`mcp_config.json`)

```json
{
  "mcpServers": {
    "forthweb": {
      "command": "npx",
      "args": ["-y", "forthweb-mcp"]
    }
  }
}
```

### Claude Code

**MCP server only:**
```bash
claude mcp add forthweb -- npx -y forthweb-mcp
```

**Full Claude Code Plugin (MCP + Skill):**
```text
/plugin marketplace add Jotadebeese/forthweb-mcp
/plugin install forthweb@forthweb-marketplace
```

### OpenAI Codex CLI (`~/.codex/config.toml`)

```toml
[mcp_servers.forthweb]
command = "npx"
args = ["-y", "forthweb-mcp"]
```

### VS Code (`.vscode/mcp.json`)

```json
{
  "servers": {
    "forthweb": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "forthweb-mcp"]
    }
  }
}
```

### Agent Skill Only (Codex, Gemini CLI, Claude Code, Cursor)

```bash
npx skills add Jotadebeese/forthweb-mcp
```

---

## Ways to Play & Experiment

1. **Prompt your agent directly:**
   - *"Optimize every PNG in `public/images/` to WebP max 1600px wide and tell me the savings."*
   - *"Cut out `assets/product.jpg` with the studio engine, trim 1px of halo, and save on `#eeeeee`."*
   - *"Use my local `./models/birefnet.onnx` with ImageNet normalization to cut out `hero.png`."*
2. **Pin a global custom `.onnx` model (BYOM):**
   Pass `--custom-model /path/to/model.onnx` in args or set `FORTHWEB_CUSTOM_MODEL` in your MCP `env` block.
3. **Interactive Form UI (MCP Inspector, zero LLM tokens):**
   ```bash
   npx @modelcontextprotocol/inspector npx -y forthweb-mcp
   ```

---

## CLI Options & Diagnostics

```bash
# Run as an MCP stdio server (default)
npx -y forthweb-mcp

# Restrict file access + pin a custom local ONNX model
npx -y forthweb-mcp --root ./public --custom-model ./models/birefnet.onnx

# Show all CLI flags, tools, resource, and prompts
npx -y forthweb-mcp --help

# Inspect local runtime, sharp availability, onnxruntime-node, model cache, and ffmpeg
npx -y forthweb-mcp doctor
```

---

## Development

```bash
npm install
npm run verify   # tsc --noEmit + tsup build + node --test tests/*.test.mjs
node dist/index.js doctor
```

License: [MIT](./LICENSE)
