import {
  Action,
  ActionPanel,
  Form,
  Icon,
  showToast,
  Toast,
  useNavigation,
} from "@raycast/api";
import { useState } from "react";
import { formatAssetTags, parseTagCSV, WeftClient } from "../lib/client.ts";
import type { AssetDTO } from "../lib/types.ts";

const QUICK_TAG_SUGGESTIONS = [
  "jev:go",
  "jev:evidence",
  "jev:value",
  "jev:incubate",
  "inspiration",
  "reference",
  "ui",
  "typography",
  "color",
];

interface QuickTagFormProps {
  client: WeftClient;
  asset: AssetDTO;
  onUpdated?: (updated: AssetDTO) => void;
}

export function QuickTagForm({ client, asset, onUpdated }: QuickTagFormProps) {
  const { pop } = useNavigation();
  const initialTags = formatAssetTags(asset.tags);
  const [selectedPresets, setSelectedPresets] = useState<string[]>(
    initialTags.filter((tag) => QUICK_TAG_SUGGESTIONS.includes(tag)),
  );
  const [customTags, setCustomTags] = useState<string>(
    initialTags.filter((tag) => !QUICK_TAG_SUGGESTIONS.includes(tag)).join(", "),
  );
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit() {
    if (submitting) return;
    setSubmitting(true);
    const toast = await showToast({ style: Toast.Style.Animated, title: "Updating tags…" });
    try {
      const merged = [...selectedPresets, ...parseTagCSV(customTags)];
      const updated = await client.updateAssetTags(asset.id, merged);
      toast.style = Toast.Style.Success;
      toast.title = "Tags updated";
      toast.message = formatAssetTags(updated.tags).join(", ") || "All tags cleared";
      onUpdated?.(updated);
      pop();
    } catch (err) {
      toast.style = Toast.Style.Failure;
      toast.title = "Failed to update tags";
      toast.message = err instanceof Error ? err.message : String(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Form
      isLoading={submitting}
      navigationTitle={`Quick Tag — ${asset.title || asset.id}`}
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Save Tags" icon={Icon.Tag} onSubmit={handleSubmit} />
        </ActionPanel>
      }
    >
      <Form.Description title="Asset" text={`${asset.title || asset.id} (${asset.stage})`} />
      <Form.TagPicker
        id="presets"
        title="Quick Tags"
        value={selectedPresets}
        onChange={setSelectedPresets}
      >
        {QUICK_TAG_SUGGESTIONS.map((tag) => (
          <Form.TagPicker.Item key={tag} value={tag} title={tag} />
        ))}
      </Form.TagPicker>
      <Form.TextField
        id="custom"
        title="Additional Tags"
        placeholder="comma-separated, e.g. editorial, swiss-grid"
        value={customTags}
        onChange={setCustomTags}
      />
    </Form>
  );
}
