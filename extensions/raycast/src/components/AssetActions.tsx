import {
  Action,
  ActionPanel,
  Clipboard,
  Icon,
  open,
  showHUD,
  showToast,
  Toast,
} from "@raycast/api";
import type { WeftClient } from "../lib/client.ts";
import { downloadAssetToTempFile } from "../lib/clipboard-image.ts";
import { buildAssetRef, buildOpenAssetDeepLink } from "../lib/discovery.ts";
import { isVisualAsset } from "../lib/runtime.ts";
import type { AssetDTO } from "../lib/types.ts";
import { AssetDetailView } from "./AssetDetailView.tsx";
import { QuickTagForm } from "./QuickTagForm.tsx";

interface AssetActionItemsProps {
  client: WeftClient;
  asset: AssetDTO;
  thumbPath?: string;
  showInspect?: boolean;
  preferPasteRef?: boolean;
  onAssetUpdated?: (updated: AssetDTO) => void;
  extraActions?: React.ReactNode;
}

export function AssetActionItems({
  client,
  asset,
  thumbPath,
  showInspect = true,
  preferPasteRef = false,
  onAssetUpdated,
  extraActions,
}: AssetActionItemsProps) {
  const ref = buildAssetRef(asset.id);
  const openDeepLink = buildOpenAssetDeepLink(asset.id);
  const visual = isVisualAsset(asset);

  async function handleCopyImage() {
    const toast = await showToast({ style: Toast.Style.Animated, title: "Copying image…" });
    try {
      const { filePath } = await downloadAssetToTempFile(client, asset.id, asset.title);
      await Clipboard.copy({ file: filePath });
      toast.style = Toast.Style.Success;
      toast.title = "Copied image to clipboard";
      await showHUD(`Copied image: ${asset.title || asset.id}`);
    } catch (err) {
      toast.style = Toast.Style.Failure;
      toast.title = "Copy image failed";
      toast.message = err instanceof Error ? err.message : String(err);
    }
  }

  async function handleOpenInWeft() {
    try {
      await open(openDeepLink);
    } catch {
      const webUrl = `${client.connection.endpoint}/library?asset=${encodeURIComponent(asset.id)}`;
      if (!client.connection.isUnixSocket) {
        await open(webUrl);
      } else {
        await showToast({
          style: Toast.Style.Failure,
          title: "Could not open weft:// link",
          message: "Ensure Weft.app is installed to handle weft:// deep links.",
        });
      }
    }
  }

  return (
    <>
      <ActionPanel.Section title="Primary">
        {preferPasteRef ? (
          <Action.Paste title="Paste weft:// Reference" content={ref} icon={Icon.Document} />
        ) : null}
        {visual ? (
          <Action
            title="Copy Image to Clipboard"
            icon={Icon.Image}
            onAction={handleCopyImage}
          />
        ) : null}
        <Action.CopyToClipboard
          title="Copy weft:// Reference"
          content={ref}
          icon={Icon.Link}
          shortcut={{ modifiers: ["cmd"], key: "c" }}
        />
        <Action
          title="Open in Weft"
          icon={Icon.ArrowNe}
          onAction={handleOpenInWeft}
          shortcut={{ modifiers: ["cmd"], key: "o" }}
        />
        {showInspect ? (
          <Action.Push
            title="Quick Look Details"
            icon={Icon.Eye}
            shortcut={{ modifiers: ["cmd"], key: "y" }}
            target={
              <AssetDetailView
                client={client}
                asset={asset}
                thumbPath={thumbPath}
                onAssetUpdated={onAssetUpdated}
              />
            }
          />
        ) : null}
      </ActionPanel.Section>

      <ActionPanel.Section title="Organize">
        <Action.Push
          title="Quick Tag"
          icon={Icon.Tag}
          shortcut={{ modifiers: ["cmd"], key: "t" }}
          target={
            <QuickTagForm client={client} asset={asset} onUpdated={onAssetUpdated} />
          }
        />
        {!preferPasteRef ? (
          <Action.Paste
            title="Paste weft:// Reference"
            content={ref}
            icon={Icon.Document}
            shortcut={{ modifiers: ["cmd", "shift"], key: "v" }}
          />
        ) : null}
        {asset.source_url ? (
          <Action.OpenInBrowser
            title="Open Source URL"
            url={asset.source_url}
            shortcut={{ modifiers: ["cmd", "shift"], key: "o" }}
          />
        ) : null}
        {asset.blob?.palette?.[0] ? (
          <Action.CopyToClipboard
            title={`Copy Primary Color (${asset.blob.palette[0]})`}
            content={asset.blob.palette[0]}
            icon={Icon.EyeDropper}
          />
        ) : null}
      </ActionPanel.Section>

      {extraActions ? <ActionPanel.Section title="View">{extraActions}</ActionPanel.Section> : null}
    </>
  );
}
