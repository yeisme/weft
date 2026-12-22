import { getPreferenceValues } from "@raycast/api";
import { useEffect, useState } from "react";
import { WeftClient } from "./client.ts";
import { ensureAssetThumbnailFile } from "./clipboard-image.ts";
import { resolveConnection } from "./discovery.ts";
import type { AssetDTO, RaycastPreferences, ResolvedConnection } from "./types.ts";

export function createWeftClientFromPreferences(): {
  client: WeftClient;
  connection: ResolvedConnection;
  preferences: RaycastPreferences;
} {
  const preferences = getPreferenceValues<RaycastPreferences>();
  const connection = resolveConnection({ preferences });
  const client = new WeftClient(connection);
  return { client, connection, preferences };
}

export function isVisualAsset(asset: AssetDTO): boolean {
  const kind = asset.blob?.media_kind?.toLowerCase() ?? "";
  const mime = asset.blob?.mime?.toLowerCase() ?? "";
  return kind === "image" || kind === "video" || mime.startsWith("image/");
}

export function useAssetThumbnails(
  client: WeftClient,
  assets: AssetDTO[],
): Record<string, string> {
  const [thumbs, setThumbs] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    const visual = assets.filter((a) => isVisualAsset(a)).slice(0, 40);
    if (visual.length === 0) return;

    void (async () => {
      const updates: Record<string, string> = {};
      // Small bounded concurrency (6 at a time) keeps loopback fast & polite.
      for (let i = 0; i < visual.length; i += 6) {
        if (cancelled) return;
        const batch = visual.slice(i, i + 6);
        const results = await Promise.all(
          batch.map(async (asset) => {
            const localPath = await ensureAssetThumbnailFile(client, asset.id, asset.revision);
            return [asset.id, localPath] as const;
          }),
        );
        for (const [id, filePath] of results) {
          if (filePath) updates[id] = filePath;
        }
        if (!cancelled && Object.keys(updates).length > 0) {
          setThumbs((prev) => ({ ...prev, ...updates }));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [client, assets]);

  return thumbs;
}

export function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 60) return "just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(ts).toISOString().slice(0, 10);
}
