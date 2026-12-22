import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  RaycastPreferences,
  ResolvedConnection,
  WeftDiscoveryRecord,
} from "./types.ts";

export const DEFAULT_LOCAL_ENDPOINT = "http://127.0.0.1:17788";

export interface DiscoveryFS {
  readFileSync(filePath: string, encoding: "utf8"): string;
  existsSync(filePath: string): boolean;
}

export interface ResolveDataDirOptions {
  env?: Record<string, string | undefined>;
  platform?: NodeJS.Platform | string;
  homedir?: string;
  preferenceDataDir?: string;
}

export interface ResolveConnectionOptions extends ResolveDataDirOptions {
  preferences?: RaycastPreferences;
  fsOps?: DiscoveryFS;
}

const defaultFS: DiscoveryFS = {
  readFileSync: (p, enc) => fs.readFileSync(p, enc),
  existsSync: (p) => fs.existsSync(p),
};

export function expandHome(rawPath: string, homeDir: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) return trimmed;
  if (trimmed === "~") return homeDir;
  if (trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    return path.join(homeDir, trimmed.slice(2));
  }
  return trimmed;
}

export function normalizeEndpoint(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("unix://")) {
    return trimmed;
  }
  return trimmed.replace(/\/+$/, "");
}

export function parseUnixEndpoint(endpoint: string): { isUnixSocket: boolean; socketPath?: string } {
  const trimmed = endpoint.trim();
  if (trimmed.startsWith("unix://")) {
    const sock = trimmed.slice("unix://".length).trim();
    return { isUnixSocket: Boolean(sock), socketPath: sock || undefined };
  }
  return { isUnixSocket: false };
}

/**
 * Mirrors Weft Go daemon's internal/platform/paths.go ResolveDataDir order:
 * 1. Explicit preference dataDir override
 * 2. WEFT_DATA environment variable
 * 3. macOS: ~/Library/Application Support/weft
 * 4. Windows: %LOCALAPPDATA%\weft -> %APPDATA%\weft -> ~/AppData/Local/weft
 * 5. Linux / Unix: $XDG_DATA_HOME/weft -> ~/.local/share/weft
 */
export function resolveWeftDataDir(options: ResolveDataDirOptions = {}): string {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const home = (options.homedir ?? os.homedir()).trim();
  const pathApi = platform === "win32" ? path.win32 : path.posix;

  const prefDir = options.preferenceDataDir?.trim();
  if (prefDir) {
    return pathApi.normalize(expandHome(prefDir, home));
  }

  const envDir = env.WEFT_DATA?.trim();
  if (envDir) {
    return pathApi.normalize(expandHome(envDir, home));
  }

  if (platform === "darwin") {
    return pathApi.join(home, "Library", "Application Support", "weft");
  }

  if (platform === "win32") {
    const localAppData = env.LOCALAPPDATA?.trim();
    if (localAppData) return pathApi.join(localAppData, "weft");
    const appData = env.APPDATA?.trim();
    if (appData) return pathApi.join(appData, "weft");
    return pathApi.join(home, "AppData", "Local", "weft");
  }

  const xdg = env.XDG_DATA_HOME?.trim();
  if (xdg) {
    return pathApi.join(pathApi.normalize(expandHome(xdg, home)), "weft");
  }
  return pathApi.join(home, ".local", "share", "weft");
}

/**
 * Checks both `run/weftd.json` (written by internal/daemon/discovery.go)
 * and `run/discovery.json` (documented alias) so zero-config discovery works seamlessly.
 */
export function candidateDiscoveryPaths(dataDir: string, platform: string = process.platform): string[] {
  const pathApi = platform === "win32" ? path.win32 : path.posix;
  const runDir = pathApi.join(dataDir, "run");
  return [
    pathApi.join(runDir, "weftd.json"),
    pathApi.join(runDir, "discovery.json"),
  ];
}

function safeReadTrimmed(filePath: string, fsOps: DiscoveryFS): string {
  if (!filePath) return "";
  try {
    if (!fsOps.existsSync(filePath)) return "";
    return fsOps.readFileSync(filePath, "utf8").trim();
  } catch {
    return "";
  }
}

export function readDiscoveryRecord(
  dataDir: string,
  options: { fsOps?: DiscoveryFS; platform?: string } = {},
): { record: WeftDiscoveryRecord; discoveryPath: string } | null {
  const fsOps = options.fsOps ?? defaultFS;
  const candidates = candidateDiscoveryPaths(dataDir, options.platform);
  for (const filePath of candidates) {
    try {
      if (!fsOps.existsSync(filePath)) continue;
      const raw = fsOps.readFileSync(filePath, "utf8");
      const parsed = JSON.parse(raw) as Partial<WeftDiscoveryRecord>;
      const endpoint = typeof parsed.endpoint === "string" ? normalizeEndpoint(parsed.endpoint) : "";
      if (!endpoint) continue;
      const record: WeftDiscoveryRecord = {
        pid: typeof parsed.pid === "number" ? parsed.pid : undefined,
        version: typeof parsed.version === "string" ? parsed.version : undefined,
        api: typeof parsed.api === "number" ? parsed.api : undefined,
        endpoint,
        token_path: typeof parsed.token_path === "string" ? parsed.token_path.trim() : undefined,
        started_at: typeof parsed.started_at === "string" ? parsed.started_at : undefined,
      };
      return { record, discoveryPath: filePath };
    } catch {
      // Ignore corrupt or partially-written file and try next candidate.
    }
  }
  return null;
}

