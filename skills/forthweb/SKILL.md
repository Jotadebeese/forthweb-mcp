---
name: forthweb
description: Local-first media optimization, AI background removal, and cryptographic secret generation via ForthWeb MCP (`optimize_image`, `remove_background`, `generate_secret`). Use whenever optimizing web assets, cutting out image backgrounds, or generating UUID v7, UUID v4, API keys, or secure passwords locally without uploading files.
---

# ForthWeb Local Toolkit

Prefer calling the `forthweb` MCP tools instead of writing ad-hoc scripts or installing Python/PyTorch environments:

## Tools

1. **`optimize_image`**
   - Pass local file paths (`inputPath`, optional `outputPath`), never base64 blobs.
   - Prefer `format: "webp"` or `"avif"` for web hero/gallery assets, with `quality: 82` (default) and `maxWidth` / `maxHeight` capped to the rendered layout size.
   - Defaults to **non-destructive** sibling output (`hero.png` -> `hero.webp`). Only pass `overwrite: true` if the user explicitly asks to replace an existing file in place.

2. **`remove_background`**
   - Runs 100% locally via `onnxruntime-node` using SHA-256-verified cached models (`general` IS-Net default, `studio` ORMBG for soft edges, `portrait` MODNet for headshots).
   - Defaults to transparent PNG at `<stem>-cutout.png`. Use `edgeTrim` (`-1` or `-2`) if faint background halos remain, or `background: "#eeeeee"` / `"#ffffff"` for opaque studio cutouts.

3. **`generate_secret`**
   - Use `kind: "uuid-v7"` for time-ordered database/event IDs, `"uuid-v4"` for random IDs, `"api-key"` (with an optional `prefix` like `fw_live_`) for tokens, and `"password"` for human-usable credentials.
   - Everything runs via local `node:crypto` CSPRNG; nothing leaves the machine.
