# Security & Privacy Policy

`forthweb-mcp` is designed around ForthWeb's local-first guarantee: **your files never leave your machine**.

## Guarantees

1. **Zero File Uploads & Zero Telemetry**
   - `optimize_image` processes files locally via `sharp` (libvips).
   - `remove_background` runs inference locally via `onnxruntime-node`.
   - `compress_video` spawns your local `ffmpeg`/`ffprobe` binaries directly (`execFile`/`spawn` with argument arrays — never a shell string).
   - No analytics, usage beacons, or user files are transmitted anywhere.
   - Secret/credential tools are intentionally excluded so sensitive tokens are never placed in LLM prompt context.

2. **Path-Root Sandboxing**
   - Pass `--root <dir>` (repeatable) to restrict reads and writes to approved project directories.
   - Symlinks and relative `..` segments are normalized via `realpath` checks before touching the filesystem.

3. **Non-Destructive Output Defaults**
   - Media tools write to a new sibling path by default (for example, `hero.png` -> `hero.webp`, `hero.png` -> `hero-cutout.png`, or `demo.mov` -> `demo-compressed.mp4`).
   - Overwriting any existing file requires an explicit `overwrite: true` flag.
   - Outputs are written to a temporary file and atomically renamed on success.

4. **Model Download & BYOM Policy (`remove_background`)**
   - The npm package ships zero multi-megabyte AI weights.
   - Built-in engines (`general`, `studio`, `portrait`) download only their pinned ONNX file on first use into the OS cache (`~/.cache/forthweb/models` or `%LOCALAPPDATA%\forthweb\models`), verified against a hardcoded SHA-256 digest before use.
   - **Bring Your Own Model (BYOM):** `modelPath`, `--custom-model`, and `FORTHWEB_CUSTOM_MODEL` accept local `.onnx` files only (remote `http://` / `https://` URLs are rejected to prevent prompt-driven SSRF). When `--root` is active, custom `.onnx` files must reside inside an allowed `--root` directory or the configured `--model-dir` cache directory.

## Reporting Vulnerabilities

If you find a path-traversal issue, dependency vulnerability, or checksum mismatch, please open a private security advisory on GitHub (`Jotadebeese/forthweb-mcp`) or contact via `https://jotadebeese.com`.
