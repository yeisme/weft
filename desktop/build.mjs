import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SUPPORTED_TARGETS = new Set([
  "darwin/arm64",
  "darwin/amd64",
  "linux/amd64",
  "linux/arm64",
  "windows/amd64",
]);

function hostTarget() {
  const osName = process.platform === "win32" ? "windows" : process.platform === "darwin" ? "darwin" : "linux";
  const arch = process.arch === "arm64" ? "arm64" : process.arch === "x64" ? "amd64" : process.arch;
  return `${osName}/${arch}`;
}

function readConfigVersion(desktopDir) {
  const cfgPath = path.join(desktopDir, "mygo.config.ts");
  if (existsSync(cfgPath)) {
    const raw = readFileSync(cfgPath, "utf8");
    const m = raw.match(/version:\s*"([^"]+)"/);
    if (m && m[1]) return m[1];
  }
  const studioPkg = path.resolve(desktopDir, "../studio/package.json");
  if (existsSync(studioPkg)) {
    const pkg = JSON.parse(readFileSync(studioPkg, "utf8"));
    if (pkg.version && typeof pkg.version === "string") return pkg.version;
  }
  return "0.2.0";
}

function parseArgs(argv, desktopDir) {
  let prepare = false;
  let bundle = false;
  let target = "";
  let version = "";

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--prepare") {
      prepare = true;
    } else if (arg === "--bundle") {
      bundle = true;
    } else if (arg.startsWith("--target=")) {
      target = arg.slice("--target=".length);
    } else if (arg === "--target") {
      target = argv[++i] ?? "";
    } else if (arg.startsWith("--version=")) {
      version = arg.slice("--version=".length);
    } else if (arg === "--version") {
      version = argv[++i] ?? "";
    } else {
      console.error(`Unknown argument: ${arg}`);
      process.exit(1);
    }
  }

  if (target !== "") {
    if (!SUPPORTED_TARGETS.has(target)) {
      console.error(`Unsupported --target "${target}". Supported: ${Array.from(SUPPORTED_TARGETS).join(", ")}`);
      process.exit(1);
    }
  } else {
    target = hostTarget();
  }

  if (version === "") {
    version = readConfigVersion(desktopDir);
  }
  const [targetOs, targetArch] = target.split("/");
  return { prepare, bundle, target, targetOs, targetArch, version };
}

