import { Action, ActionPanel, Icon, List } from "@raycast/api";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AssetActionItems } from "./components/AssetActions.tsx";
import { DaemonOfflineView } from "./components/DaemonOfflineView.tsx";
import { formatAssetTags, isDaemonOfflineError } from "./lib/client.ts";
import {
  createWeftClientFromPreferences,
  formatRelativeTime,
  useAssetThumbnails,
} from "./lib/runtime.ts";
import type { AssetDTO } from "./lib/types.ts";

export default function RecentCapturesCommand() {
  const { client, connection } = useMemo(() => createWeftClientFromPreferences(), []);
  const [assets, setAssets] = useState<AssetDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [offlineErr, setOfflineErr] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const thumbs = useAssetThumbnails(client, assets);

  const loadRecent = useCallback(async () => {
    setLoading(true);
    try {
      const res = await client.listAssets({ sort: "newest", limit: 30 });
      setAssets(res.items ?? []);
      setOfflineErr(null);
    } catch (err) {
      setOfflineErr(
        isDaemonOfflineError(err)
          ? err instanceof Error
            ? err.message
            : "Daemon unreachable"
          : err instanceof Error
            ? err.message
            : String(err),
      );
    } finally {
      setLoading(false);
    }
  }, [client]);

  useEffect(() => {
    void loadRecent();
  }, [loadRecent, reloadNonce]);

  const handleAssetUpdated = useCallback((updated: AssetDTO) => {
    setAssets((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
  }, []);

  if (offlineErr && assets.length === 0 && !loading) {
    return (
      <DaemonOfflineView
        connection={connection}
        errorMessage={offlineErr}
        onRetry={() => setReloadNonce((n) => n + 1)}
      />
    );
  }

  return (
    <List
      isLoading={loading}
      searchBarPlaceholder="Filter recent captures…"
    >
      <List.Section title="Recent Weft Captures" subtitle={`${assets.length} latest items`}>
        {assets.map((asset) => {
          const tags = formatAssetTags(asset.tags);
          const thumb = thumbs[asset.id];
          const primarySwatch = asset.blob?.palette?.[0];
          const icon = thumb
            ? { source: thumb }
            : primarySwatch
              ? { source: Icon.CircleFilled, tintColor: primarySwatch }
              : Icon.Document;
          return (
            <List.Item
              key={asset.id}
              title={asset.title || asset.id}
              subtitle={asset.summary || asset.source_label || asset.source_url || ""}
              keywords={[asset.id, asset.stage, ...tags]}
              icon={icon}
              accessories={[
                ...tags.slice(0, 2).map((tag) => ({ tag })),
                { text: asset.stage },
                { text: formatRelativeTime(asset.created_at) },
              ]}
              actions={
                <ActionPanel>
                  <AssetActionItems
                    client={client}
                    asset={asset}
                    thumbPath={thumb}
                    preferPasteRef
                    onAssetUpdated={handleAssetUpdated}
                    extraActions={
                      <Action
                        title="Refresh Recent Captures"
                        icon={Icon.ArrowClockwise}
                        shortcut={{ modifiers: ["cmd"], key: "r" }}
                        onAction={() => setReloadNonce((n) => n + 1)}
                      />
                    }
                  />
                </ActionPanel>
              }
            />
          );
        })}
      </List.Section>
    </List>
  );
}
