import { defineConfig } from "mygo-cli";

export default defineConfig({
  name: "Weft",
  identifier: "com.yeisme.weft",
  version: "0.2.0",
  devUrl: "http://127.0.0.1:5178",
  devCommand: "bun run --cwd ../studio dev",
  buildCommand: "node build.mjs --prepare",
  out: "build",
});
