import { Action, ActionPanel, Clipboard, Grid, Icon } from "@raycast/api";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AssetActionItems } from "./components/AssetActions.tsx";
import { DaemonOfflineView } from "./components/DaemonOfflineView.tsx";
import {
  buildColorQuery,
  formatAssetTags,
  isDaemonOfflineError,
  normalizeHexColor,
} from "./lib/client.ts";
import { createWeftClientFromPreferences, useAssetThumbnails } from "./lib/runtime.ts";
import type { AssetDTO } from "./lib/types.ts";

interface ColorPreset {
  title: string;
  hex: string;
}

const ATELIER_PRESETS: ColorPreset[] = [
  { title: "Terracotta Signal", hex: "#A8482A" },
  { title: "Warm Paper", hex: "#F8F7F3" },
  { title: "Editorial Ink", hex: "#161513" },
  { title: "Sage Moss", hex: "#2E6B45" },
  { title: "Ochre Sand", hex: "#C89B54" },
  { title: "Slate Cobalt", hex: "#3B5B7C" },
  { title: "Crimson Rose", hex: "#A91F48" },
  { title: "Stone Ash", hex: "#8C857B" },
];

export default function ColorSearchCommand() {
  const { client, connection } = useMemo(() => createWeftClientFromPreferences(), []);
  const [selectedColor, setSelectedColor] = useState<string>(ATELIER_PRESETS[0].hex);
  const [searchText, setSearchText] = useState("");
  const [topColors, setTopColors] = useState<string[]>([]);
  const [assets, setAssets] = useState<AssetDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [offlineErr, setOfflineErr] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const thumbs = useAssetThumbnails(client, assets);

  // Inspect clipboard for a HEX color and load Vault top_colors on mount.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const clipText = await Clipboard.readText();
        const clipHex = clipText ? normalizeHexColor(clipText) : null;
        if (!cancelled && clipHex) {
          setSelectedColor(clipHex);
        }
      } catch {
        // Clipboard access is best-effort.
      }
      try {
        const facets = await client.getFacets();
        if (!cancelled && Array.isArray(facets.top_colors)) {
          setTopColors(facets.top_colors.slice(0, 12));
        }
      } catch {
        // Non-fatal; presets remain usable.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client]);

  const activeColor = useMemo(() => {
    const typedHex = normalizeHexColor(searchText);
    if (typedHex) return typedHex;
    return selectedColor;
  }, [searchText, selectedColor]);

  const loadMatches = useCallback(async () => {
    setLoading(true);
    try {
      const typedHex = normalizeHexColor(searchText);
      const queryParams = buildColorQuery(activeColor, typedHex ? "" : searchText);
      const res = await client.listAssets({
        color: queryParams.color,
        q: queryParams.q,
        sort: "newest",
        limit: 40,
      });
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
  }, [activeColor, client, searchText]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadMatches();
    }, 100);
    return () => clearTimeout(timer);
  }, [loadMatches, reloadNonce]);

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

  const allDropdownColors = useMemo(() => {
    const seen = new Set<string>();
    const list: ColorPreset[] = [];
    const push = (title: string, hex: string) => {
      const norm = normalizeHexColor(hex);
      if (!norm || seen.has(norm)) return;
      seen.add(norm);
      list.push({ title, hex: norm });
    };
    if (normalizeHexColor(selectedColor)) {
      push(`Active (${selectedColor})`, selectedColor);
    }
    for (const hex of topColors) {
      push(`Vault Top ${hex.toUpperCase()}`, hex);
    }
    for (const preset of ATELIER_PRESETS) {
      push(`${preset.title} (${preset.hex})`, preset.hex);
    }
    return list;
  }, [selectedColor, topColors]);

  return (
    <Grid
      columns={4}
      fit={Grid.Fit.Fill}
      isLoading={loading}
      searchText={searchText}
      onSearchTextChange={setSearchText}
      searchBarPlaceholder="Type a #HEX color or extra SOOTY keywords…"
      throttle
      searchBarAccessory={
        <Grid.Dropdown
          tooltip="Select Palette Swatch"
          value={selectedColor}
          onChange={setSelectedColor}
        >
          {allDropdownColors.map((swatch) => (
            <Grid.Dropdown.Item
              key={swatch.hex}
              value={swatch.hex}
              title={swatch.title}
              icon={{ source: Icon.CircleFilled, tintColor: swatch.hex }}
            />
          ))}
        </Grid.Dropdown>
      }
    >
      <Grid.Section
        title={`Color Matches · ${activeColor}`}
        subtitle={`${assets.length} references`}
      >
        {assets.map((asset) => {
          const thumb = thumbs[asset.id];
          const swatch = asset.blob?.palette?.[0] ?? activeColor;
          const tags = formatAssetTags(asset.tags);
          return (
            <Grid.Item
              key={asset.id}
              title={asset.title || asset.id}
              subtitle={asset.blob?.palette?.slice(0, 3).join(" ") || tags.slice(0, 2).join(" · ")}
              content={thumb ? { source: thumb } : { color: swatch }}
              actions={
                <ActionPanel>
                  <AssetActionItems
                    client={client}
                    asset={asset}
                    thumbPath={thumb}
                    onAssetUpdated={handleAssetUpdated}
                    extraActions={
                      <Action.CopyToClipboard
                        title={`Copy Filter Color (${activeColor})`}
                        content={activeColor}
                        icon={Icon.EyeDropper}
                      />
                    }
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
