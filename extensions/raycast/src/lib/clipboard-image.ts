import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import type { WeftClient } from "./client.ts";
import { inferExtFromMime } from "./client.ts";

const execFileAsync = promisify(execFile);

function ensureThumbCacheDir(): string {
  const dir = path.join(os.tmpdir(), "weft-raycast-cache");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

/**
 * Downloads and caches a thumbnail via authenticated X-Weft-Token request
 * so Raycast Grid/List can render local images without leaking tokens in URLs
 * and even when the local daemon uses a Unix domain socket.
 */
export async function ensureAssetThumbnailFile(
  client: WeftClient,
  assetId: string,
  revision: number,
): Promise<string | null> {
  const safeId = assetId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const cacheDir = ensureThumbCacheDir();
  const baseName = `${safeId}_r${revision}`;

  for (const ext of ["png", "jpg", "webp", "gif", "svg"]) {
    const existing = path.join(cacheDir, `${baseName}.${ext}`);
    if (fs.existsSync(existing)) return existing;
  }

  try {
    const media = await client.downloadAssetContent(assetId, "thumb256");
    if (!media.buffer.length) return null;
    const ext = inferExtFromMime(media.mimeType);
    const outPath = path.join(cacheDir, `${baseName}.${ext}`);
    fs.writeFileSync(outPath, media.buffer, { mode: 0o600 });
    return outPath;
  } catch {
    return null;
  }
}

export function buildTempAssetFilename(
  assetId: string,
  titleHint: string,
  mimeType: string,
): string {
  const ext = inferExtFromMime(mimeType);
  const safeId = assetId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const idSuffix = safeId.slice(-8) || "asset";
  const safeTitle =
    (titleHint || safeId)
      .replace(/[^a-zA-Z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "asset";
  return `${safeTitle}-${idSuffix}.${ext}`;
}

/**
 * Downloads full asset media to a temporary owner-only file suitable for
 * Raycast Clipboard.copy({ file }) or macOS PNG clipboard writes.
 */
export async function downloadAssetToTempFile(
  client: WeftClient,
  assetId: string,
  titleHint: string,
): Promise<{ filePath: string; mimeType: string }> {
  const media = await client.downloadAssetContent(assetId);
  const cacheDir = ensureThumbCacheDir();
  const filePath = path.join(
    cacheDir,
    buildTempAssetFilename(assetId, titleHint, media.mimeType),
  );
  fs.writeFileSync(filePath, media.buffer, { mode: 0o600 });
  return { filePath, mimeType: media.mimeType };
}

/**
 * Reads raw PNG image bytes from the macOS pasteboard when Clipboard.read()
 * reports no file/text (e.g. screenshots copied directly to clipboard).
 */
export async function readMacClipboardImage(): Promise<{ buffer: Uint8Array; filename: string } | null> {
  if (process.platform !== "darwin") return null;
  const cacheDir = ensureThumbCacheDir();
  const tmpPath = path.join(cacheDir, `clip-${Date.now()}.png`);
  const script = [
    "on run argv",
    "  try",
    "    set outPath to POSIX file (item 1 of argv)",
    "    set imgData to the clipboard as «class PNGf»",
    "    set fRef to open for access outPath with write permission",
    "    set eof of fRef to 0",
    "    write imgData to fRef",
    "    close access fRef",
    '    return "ok"',
    "  on error",
    '    return "none"',
    "  end try",
    "end run",
  ].join("\n");

  try {
    const { stdout } = await execFileAsync("/usr/bin/osascript", ["-e", script, tmpPath], {
      timeout: 4000,
    });
    if (stdout.trim() !== "ok" || !fs.existsSync(tmpPath)) return null;
    const buf = fs.readFileSync(tmpPath);
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup errors
    }
    if (buf.length === 0) return null;
    return {
      buffer: new Uint8Array(buf),
      filename: `clipboard-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.png`,
    };
  } catch {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore
    }
    return null;
  }
}
