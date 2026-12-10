# forthweb-mcp

Local-first [Model Context Protocol (MCP)](https://modelcontextprotocol.io) server and agent skill bundle for **[ForthWeb](https://forthweb.dev)** — run image optimization, local AI background removal, cryptographic key generation, and *(coming in v0.2)* GPU video compression directly inside your coding agent with **zero file uploads**.

Created by [Juan Diego Bedoya](https://jotadebeese.com).

---

## Privacy & Safety Model

- **100% Local Processing:** `generate_secret` runs on `node:crypto`; `optimize_image` runs locally on `sharp` (libvips); `remove_background` runs locally via `onnxruntime-node` (first run downloads SHA-256-verified ONNX weights into your OS cache; override with `FORTHWEB_MODEL_DIR` or `--model-dir` for air-gapped use). Zero user files or telemetry leave your machine.
- **Non-Destructive Defaults:** Media tools never overwrite your source file or existing outputs unless you explicitly pass `overwrite: true` (for example, `hero.png` outputs `hero.webp` beside the original).
- **Optional Workspace Sandboxing:** Pass `--root <dir>` (repeatable) or rely on MCP client `roots/list` to lock filesystem reads/writes to approved directories.
- **Clean `stdio` Transport:** Diagnostics only go to `stderr`; `stdout` is strictly JSON-RPC.

---

## Available Tools (`v0.1.0`)

| Tool | Engine | What it does |
| :--- | :--- | :--- |
| **`optimize_image`** | `sharp` | Convert and compress images to WebP, AVIF, JPEG, or PNG, resize inside max dimensions, auto-orient EXIF, strip metadata, and report exact byte/percent savings. |
| **`remove_background`** | `onnxruntime-node` | Remove image backgrounds locally using cached ONNX models (`general` IS-Net 1024px, `studio` ORMBG 1024px, `portrait` MODNet 512px) with optional halo trim, feathering, or hex backdrop. |
| **`generate_secret`** | `node:crypto` | Generate RFC 9562 UUID v7 (sortable), UUID v4, prefixed API keys (`base64url` / `hex`), and unbiased CSPRNG passwords. |

Planned roadmap (see [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md)):
- **`compress_video`** (`v0.2.0`): Opinionated H.264 `+faststart`, WebM, trim, and target-MB presets wrapping local `ffmpeg`.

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

## CLI Options & Diagnostics

```bash
# Run as an MCP stdio server (default)
npx -y forthweb-mcp

# Restrict file access to specific workspace directories
npx -y forthweb-mcp --root ./public --root ./src/assets

# Inspect local runtime, sharp availability, model cache, and ffmpeg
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
