import { Action, ActionPanel, Grid, Icon, List } from "@raycast/api";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AssetActionItems } from "./components/AssetActions.tsx";
import { DaemonOfflineView } from "./components/DaemonOfflineView.tsx";
import {
  formatAssetTags,
  isDaemonOfflineError,
  normalizeHexColor,
} from "./lib/client.ts";
import {
  createWeftClientFromPreferences,
  formatRelativeTime,
  useAssetThumbnails,
} from "./lib/runtime.ts";
import type { AssetDTO } from "./lib/types.ts";

type ViewLayout = "grid" | "list";

const FILTER_OPTIONS = [
  { label: "All Assets", value: "all" },
  { label: "Stage: Spark", value: "stage:spark" },
  { label: "Stage: Curated", value: "stage:curated" },
  { label: "Stage: Building", value: "stage:building" },
  { label: "Type: Images", value: "type:image" },
  { label: "Type: Documents", value: "type:document" },
  { label: "Color: Terracotta (#A8482A)", value: "color:#A8482A" },
  { label: "Color: Warm Paper (#F8F7F3)", value: "color:#F8F7F3" },
  { label: "Color: Ink (#161513)", value: "color:#161513" },
  { label: "Color: Sage (#2E6B45)", value: "color:#2E6B45" },
];

function parseDropdownFilter(raw: string): { stage?: string; type?: string; color?: string } {
  if (!raw || raw === "all") return {};
  if (raw.startsWith("stage:")) return { stage: raw.slice(6) };
  if (raw.startsWith("type:")) return { type: raw.slice(5) };
  if (raw.startsWith("color:")) return { color: raw.slice(6) };
  return {};
}

function splitInlineColorToken(query: string): { q: string; color?: string } {
  const parts = query.trim().split(/\s+/).filter(Boolean);
  const kept: string[] = [];
  let color: string | undefined;
  for (const part of parts) {
    if (part.toLowerCase().startsWith("color:")) {
      const candidate = part.slice(6);
      color = normalizeHexColor(candidate) ?? (candidate || undefined);
    } else {
      kept.push(part);
    }
  }
  return { q: kept.join(" "), color };
}

function assetFallbackIcon(asset: AssetDTO): Icon {
  const kind = asset.blob?.media_kind?.toLowerCase();
  if (kind === "image") return Icon.Image;
  if (kind === "video") return Icon.Video;
  if (kind === "audio") return Icon.Music;
  if (asset.source_type === "web") return Icon.Globe;
  return Icon.Document;
}

export default function SearchAssetsCommand() {
  const { client, connection } = useMemo(() => createWeftClientFromPreferences(), []);
  const [layout, setLayout] = useState<ViewLayout>("grid");
  const [searchText, setSearchText] = useState("");
  const [filterValue, setFilterValue] = useState("all");
  const [assets, setAssets] = useState<AssetDTO[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [offlineErr, setOfflineErr] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const thumbs = useAssetThumbnails(client, assets);

  const loadAssets = useCallback(async () => {
    setLoading(true);
    try {
      const drop = parseDropdownFilter(filterValue);
      const inline = splitInlineColorToken(searchText);
      const res = await client.listAssets({
        q: inline.q || undefined,
        color: inline.color ?? drop.color,
        stage: drop.stage,
        type: drop.type,
        sort: "newest",
        limit: 48,
      });
      setAssets(res.items ?? []);
      setTotal(res.total ?? 0);
      setOfflineErr(null);
    } catch (err) {
      if (isDaemonOfflineError(err)) {
        setOfflineErr(err instanceof Error ? err.message : "Daemon unreachable");
      } else {
        setOfflineErr(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setLoading(false);
    }
  }, [client, filterValue, searchText]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadAssets();
    }, 120);
    return () => clearTimeout(timer);
  }, [loadAssets, reloadNonce]);

  const handleAssetUpdated = useCallback((updated: AssetDTO) => {
    setAssets((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
  }, []);

  const toggleLayoutAction = (
    <Action
      title={layout === "grid" ? "Switch to List View" : "Switch to Grid View"}
      icon={layout === "grid" ? Icon.List : Icon.AppWindowGrid3x3}
      shortcut={{ modifiers: ["cmd", "shift"], key: "l" }}
      onAction={() => setLayout((prev) => (prev === "grid" ? "list" : "grid"))}
    />
  );

  if (offlineErr && assets.length === 0 && !loading) {
    return (
      <DaemonOfflineView
        connection={connection}
        errorMessage={offlineErr}
        onRetry={() => setReloadNonce((n) => n + 1)}
      />
    );
  }

  if (layout === "list") {
    return (
      <List
        isLoading={loading}
        searchText={searchText}
        onSearchTextChange={setSearchText}
        searchBarPlaceholder="SOOTY query (e.g. stage:curated color:#A8482A tag:ui)…"
        throttle
        searchBarAccessory={
          <List.Dropdown tooltip="Filter Vault" value={filterValue} onChange={setFilterValue}>
            {FILTER_OPTIONS.map((opt) => (
              <List.Dropdown.Item key={opt.value} title={opt.label} value={opt.value} />
            ))}
          </List.Dropdown>
        }
      >
        <List.Section title="Weft Vault" subtitle={`${assets.length} / ${total}`}>
          {assets.map((asset) => {
            const tags = formatAssetTags(asset.tags);
            const thumb = thumbs[asset.id];
            return (
              <List.Item
                key={asset.id}
                title={asset.title || asset.id}
                subtitle={asset.summary || asset.note || asset.source_label || ""}
                icon={thumb ? { source: thumb } : assetFallbackIcon(asset)}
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
                      onAssetUpdated={handleAssetUpdated}
                      extraActions={toggleLayoutAction}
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

  return (
    <Grid
      columns={4}
      fit={Grid.Fit.Fill}
      isLoading={loading}
      searchText={searchText}
      onSearchTextChange={setSearchText}
      searchBarPlaceholder="SOOTY query (e.g. stage:curated color:#A8482A tag:ui)…"
      throttle
      searchBarAccessory={
        <Grid.Dropdown tooltip="Filter Vault" value={filterValue} onChange={setFilterValue}>
          {FILTER_OPTIONS.map((opt) => (
            <Grid.Dropdown.Item key={opt.value} title={opt.label} value={opt.value} />
          ))}
        </Grid.Dropdown>
      }
    >
      <Grid.Section title="Weft Vault" subtitle={`${assets.length} / ${total}`}>
        {assets.map((asset) => {
          const tags = formatAssetTags(asset.tags);
          const thumb = thumbs[asset.id];
          const primarySwatch = asset.blob?.palette?.[0];
          const content = thumb
            ? { source: thumb }
            : primarySwatch
              ? { color: primarySwatch }
              : assetFallbackIcon(asset);
          return (
            <Grid.Item
              key={asset.id}
              title={asset.title || asset.id}
              subtitle={tags.slice(0, 3).join(" · ") || asset.stage}
              content={content}
              actions={
                <ActionPanel>
                  <AssetActionItems
                    client={client}
                    asset={asset}
                    thumbPath={thumb}
                    onAssetUpdated={handleAssetUpdated}
                    extraActions={toggleLayoutAction}
                  />
                </ActionPanel>
              }
            />
          );
        })}
      </Grid.Section>
    </Grid>
  );
}
