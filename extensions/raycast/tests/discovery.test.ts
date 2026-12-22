import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  buildAssetRef,
  buildOpenAssetDeepLink,
  buildSearchDeepLink,
  candidateDiscoveryPaths,
  DEFAULT_LOCAL_ENDPOINT,
  resolveConnection,
  resolveWeftDataDir,
} from "../src/lib/discovery.ts";

test("resolveWeftDataDir handles preference, WEFT_DATA env, macOS, Linux XDG, and Windows paths", () => {
  assert.equal(
    resolveWeftDataDir({
      platform: "darwin",
      homedir: "/Users/alice",
      env: {},
    }),
    "/Users/alice/Library/Application Support/weft",
  );

  assert.equal(
    resolveWeftDataDir({
      platform: "darwin",
      homedir: "/Users/alice",
      env: { WEFT_DATA: "~/custom-weft" },
    }),
    "/Users/alice/custom-weft",
  );

  assert.equal(
    resolveWeftDataDir({
      platform: "darwin",
      homedir: "/Users/alice",
      env: { WEFT_DATA: "/env/weft" },
      preferenceDataDir: "/pref/weft",
    }),
    "/pref/weft",
  );

  assert.equal(
    resolveWeftDataDir({
      platform: "linux",
      homedir: "/home/bob",
      env: { XDG_DATA_HOME: "/home/bob/.xdg-data" },
    }),
    "/home/bob/.xdg-data/weft",
  );

  assert.equal(
    resolveWeftDataDir({
      platform: "linux",
      homedir: "/home/bob",
      env: {},
    }),
    "/home/bob/.local/share/weft",
  );

  assert.equal(
    resolveWeftDataDir({
      platform: "win32",
      homedir: "C:\\Users\\carol",
      env: { LOCALAPPDATA: "C:\\Users\\carol\\AppData\\Local" },
    }),
    "C:\\Users\\carol\\AppData\\Local\\weft",
  );
});

test("resolveConnection zero-config reads run/weftd.json and token_path automatically", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "weft-raycast-disc-"));
  try {
    const runDir = path.join(tmpDir, "run");
    fs.mkdirSync(runDir, { recursive: true });
    const tokPath = path.join(runDir, "token");
    fs.writeFileSync(tokPath, "wft_local_secret_12345\n", "utf8");
    fs.writeFileSync(
      path.join(runDir, "weftd.json"),
      JSON.stringify({
        pid: 4242,
        version: "0.2.0",
        api: 1,
        endpoint: "http://127.0.0.1:18999/",
        token_path: tokPath,
      }),
      "utf8",
    );

    const conn = resolveConnection({
      env: { WEFT_DATA: tmpDir },
      platform: "darwin",
      homedir: "/Users/alice",
    });

    assert.equal(conn.source, "discovery");
    assert.equal(conn.endpoint, "http://127.0.0.1:18999");
    assert.equal(conn.token, "wft_local_secret_12345");
    assert.equal(conn.tokenPath, tokPath);
    assert.equal(conn.discovery?.pid, 4242);
    assert.equal(conn.isUnixSocket, false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("resolveConnection supports run/discovery.json alias and relative token_path", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "weft-raycast-alias-"));
  try {
    const runDir = path.join(tmpDir, "run");
    fs.mkdirSync(runDir, { recursive: true });
    fs.writeFileSync(path.join(runDir, "session.tok"), "tok_relative_abc\n", "utf8");
    fs.writeFileSync(
      path.join(runDir, "discovery.json"),
      JSON.stringify({
        endpoint: "unix://" + path.join(runDir, "weftd.sock"),
        token_path: "session.tok",
      }),
      "utf8",
    );

    const conn = resolveConnection({
      env: { WEFT_DATA: tmpDir },
      platform: "darwin",
    });

    assert.equal(conn.source, "discovery");
    assert.equal(conn.isUnixSocket, true);
    assert.equal(conn.socketPath, path.join(runDir, "weftd.sock"));
    assert.equal(conn.token, "tok_relative_abc");
    assert.equal(conn.discoveryPath, path.join(runDir, "discovery.json"));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("resolveConnection prefers Raycast preferences override over local discovery", () => {
  const files = new Map<string, string>([
    [
      "/Users/alice/Library/Application Support/weft/run/weftd.json",
      JSON.stringify({
        endpoint: "http://127.0.0.1:17788",
        token_path: "/Users/alice/Library/Application Support/weft/run/token",
      }),
    ],
    ["/Users/alice/Library/Application Support/weft/run/token", "local-tok"],
  ]);
  const fsOps = {
    existsSync: (p: string) => files.has(p),
    readFileSync: (p: string) => files.get(p) ?? "",
  };

  const remote = resolveConnection({
    platform: "darwin",
    homedir: "/Users/alice",
    env: {},
    fsOps,
    preferences: {
      endpoint: "https://weft.internal.example/",
      token: "remote-override-token",
    },
  });

  assert.equal(remote.source, "preference");
  assert.equal(remote.endpoint, "https://weft.internal.example");
  assert.equal(remote.token, "remote-override-token");

  const fallback = resolveConnection({
    platform: "darwin",
    homedir: "/Users/nobody",
    env: {},
    fsOps: { existsSync: () => false, readFileSync: () => "" },
  });
  assert.equal(fallback.source, "default");
  assert.equal(fallback.endpoint, DEFAULT_LOCAL_ENDPOINT);
  assert.equal(fallback.token, "");
  assert.deepEqual(candidateDiscoveryPaths("/data/weft", "darwin"), [
    "/data/weft/run/weftd.json",
    "/data/weft/run/discovery.json",
  ]);
});

test("deep link and weft:// reference helpers encode ids and queries cleanly", () => {
  assert.equal(buildAssetRef("ast_01ABC"), "weft://asset/ast_01ABC");
  assert.equal(buildAssetRef("ast_01ABC", "reg_7"), "weft://asset/ast_01ABC#region=reg_7");
  assert.equal(
    buildOpenAssetDeepLink("ast_01ABC", "reg_7"),
    "weft://open?route=%2Flibrary&asset=ast_01ABC&region=reg_7",
  );
  assert.equal(
    buildSearchDeepLink("stage:spark color:#A8482A"),
    "weft://search?q=stage%3Aspark+color%3A%23A8482A",
  );
});