function resolveTokenFromDisk(
  dataDir: string,
  discoveryPath: string | undefined,
  explicitTokenPath: string | undefined,
  fsOps: DiscoveryFS,
  platform: string,
): { token: string; tokenPath?: string } {
  const pathApi = platform === "win32" ? path.win32 : path.posix;
  const candidates: string[] = [];

  if (explicitTokenPath && explicitTokenPath.trim()) {
    const raw = explicitTokenPath.trim();
    if (pathApi.isAbsolute(raw)) {
      candidates.push(raw);
    } else if (discoveryPath) {
      candidates.push(pathApi.resolve(pathApi.dirname(discoveryPath), raw));
    } else {
      candidates.push(pathApi.resolve(dataDir, raw));
    }
  }

  candidates.push(pathApi.join(dataDir, "run", "token"));
  candidates.push(pathApi.join(dataDir, "local_auth_token"));

  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (!candidate || seen.has(candidate)) continue;
    seen.add(candidate);
    const token = safeReadTrimmed(candidate, fsOps);
    if (token) {
      return { token, tokenPath: candidate };
    }
  }
  return { token: "" };
}

/**
 * Resolves the Weft connection with zero manual config by default:
 * 1. Raycast preference endpoint override (for remote/custom setups)
 * 2. WEFT_ENDPOINT environment variable
 * 3. Local discovery record (`run/weftd.json` or `run/discovery.json`) + `token_path`
 * 4. Default loopback endpoint `http://127.0.0.1:17788` (+ local token fallback)
 */
export function resolveConnection(options: ResolveConnectionOptions = {}): ResolvedConnection {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const fsOps = options.fsOps ?? defaultFS;
  const prefs = options.preferences ?? {};

  const dataDir = resolveWeftDataDir({
    env,
    platform,
    homedir: options.homedir,
    preferenceDataDir: prefs.dataDir,
  });

  const discovered = readDiscoveryRecord(dataDir, { fsOps, platform });
  const prefEndpoint = normalizeEndpoint(prefs.endpoint ?? "");
  const prefToken = (prefs.token ?? "").trim();
  const envEndpoint = normalizeEndpoint(env.WEFT_ENDPOINT ?? "");
  const envToken = (env.WEFT_TOKEN ?? "").trim();

  if (prefEndpoint) {
    let token = prefToken || envToken;
    let tokenPath: string | undefined;
    if (!token && discovered && discovered.record.endpoint === prefEndpoint) {
      const disk = resolveTokenFromDisk(
        dataDir,
        discovered.discoveryPath,
        discovered.record.token_path,
        fsOps,
        platform,
      );
      token = disk.token;
      tokenPath = disk.tokenPath;
    }
    const unix = parseUnixEndpoint(prefEndpoint);
    return {
      endpoint: prefEndpoint,
      token,
      source: "preference",
      dataDir,
      discoveryPath: discovered?.discoveryPath,
      tokenPath,
      discovery: discovered?.record,
      ...unix,
    };
  }

  if (envEndpoint) {
    let token = prefToken || envToken;
    let tokenPath: string | undefined;
    if (!token) {
      const disk = resolveTokenFromDisk(
        dataDir,
        discovered?.discoveryPath,
        discovered?.record.token_path,
        fsOps,
        platform,
      );
      token = disk.token;
      tokenPath = disk.tokenPath;
    }
    const unix = parseUnixEndpoint(envEndpoint);
    return {
      endpoint: envEndpoint,
      token,
      source: "env",
      dataDir,
      discoveryPath: discovered?.discoveryPath,
      tokenPath,
      discovery: discovered?.record,
      ...unix,
    };
  }

  if (discovered) {
    const disk = resolveTokenFromDisk(
      dataDir,
      discovered.discoveryPath,
      discovered.record.token_path,
      fsOps,
      platform,
    );
    const token = prefToken || envToken || disk.token;
    const unix = parseUnixEndpoint(discovered.record.endpoint);
    return {
      endpoint: discovered.record.endpoint,
      token,
      source: "discovery",
      dataDir,
      discoveryPath: discovered.discoveryPath,
      tokenPath: disk.tokenPath,
      discovery: discovered.record,
      ...unix,
    };
  }

  const disk = resolveTokenFromDisk(dataDir, undefined, undefined, fsOps, platform);
  return {
    endpoint: DEFAULT_LOCAL_ENDPOINT,
    token: prefToken || envToken || disk.token,
    source: "default",
    dataDir,
    tokenPath: disk.tokenPath,
    isUnixSocket: false,
  };
}

export function buildAssetRef(assetId: string, regionId?: string): string {
  const id = assetId.trim();
  const base = `weft://asset/${id}`;
  return regionId?.trim() ? `${base}#region=${encodeURIComponent(regionId.trim())}` : base;
}

export function buildOpenAssetDeepLink(assetId: string, regionId?: string): string {
  const params = new URLSearchParams({
    route: "/library",
    asset: assetId.trim(),
  });
  if (regionId?.trim()) {
    params.set("region", regionId.trim());
  }
  return `weft://open?${params.toString()}`;
}

export function buildSearchDeepLink(query: string): string {
  const params = new URLSearchParams({ q: query.trim() });
  return `weft://search?${params.toString()}`;
}
