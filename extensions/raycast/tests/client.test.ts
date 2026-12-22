import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  buildColorQuery,
  detectClipboardKind,
  formatAssetTags,
  isDaemonOfflineError,
  normalizeHexColor,
  parseTagCSV,
  WeftClient,
  WeftClientError,
} from "../src/lib/client.ts";
import { buildTempAssetFilename } from "../src/lib/clipboard-image.ts";
import type { ResolvedConnection } from "../src/lib/types.ts";

function makeConn(overrides: Partial<ResolvedConnection> = {}): ResolvedConnection {
  return {
    endpoint: "http://127.0.0.1:17788",
    token: "test-token-123",
    source: "discovery",
    dataDir: "/tmp/weft",
    isUnixSocket: false,
    ...overrides,
  };
}

test("WeftClient sends X-Weft-Token and encodes SOOTY/color queries properly", async () => {
  const seen: Array<{ url: string; method: string; headers: Record<string, string>; body?: string }> = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const headers: Record<string, string> = {};
    if (init?.headers && !(init.headers instanceof Headers) && !Array.isArray(init.headers)) {
      for (const [k, v] of Object.entries(init.headers)) {
        headers[k.toLowerCase()] = String(v);
      }
    }
    seen.push({
      url: String(input),
      method: init?.method ?? "GET",
      headers,
      body: typeof init?.body === "string" ? init.body : undefined,
    });
    return new Response(
      JSON.stringify({
        items: [
          {
            id: "ast_01",
            blob_sha256: "abc",
            title: "Swiss Poster",
            stage: "curated",
            rating: 5,
            source_type: "web",
            tags: [
              { ns: "tag", value: "poster" },
              { ns: "jev", value: "evidence" },
            ],
            collection_ids: [],
            project_ids: [],
            content_url: "/api/v1/vault/assets/ast_01/content",
            thumb_url: "/api/v1/vault/assets/ast_01/content?variant=thumb256",
            preview_url: "/api/v1/vault/assets/ast_01/content?variant=preview1024",
            revision: 2,
            created_at: "2026-12-18T00:00:00Z",
            updated_at: "2026-12-18T00:00:00Z",
          },
        ],
        total: 1,
        query_ms: 0.4,
        parsed_tokens: [],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };

  const client = new WeftClient(makeConn(), { fetchImpl: mockFetch });
  const res = await client.listAssets({
    q: "stage:curated typography",
    color: "#A8482A",
    sort: "newest",
    limit: 24,
  });

  assert.equal(res.total, 1);
  assert.equal(res.items[0].id, "ast_01");
  assert.equal(seen.length, 1);
  assert.equal(seen[0].headers["x-weft-token"], "test-token-123");
  const parsedUrl = new URL(seen[0].url);
  assert.equal(parsedUrl.pathname, "/api/v1/vault/assets");
  assert.equal(parsedUrl.searchParams.get("q"), "stage:curated typography");
  assert.equal(parsedUrl.searchParams.get("color"), "#A8482A");
  assert.equal(parsedUrl.searchParams.get("sort"), "newest");
  assert.equal(parsedUrl.searchParams.get("limit"), "24");
});

test("WeftClient captures thought, updates tags, ingests binary multipart, and surfaces structured errors", async () => {
  const requests: Array<{ url: string; method: string; contentType: string; bodyText: string }> = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    const bodyText =
      typeof init?.body === "string"
        ? init.body
        : init?.body instanceof Uint8Array || Buffer.isBuffer(init?.body)
          ? Buffer.from(init.body).toString("utf8")
          : "";
    requests.push({
      url: String(input),
      method: init?.method ?? "GET",
      contentType: headers.get("content-type") ?? "",
      bodyText,
    });

    const urlStr = String(input);
    if (urlStr.endsWith("/api/v1/capture/thought")) {
      return new Response(
        JSON.stringify({
          asset: { id: "ast_thought_1", title: "Idea", stage: "spark", tags: [] },
          deduplicated: false,
        }),
        { status: 201 },
      );
    }
    if (urlStr.endsWith("/api/v1/vault/assets/ast_thought_1")) {
      return new Response(
        JSON.stringify({
          id: "ast_thought_1",
          title: "Idea",
          stage: "spark",
          tags: [{ ns: "jev", value: "go" }],
        }),
        { status: 200 },
      );
    }
    if (urlStr.endsWith("/api/v1/vault/assets:ingest")) {
      return new Response(
        JSON.stringify({
          asset: { id: "ast_bin_1", title: "clip.png", stage: "spark", tags: [] },
          deduplicated: false,
        }),
        { status: 201 },
      );
    }
    return new Response(
      JSON.stringify({
        error: { code: "forbidden_origin", message: "invalid token", retryable: false },
      }),
      { status: 403 },
    );
  };

  const client = new WeftClient(makeConn(), { fetchImpl: mockFetch });

  const thought = await client.captureThought({
    title: "Idea",
    content: "Tactile paper stack",
    tags: ["Raycast", "#design", "design"],
  });
  assert.equal(thought.asset.id, "ast_thought_1");
  const thoughtBody = JSON.parse(requests[0].bodyText) as { tags: string[]; tool_name: string };
  assert.deepEqual(thoughtBody.tags, ["raycast", "design"]);
  assert.equal(thoughtBody.tool_name, "weft-raycast");

  const patched = await client.updateAssetTags("ast_thought_1", ["jev:go"]);
  assert.equal(patched.id, "ast_thought_1");

  const ingested = await client.ingestBinary({
    buffer: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    filename: "clip.png",
    mimeType: "image/png",
    title: "Clipboard Shot",
    tags: ["raycast", "clipboard"],
  });
  assert.equal(ingested.asset.id, "ast_bin_1");
  assert.match(requests[2].contentType, /^multipart\/form-data; boundary=/);
  assert.ok(requests[2].bodyText.includes('filename="clip.png"'));
  assert.ok(requests[2].bodyText.includes("Clipboard Shot"));

  await assert.rejects(
    () => client.health(),
    (err: unknown) => {
      assert.ok(err instanceof WeftClientError);
      assert.equal(err.status, 403);
      assert.equal(err.code, "forbidden_origin");
      assert.equal(err.retryable, false);
      assert.equal(isDaemonOfflineError(err), false);
      return true;
    },
  );
});

test("WeftClient supports unix:// domain socket transport cleanly", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "weft-raycast-uds-"));
  const sockPath = path.join(tmpDir, "weftd.sock");
  const server = http.createServer((req, res) => {
    if (req.url === "/api/v1/health" && req.headers["x-weft-token"] === "uds-secret") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          version: "0.2.0",
          api: 1,
          role: "leader",
          mode: "rw",
          active_jobs: 0,
          indexed_assets: 12,
          index_gen: 3,
          started_at: "2026-12-18T00:00:00Z",
        }),
      );
      return;
    }
    res.writeHead(401);
    res.end();
  });

  await new Promise<void>((resolve) => server.listen(sockPath, resolve));
  try {
    const client = new WeftClient(
      makeConn({
        endpoint: `unix://${sockPath}`,
        token: "uds-secret",
        isUnixSocket: true,
        socketPath: sockPath,
      }),
    );
    const health = await client.health();
    assert.equal(health.ok, true);
    assert.equal(health.indexed_assets, 12);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("utility helpers classify clipboard content, normalize colors, and format tags", () => {
  assert.equal(detectClipboardKind("https://eooo.me/lab"), "url");
  assert.equal(detectClipboardKind("#a8482a"), "color");
  assert.equal(detectClipboardKind("oklch(0.56 0.14 38)"), "color");
  assert.equal(detectClipboardKind("const x = 1;\nexport function foo() { return x; }"), "code");
  assert.equal(detectClipboardKind("Warm tactile paper folder interaction"), "text");

  assert.equal(normalizeHexColor("#abc"), "#AABBCC");
  assert.equal(normalizeHexColor("a8482a"), "#A8482A");
  assert.equal(normalizeHexColor("not-a-color"), null);

  assert.deepEqual(buildColorQuery("#a8482a", "stage:curated"), {
    color: "#A8482A",
    q: "stage:curated",
  });

  assert.deepEqual(
    formatAssetTags([
      { ns: "tag", value: "poster" },
      { ns: "jev", value: "go" },
    ]),
    ["poster", "jev:go"],
  );
  assert.deepEqual(parseTagCSV("#UI, jev:evidence，ui, Design"), ["ui", "jev:evidence", "design"]);

  // Identically titled assets get distinct temp filenames disambiguated by assetId.
  const fileA = buildTempAssetFilename("ast_01AAA111", "Hero Shot", "image/png");
  const fileB = buildTempAssetFilename("ast_01BBB222", "Hero Shot", "image/png");
  assert.notEqual(fileA, fileB);
  assert.ok(fileA.endsWith(".png"));
  assert.ok(fileB.endsWith(".png"));
});