function xmlEscape(value) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function buildInfoPlist(version) {
  const safeVersion = xmlEscape(version);
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>Weft</string>
  <key>CFBundleDisplayName</key>
  <string>Weft</string>
  <key>CFBundleIdentifier</key>
  <string>com.yeisme.weft</string>
  <key>CFBundleVersion</key>
  <string>${safeVersion}</string>
  <key>CFBundleShortVersionString</key>
  <string>${safeVersion}</string>
  <key>CFBundleExecutable</key>
  <string>weft-desktop</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>NSHighResolutionCapable</key>
  <true/>
</dict>
</plist>
`;
}

function buildDesktopEntry(version) {
  return `[Desktop Entry]
Type=Application
Name=Weft
Version=${version}
Exec=weft-desktop
Terminal=false
Categories=Development;Graphics;
`;
}

function runCommand(command, args, cwd, env) {
  const result = spawnSync(command, args, { cwd, env, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function prepareRenderer(desktopDir) {
  const studioDist = path.resolve(desktopDir, "../studio/dist");
  const rendererDir = path.join(desktopDir, "renderer");
  mkdirSync(rendererDir, { recursive: true });

  // Preserve .gitkeep (the only tracked file in desktop/renderer/).
  for (const entry of readdirSync(rendererDir)) {
    if (entry === ".gitkeep") continue;
    rmSync(path.join(rendererDir, entry), { recursive: true, force: true });
  }

  if (existsSync(studioDist)) {
    cpSync(studioDist, rendererDir, { recursive: true });
  }

  if (!existsSync(path.join(rendererDir, "index.html"))) {
    writeFileSync(
      path.join(rendererDir, "index.html"),
      "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>Weft Studio</title></head><body><div id=\"root\">Weft Studio</div></body></html>\n",
    );
  }
  if (!existsSync(path.join(rendererDir, "capsule.html"))) {
    writeFileSync(
      path.join(rendererDir, "capsule.html"),
      "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>Weft Capsule</title></head><body><div id=\"capsule-root\">Weft Capsule</div></body></html>\n",
    );
  }
}

function withRootGoWorkEnv(repoRoot, baseEnv, fn) {
  const relativePromptRepo = path.resolve(repoRoot, "../yeisme-agent-templates/shared/promptrepo/go.mod");
  if (baseEnv.GOWORK || existsSync(relativePromptRepo)) {
    return fn(baseEnv);
  }
  const fallbackPromptRepo = "/Users/yeisme/workspace/yeisme-agent-templates/shared/promptrepo";
  if (!existsSync(path.join(fallbackPromptRepo, "go.mod"))) {
    return fn(baseEnv);
  }
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "weft-gowork-"));
  const workPath = path.join(tmpDir, "go.work");
  writeFileSync(
    workPath,
    `go 1.27.1\n\nuse (\n\t${repoRoot}\n)\n\nreplace github.com/yeisme/promptrepo => ${fallbackPromptRepo}\n`,
  );
  try {
    return fn({ ...baseEnv, GOWORK: workPath });
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

function stageTemplateRegistry(repoRoot, resourcesBinDir, opts, goEnv) {
  const ext = opts.targetOs === "windows" ? ".exe" : "";
  const dest = path.join(resourcesBinDir, `template-registry${ext}`);
  const isHost = opts.target === hostTarget();

  const envOverride = (process.env.WEFT_REGISTRY_BIN || "").trim();
  if (envOverride && existsSync(envOverride)) {
    copyFileSync(envOverride, dest);
    if (opts.targetOs !== "windows") chmodSync(dest, 0o755);
    return;
  }

  const prebuiltCandidates = [
    path.resolve(repoRoot, "../yeisme-agent-templates/bin/template-registry" + ext),
    "/Users/yeisme/workspace/yeisme-agent-templates/bin/template-registry" + ext,
  ];
  if (isHost) {
    const prebuilt = prebuiltCandidates.find((p) => existsSync(p));
    if (prebuilt) {
      copyFileSync(prebuilt, dest);
      if (opts.targetOs !== "windows") chmodSync(dest, 0o755);
      return;
    }
  }

  const repoCandidates = [
    path.resolve(repoRoot, "../yeisme-agent-templates"),
    "/Users/yeisme/workspace/yeisme-agent-templates",
  ];
  const templatesRepo = repoCandidates.find((dir) => existsSync(path.join(dir, "go.mod")));
  if (templatesRepo) {
    runCommand(
      "go",
      ["build", "-trimpath", "-ldflags", "-s -w", "-o", dest, "./cmd/template-registry"],
      templatesRepo,
      goEnv,
    );
    if (opts.targetOs !== "windows") chmodSync(dest, 0o755);
    return;
  }

  throw new Error(
    "Unable to locate or build template-registry binary (set WEFT_REGISTRY_BIN or place yeisme-agent-templates sibling repo)",
  );
}

const desktopDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(desktopDir, "..");
const opts = parseArgs(process.argv.slice(2), desktopDir);

prepareRenderer(desktopDir);

if (!opts.prepare) {
  const goEnv = {
    ...process.env,
    CGO_ENABLED: "0",
    GOOS: opts.targetOs,
    GOARCH: opts.targetArch,
    GOPRIVATE: process.env.GOPRIVATE || "github.com/yeisme/*",
  };
  const desktopLdflags = `-s -w -X main.appVersion=${opts.version}`;
  const weftLdflags = `-s -w -X github.com/yeisme/weft/internal/app.Version=${opts.version}`;
  const ext = opts.targetOs === "windows" ? ".exe" : "";

  if (opts.bundle) {
    const bundleDir = path.join(desktopDir, "dist", `weft-desktop-${opts.targetOs}-${opts.targetArch}`);
    rmSync(bundleDir, { recursive: true, force: true });

    let desktopOut;
    let resourcesBinDir;
    if (opts.targetOs === "darwin") {
      const contentsDir = path.join(bundleDir, "Weft.app", "Contents");
      const macosDir = path.join(contentsDir, "MacOS");
      resourcesBinDir = path.join(contentsDir, "Resources", "bin");
      mkdirSync(macosDir, { recursive: true });
      mkdirSync(resourcesBinDir, { recursive: true });
      writeFileSync(path.join(contentsDir, "Info.plist"), buildInfoPlist(opts.version));
      desktopOut = path.join(macosDir, "weft-desktop");
    } else if (opts.targetOs === "linux") {
      resourcesBinDir = path.join(bundleDir, "resources", "bin");
      mkdirSync(resourcesBinDir, { recursive: true });
      writeFileSync(path.join(bundleDir, "weft.desktop"), buildDesktopEntry(opts.version));
      desktopOut = path.join(bundleDir, "weft-desktop");
    } else {
      resourcesBinDir = path.join(bundleDir, "resources", "bin");
      mkdirSync(resourcesBinDir, { recursive: true });
      desktopOut = path.join(bundleDir, "weft-desktop.exe");
    }

    // 1. Build weft-desktop thin MyGo host (CGO_ENABLED=0).
    runCommand("go", ["build", "-trimpath", "-ldflags", desktopLdflags, "-o", desktopOut, "."], desktopDir, goEnv);
    if (opts.targetOs !== "windows") chmodSync(desktopOut, 0o755);

    // 2. Build bundled weft CLI/daemon binary (CGO_ENABLED=0).
    const weftOut = path.join(resourcesBinDir, `weft${ext}`);
    withRootGoWorkEnv(repoRoot, goEnv, (rootEnv) => {
      runCommand("go", ["build", "-trimpath", "-ldflags", weftLdflags, "-o", weftOut, "./cmd/weft"], repoRoot, rootEnv);
    });
    if (opts.targetOs !== "windows") chmodSync(weftOut, 0o755);

    // 3. Stage bundled template-registry binary (executable).
    stageTemplateRegistry(repoRoot, resourcesBinDir, opts, goEnv);
  } else {
    mkdirSync(path.join(desktopDir, "build"), { recursive: true });
    const outFile = path.join("build", `weft-desktop${ext}`);
    runCommand("go", ["build", "-trimpath", "-ldflags", desktopLdflags, "-o", outFile, "."], desktopDir, goEnv);
  }
}
