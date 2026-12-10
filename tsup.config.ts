import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    index: "src/index.ts",
    "model-cache": "src/lib/model-cache.ts",
    "remove-background": "src/tools/remove-background.ts",
    "compress-video": "src/tools/compress-video.ts",
  },
  target: "node20",
  format: ["esm"],
  clean: true,
  sourcemap: false,
  dts: false,
  external: ["sharp", "onnxruntime-node"],
});
