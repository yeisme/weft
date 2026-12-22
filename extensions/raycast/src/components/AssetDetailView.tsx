import { ActionPanel, Detail } from "@raycast/api";
import { formatAssetTags, WeftClient } from "../lib/client.ts";
import { buildAssetRef } from "../lib/discovery.ts";
import type { AssetDTO } from "../lib/types.ts";
import { AssetActionItems } from "./AssetActions.tsx";

interface AssetDetailViewProps {
  client: WeftClient;
  asset: AssetDTO;
  thumbPath?: string;
  onAssetUpdated?: (updated: AssetDTO) => void;
}

export function AssetDetailView({
  client,
  asset,
  thumbPath,
  onAssetUpdated,
}: AssetDetailViewProps) {
  const tags = formatAssetTags(asset.tags);
  const parts: string[] = [`# ${asset.title || asset.id}`];

  if (thumbPath) {
    parts.push("", `![${asset.title || "Asset preview"}](file://${encodeURI(thumbPath)})`);
  }
  if (asset.summary) {
    parts.push("", "### Summary", asset.summary);
  }
  if (asset.note) {
    parts.push("", "### Note", asset.note);
  }
  if (asset.excerpt) {
    parts.push("", "### Excerpt", `> ${asset.excerpt}`);
  }

  return (
    <Detail
      navigationTitle={asset.title || asset.id}
      markdown={parts.join("\n")}
      metadata={
        <Detail.Metadata>
          <Detail.Metadata.Label title="Reference" text={buildAssetRef(asset.id)} />
          <Detail.Metadata.Label title="Stage" text={asset.stage} />
          <Detail.Metadata.Label
            title="Media"
            text={asset.blob?.mime || asset.blob?.media_kind || asset.source_type}
          />
          {asset.blob?.width && asset.blob?.height ? (
            <Detail.Metadata.Label
              title="Dimensions"
              text={`${asset.blob.width} × ${asset.blob.height}`}
            />
          ) : null}
          {asset.source_url ? (
            <Detail.Metadata.Link title="Source" target={asset.source_url} text={asset.source_url} />
          ) : null}
          {tags.length > 0 ? (
            <Detail.Metadata.TagList title="Tags">
              {tags.map((tag) => (
                <Detail.Metadata.TagList.Item key={tag} text={tag} />
              ))}
            </Detail.Metadata.TagList>
          ) : null}
          {asset.blob?.palette && asset.blob.palette.length > 0 ? (
            <Detail.Metadata.TagList title="Palette">
              {asset.blob.palette.slice(0, 6).map((hex) => (
                <Detail.Metadata.TagList.Item key={hex} text={hex} color={hex} />
              ))}
            </Detail.Metadata.TagList>
          ) : null}
        </Detail.Metadata>
      }
      actions={
        <ActionPanel>
          <AssetActionItems
            client={client}
            asset={asset}
            thumbPath={thumbPath}
            showInspect={false}
            onAssetUpdated={onAssetUpdated}
          />
        </ActionPanel>
      }
    />
  );
}
