# Security & Privacy Policy

`forthweb-mcp` is designed around ForthWeb's local-first guarantee: **your files never leave your machine**.

## Guarantees

1. **Zero File Uploads & Zero Telemetry**
   - `generate_secret` uses `node:crypto` locally.
   - `optimize_image` processes files locally via `sharp` (libvips).
   - No analytics, usage beacons, or file metadata are transmitted anywhere.

2. **Path-Root Sandboxing**
   - Pass `--root <dir>` (repeatable) or rely on MCP client workspace roots (`roots/list`) to restrict reads and writes to approved project directories.
   - Symlinks and relative `..` segments are normalized and checked against allowed roots before touching the filesystem.

3. **Non-Destructive Output Defaults**
   - Media tools write to a new sibling path by default (for example, `hero.png` -> `hero.webp`).
   - Overwriting any existing file requires an explicit `overwrite: true` flag.
   - Outputs are written to a temporary file and atomically renamed on success.

4. **Model Download Policy (Phase 2: `remove_background`)**
   - The npm package ships zero multi-megabyte AI weights.
   - When `remove_background` is added, the only outbound network request is the one-time download of the selected ONNX weights into the OS cache (`~/.cache/forthweb/models` or `%LOCALAPPDATA%\forthweb\models`), verified against a pinned SHA-256 digest.
   - Air-gapped users can override the cache directory with `FORTHWEB_MODEL_DIR` or `--model-dir`.

## Reporting Vulnerabilities

If you find a path-traversal issue, dependency vulnerability, or checksum mismatch, please open a private security advisory on GitHub (`Jotadebeese/forthweb-mcp`) or contact via `https://jotadebeese.com`.
