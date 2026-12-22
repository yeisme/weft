import {
  Action,
  ActionPanel,
  Detail,
  Icon,
  open,
  openExtensionPreferences,
  showToast,
  Toast,
} from "@raycast/api";
import type { ResolvedConnection } from "../lib/types.ts";

interface DaemonOfflineViewProps {
  connection: ResolvedConnection;
  errorMessage?: string;
  onRetry: () => void;
}

export function DaemonOfflineView({ connection, errorMessage, onRetry }: DaemonOfflineViewProps) {
  const markdown = [
    "# Weft Daemon Offline",
    "",
    "Could not connect to your local **Weft Creator Workbench** daemon.",
    "",
    `- **Resolved Endpoint**: \`${connection.endpoint}\` (${connection.source})`,
    `- **Data Directory**: \`${connection.dataDir}\``,
    connection.discoveryPath ? `- **Discovery File**: \`${connection.discoveryPath}\`` : "- **Discovery File**: *not found*",
    errorMessage ? `- **Details**: ${errorMessage}` : "",
    "",
    "### Quick Fixes",
    "1. Launch **Weft.app** or start the local daemon:",
    "   ```sh",
    "   weft up --addr 127.0.0.1:17788",
    "   ```",
    "2. Or set a custom/remote endpoint in **Extension Preferences**.",
  ]
    .filter(Boolean)
    .join("\n");

  async function launchWeftApp() {
    try {
      await open("weft://open?route=/library");
      await showToast({ style: Toast.Style.Animated, title: "Opening Weft…" });
    } catch {
      await showToast({
        style: Toast.Style.Failure,
        title: "Could not open Weft.app",
        message: "Run `weft up --addr 127.0.0.1:17788` in Terminal or open Weft.app manually.",
      });
    }
  }

  return (
    <Detail
      markdown={markdown}
      actions={
        <ActionPanel>
          <Action title="Retry Connection" icon={Icon.ArrowClockwise} onAction={onRetry} />
          <Action title="Launch Weft App" icon={Icon.AppWindow} onAction={launchWeftApp} />
          <Action
            title="Open Extension Preferences"
            icon={Icon.Gear}
            onAction={openExtensionPreferences}
          />
          <Action.CopyToClipboard
            title="Copy Daemon Start Command"
            content="weft up --addr 127.0.0.1:17788"
          />
        </ActionPanel>
      }
    />
  );
}
