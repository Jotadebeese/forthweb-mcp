import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  target: "node20",
  format: ["esm"],
  clean: true,
  sourcemap: false,
  dts: false,
  external: ["sharp", "onnxruntime-node"],
});
