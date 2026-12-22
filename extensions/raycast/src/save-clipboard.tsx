import fs from "node:fs";
import path from "node:path";
import { Clipboard, showHUD } from "@raycast/api";
import {
  detectClipboardKind,
  isDaemonOfflineError,
  normalizeHexColor,
} from "./lib/client.ts";
import { readMacClipboardImage } from "./lib/clipboard-image.ts";
import { createWeftClientFromPreferences } from "./lib/runtime.ts";

function guessMimeFromExt(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case ".png":
      return "image/png";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    case ".webp":
      return "image/webp";
    case ".gif":
      return "image/gif";
    case ".svg":
      return "image/svg+xml";
    case ".pdf":
      return "application/pdf";
    case ".md":
      return "text/markdown";
    case ".json":
      return "application/json";
    default:
      return "application/octet-stream";
  }
}

export default async function SaveClipboardCommand() {
  const { client, connection, preferences } = createWeftClientFromPreferences();
  const stage = preferences.defaultStage ?? "spark";

  try {
    const clip = await Clipboard.read();

    // 1. Clipboard points to a local file (e.g. copied image/file from Finder).
    if (clip.file) {
      const resolvedPath = clip.file.startsWith("file://")
        ? decodeURIComponent(new URL(clip.file).pathname)
        : clip.file;
      if (fs.existsSync(resolvedPath) && fs.statSync(resolvedPath).isFile()) {
        const buffer = new Uint8Array(fs.readFileSync(resolvedPath));
        const filename = path.basename(resolvedPath);
        const res = await client.ingestBinary({
          buffer,
          filename,
          mimeType: guessMimeFromExt(resolvedPath),
          title: path.parse(filename).name,
          stage,
          sourceType: "cli",
          sourceLabel: "raycast-clipboard",
          tags: ["raycast", "clipboard"],
        });
        await showHUD(
          res.deduplicated
            ? `Already in Weft Vault: ${res.asset.title}`
            : `Saved file to Weft: ${res.asset.title}`,
        );
        return;
      }
    }

    // 2. Check raw PNG image data on macOS clipboard (e.g. screenshots / copied web images).
    const rawText = (clip.text ?? "").trim();
    if (!rawText) {
      const macImg = await readMacClipboardImage();
      if (macImg) {
        const res = await client.ingestBinary({
          buffer: macImg.buffer,
          filename: macImg.filename,
          mimeType: "image/png",
          title: `Clipboard Image ${new Date().toLocaleTimeString()}`,
          stage,
          sourceType: "cli",
          sourceLabel: "raycast-clipboard",
          tags: ["raycast", "clipboard", "image"],
        });
        await showHUD(
          res.deduplicated
            ? `Already in Weft Vault: ${res.asset.title}`
            : `Saved clipboard image to Weft`,
        );
        return;
      }
      await showHUD("Clipboard is empty — nothing to save to Weft");
      return;
    }

    // 3. Classify text clipboard content: URL / Color / Code Snippet / Thought Spark.
    const kind = detectClipboardKind(rawText);

    if (kind === "url") {
      const res = await client.captureURL({
        url: rawText,
        tags: ["raycast", "clipboard"],
        stage,
        auto_tag: true,
      });
      await showHUD(
        res.deduplicated
          ? `URL already in Weft: ${res.asset.title}`
          : `Saved URL to Weft: ${res.asset.title}`,
      );
      return;
    }

    if (kind === "color") {
      const hex = normalizeHexColor(rawText) ?? rawText;
      const res = await client.captureThought({
        title: `Color Swatch ${hex}`,
        content: `# Color Swatch ${hex}\n\n- Value: \`${hex}\`\n- Captured via Raycast Clipboard\n`,
        kind: "thought",
        source_type: "cli",
        tool_name: "weft-raycast",
        tags: ["raycast", "clipboard", "color", "swatch"],
        stage,
        auto_tag: true,
      });
      await showHUD(`Saved color swatch ${hex} to Weft (${res.asset.id})`);
      return;
    }

    if (kind === "code") {
      const firstLine = rawText.split(/\r?\n/)[0].replace(/^```[a-zA-Z0-9_-]*/, "").trim();
      const res = await client.captureSnippet({
        title: firstLine.slice(0, 56) || "Clipboard Snippet",
        content: rawText,
        language: "plaintext",
        tags: ["raycast", "clipboard", "snippet"],
        stage,
        auto_tag: true,
      });
      await showHUD(`Saved code snippet to Weft: ${res.asset.title}`);
      return;
    }

    const res = await client.captureThought({
      title: rawText.split(/\r?\n/)[0].slice(0, 56),
      content: rawText,
      kind: "thought",
      source_type: "cli",
      tool_name: "weft-raycast",
      tags: ["raycast", "clipboard"],
      stage,
      auto_tag: true,
      auto_summarize: true,
    });
    await showHUD(
      res.deduplicated
        ? `Spark already in Weft: ${res.asset.title}`
        : `Saved Spark to Weft: ${res.asset.title}`,
    );
  } catch (err) {
    if (isDaemonOfflineError(err)) {
      await showHUD(`Weft daemon offline (${connection.endpoint}) — start Weft.app first`);
      return;
    }
    const msg = err instanceof Error ? err.message : String(err);
    await showHUD(`Weft capture failed: ${msg.slice(0, 72)}`);
  }
}
