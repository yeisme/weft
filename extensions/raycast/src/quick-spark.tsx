import {
  Action,
  ActionPanel,
  Form,
  Icon,
  open,
  popToRoot,
  showToast,
  Toast,
} from "@raycast/api";
import { useEffect, useMemo, useState } from "react";
import { DaemonOfflineView } from "./components/DaemonOfflineView.tsx";
import { isDaemonOfflineError, parseTagCSV } from "./lib/client.ts";
import { buildOpenAssetDeepLink } from "./lib/discovery.ts";
import { createWeftClientFromPreferences } from "./lib/runtime.ts";
import type { AssetStage, CollectionDTO } from "./lib/types.ts";

type SparkKind = "thought" | "prompt" | "snippet" | "url";

export default function QuickSparkCommand() {
  const { client, connection, preferences } = useMemo(() => createWeftClientFromPreferences(), []);
  const [kind, setKind] = useState<SparkKind>("thought");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [url, setUrl] = useState("");
  const [language, setLanguage] = useState("typescript");
  const [folderId, setFolderId] = useState("");
  const [stage, setStage] = useState<AssetStage>(preferences.defaultStage ?? "spark");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [extraTags, setExtraTags] = useState("");
  const [folders, setFolders] = useState<CollectionDTO[]>([]);
  const [suggestedTags, setSuggestedTags] = useState<string[]>([
    "jev:go",
    "jev:evidence",
    "jev:value",
    "inspiration",
    "reference",
    "design",
  ]);
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [offlineErr, setOfflineErr] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoadingMeta(true);
    void (async () => {
      try {
        const [folderList, facets] = await Promise.all([
          client.listFolders(),
          client.getFacets().catch(() => null),
        ]);
        if (cancelled) return;
        setFolders(folderList);
        if (facets?.tags?.length) {
          const merged = new Set([
            ...facets.tags.slice(0, 20).map((b) => b.value),
            "jev:go",
            "jev:evidence",
            "jev:value",
            "inspiration",
            "reference",
          ]);
          setSuggestedTags([...merged]);
        }
        setOfflineErr(null);
      } catch (err) {
        if (!cancelled && isDaemonOfflineError(err)) {
          setOfflineErr(err instanceof Error ? err.message : "Daemon unreachable");
        }
      } finally {
        if (!cancelled) setLoadingMeta(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [client, reloadNonce]);

  if (offlineErr) {
    return (
      <DaemonOfflineView
        connection={connection}
        errorMessage={offlineErr}
        onRetry={() => setReloadNonce((n) => n + 1)}
      />
    );
  }

  async function handleSubmit() {
    if (submitting) return;
    const tags = [...selectedTags, ...parseTagCSV(extraTags), "raycast"];

    if (kind === "url") {
      if (!/^https?:\/\/\S+/i.test(url.trim())) {
        await showToast({ style: Toast.Style.Failure, title: "Please enter a valid http(s) URL" });
        return;
      }
    } else if (!content.trim()) {
      await showToast({ style: Toast.Style.Failure, title: "Please enter spark content first" });
      return;
    }

    setSubmitting(true);
    const toast = await showToast({ style: Toast.Style.Animated, title: "Saving to Weft Vault…" });
    try {
      let assetId = "";
      let savedTitle = title.trim();
      let deduplicated = false;

      if (kind === "url") {
        const res = await client.captureURL({
          url: url.trim(),
          title: title.trim(),
          note: content.trim(),
          tags,
          stage,
          collection_id: folderId,
          auto_tag: true,
        });
        assetId = res.asset.id;
        savedTitle = res.asset.title || url.trim();
        deduplicated = res.deduplicated;
      } else if (kind === "snippet") {
        const res = await client.captureSnippet({
          title: title.trim() || content.trim().split(/\r?\n/)[0].slice(0, 56),
          content: content.trim(),
          language: language.trim() || "plaintext",
          tags,
          stage,
          collection_id: folderId,
          auto_tag: true,
        });
        assetId = res.asset.id;
        savedTitle = res.asset.title;
        deduplicated = res.deduplicated;
      } else {
        const res = await client.captureThought({
          title: title.trim(),
          content: content.trim(),
          kind,
          source_type: "cli",
          tool_name: "weft-raycast",
          tags,
          stage,
          collection_id: folderId,
          auto_tag: true,
          auto_summarize: true,
        });
        assetId = res.asset.id;
        savedTitle = res.asset.title;
        deduplicated = res.deduplicated;
      }

      toast.style = Toast.Style.Success;
      toast.title = deduplicated ? "Saved (deduplicated)" : "Captured to Weft Vault";
      toast.message = savedTitle;
      if (assetId) {
        toast.primaryAction = {
          title: "Open in Weft",
          onAction: () => {
            void open(buildOpenAssetDeepLink(assetId));
          },
        };
      }
      await popToRoot();
    } catch (err) {
      toast.style = Toast.Style.Failure;
      toast.title = "Capture failed";
      toast.message = err instanceof Error ? err.message : String(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Form
      isLoading={loadingMeta || submitting}
      navigationTitle="Quick Capture Spark"
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Save to Weft Vault" icon={Icon.Plus} onSubmit={handleSubmit} />
        </ActionPanel>
      }
    >
      <Form.Dropdown
        id="kind"
        title="Capture Kind"
        value={kind}
        onChange={(v) => setKind(v as SparkKind)}
      >
        <Form.Dropdown.Item value="thought" title="Thought Spark (灵感)" icon={Icon.LightBulb} />
        <Form.Dropdown.Item value="url" title="URL Bookmark (网页书签)" icon={Icon.Globe} />
        <Form.Dropdown.Item value="prompt" title="Prompt (提示词)" icon={Icon.Stars} />
        <Form.Dropdown.Item value="snippet" title="Code Snippet (代码片段)" icon={Icon.Code} />
      </Form.Dropdown>

      {kind === "url" ? (
        <Form.TextField
          id="url"
          title="URL"
          placeholder="https://..."
          value={url}
          onChange={setUrl}
        />
      ) : null}

      <Form.TextField
        id="title"
        title="Title"
        placeholder="Optional — auto-derived if left blank"
        value={title}
        onChange={setTitle}
      />

      <Form.TextArea
        id="content"
        title={kind === "url" ? "Note" : "Content"}
        placeholder={
          kind === "url"
            ? "Why is this worth keeping?"
            : "Write a thought spark, prompt, or code snippet (Markdown supported)…"
        }
        value={content}
        onChange={setContent}
      />

      {kind === "snippet" ? (
        <Form.TextField
          id="language"
          title="Language"
          placeholder="typescript, go, css, markdown…"
          value={language}
          onChange={setLanguage}
        />
      ) : null}

      <Form.Separator />

      <Form.Dropdown id="folder" title="Target Folder" value={folderId} onChange={setFolderId}>
        <Form.Dropdown.Item value="" title="Vault Root (Unfiled)" />
        {folders.map((folder) => (
          <Form.Dropdown.Item
            key={folder.id}
            value={folder.id}
            title={`${folder.name} (${folder.item_count})`}
          />
        ))}
      </Form.Dropdown>

      <Form.Dropdown
        id="stage"
        title="Stage"
        value={stage}
        onChange={(v) => setStage(v as AssetStage)}
      >
        <Form.Dropdown.Item value="spark" title="Spark (灵感)" />
        <Form.Dropdown.Item value="curated" title="Curated (精选)" />
        <Form.Dropdown.Item value="building" title="Building (构建)" />
        <Form.Dropdown.Item value="realized" title="Realized (成品)" />
      </Form.Dropdown>

      <Form.TagPicker
        id="tags"
        title="Tags"
        value={selectedTags}
        onChange={setSelectedTags}
      >
        {suggestedTags.map((tag) => (
          <Form.TagPicker.Item key={tag} value={tag} title={tag} />
        ))}
      </Form.TagPicker>

      <Form.TextField
        id="extraTags"
        title="More Tags"
        placeholder="comma-separated tags"
        value={extraTags}
        onChange={setExtraTags}
      />
    </Form>
  );
}
