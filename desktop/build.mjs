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

export function parseArgs(argv, desktopDir, env = process.env) {
  let prepare = false;
  let bundle = false;
  let sign = false;
  let dryRunSign = false;
  let signIdentity = (env.WEFT_SIGN_IDENTITY || "").trim();
  let entitlements = (env.WEFT_ENTITLEMENTS || "").trim();
  let notarizeProfile = (env.WEFT_NOTARIZE_PROFILE || "").trim();
  let notarizeKeychain = (env.WEFT_NOTARIZE_KEYCHAIN || "").trim();
  let target = "";
  let version = "";

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--prepare") {
      prepare = true;
    } else if (arg === "--bundle") {
      bundle = true;
    } else if (arg === "--dry-run-sign") {
      dryRunSign = true;
      sign = true;
    } else if (arg === "--sign") {
      sign = true;
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        signIdentity = next.trim();
        i += 1;
      }
    } else if (arg.startsWith("--sign=")) {
      sign = true;
      signIdentity = arg.slice("--sign=".length).trim();
    } else if (arg === "--entitlements") {
      entitlements = (argv[++i] ?? "").trim();
    } else if (arg.startsWith("--entitlements=")) {
      entitlements = arg.slice("--entitlements=".length).trim();
    } else if (arg === "--notarize-profile") {
      notarizeProfile = (argv[++i] ?? "").trim();
    } else if (arg.startsWith("--notarize-profile=")) {
      notarizeProfile = arg.slice("--notarize-profile=".length).trim();
    } else if (arg === "--notarize-keychain") {
      notarizeKeychain = (argv[++i] ?? "").trim();
    } else if (arg.startsWith("--notarize-keychain=")) {
      notarizeKeychain = arg.slice("--notarize-keychain=".length).trim();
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

  if (signIdentity !== "" && bundle) {
    sign = true;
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
  return {
    prepare,
    bundle,
    sign,
    dryRunSign,
    signIdentity,
    entitlements,
    notarizeProfile,
    notarizeKeychain,
    target,
    targetOs,
    targetArch,
    version,
  };
}

/**
 * Builds the deterministic inside-out macOS code-signing, optional notarization,
 * and verification command plan for Weft.app.
 *
 * Inside-out ordering is STRICTLY enforced without `--deep`:
 *   1. Contents/Resources/bin/template-registry
 *   2. Contents/Resources/bin/weft
 *   3. Contents/MacOS/weft-desktop
 *   4. Weft.app (NO --deep!)
 *   5. Optional notarization (ditto zip -> xcrun notarytool submit --wait -> xcrun stapler staple)
 *   6. codesign --verify --strict --verbose=2 Weft.app
 */
export function signingPlan(appBundlePath, opts = {}) {
  const identity = (opts.identity || "").trim();
  if (!identity) {
    throw new Error("macOS signing requires a signing identity (--sign or WEFT_SIGN_IDENTITY)");
  }

  const normalizedBundle = path.normalize(appBundlePath);
  const templateRegistryBin = path.join(normalizedBundle, "Contents", "Resources", "bin", "template-registry");
  const weftBin = path.join(normalizedBundle, "Contents", "Resources", "bin", "weft");
  const desktopExe = path.join(normalizedBundle, "Contents", "MacOS", "weft-desktop");

  const makeCodesignArgs = (targetPath, withEntitlements) => {
    const args = ["--force", "--options", "runtime", "--timestamp", "--sign", identity];
    if (withEntitlements && opts.entitlements) {
      args.push("--entitlements", opts.entitlements);
    }
    args.push(targetPath);
    return args;
  };

  const steps = [
    {
      name: "sign-template-registry",
      command: "codesign",
      args: makeCodesignArgs(templateRegistryBin, false),
    },
    {
      name: "sign-weft",
      command: "codesign",
      args: makeCodesignArgs(weftBin, false),
    },
    {
      name: "sign-weft-desktop",
      command: "codesign",
      args: makeCodesignArgs(desktopExe, true),
    },
    {
      name: "sign-app-bundle",
      command: "codesign",
      args: makeCodesignArgs(normalizedBundle, true),
    },
  ];

  const notarizeProfile = (opts.notarizeProfile || "").trim();
  if (notarizeProfile) {
    const archivePath = opts.archivePath || `${normalizedBundle}.zip`;
    steps.push({
      name: "archive-for-notarize",
      command: "ditto",
      args: ["-c", "-k", "--keepParent", normalizedBundle, archivePath],
    });
    const submitArgs = ["notarytool", "submit", archivePath, "--keychain-profile", notarizeProfile];
    const keychain = (opts.notarizeKeychain || "").trim();
    if (keychain) {
      submitArgs.push("--keychain", keychain);
    }
    submitArgs.push("--wait");
    steps.push({
      name: "notarize-submit",
      command: "xcrun",
      args: submitArgs,
    });
    steps.push({
      name: "notarize-staple",
      command: "xcrun",
      args: ["stapler", "staple", normalizedBundle],
    });
  }

  steps.push({
    name: "verify-signature",
    command: "codesign",
    args: ["--verify", "--strict", "--verbose=2", normalizedBundle],
  });

  return steps;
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

function executeSigningPlan(appBundlePath, opts, cwd, env) {
  const steps = signingPlan(appBundlePath, {
    identity: opts.signIdentity,
    entitlements: opts.entitlements,
    notarizeProfile: opts.notarizeProfile,
    notarizeKeychain: opts.notarizeKeychain,
  });
  for (const step of steps) {
    runCommand(step.command, step.args, cwd, env);
  }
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

function main() {
  const desktopDir = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(desktopDir, "..");
  const opts = parseArgs(process.argv.slice(2), desktopDir);

  if (opts.dryRunSign) {
    const targetOs = opts.targetOs === "darwin" ? opts.targetOs : "darwin";
    const targetArch = opts.targetArch || "arm64";
    const bundlePath = path.join(desktopDir, "dist", `weft-desktop-${targetOs}-${targetArch}`, "Weft.app");
    const plan = signingPlan(bundlePath, {
      identity: opts.signIdentity || "Developer ID Application: DryRun (TEAMID)",
      entitlements: opts.entitlements,
      notarizeProfile: opts.notarizeProfile,
      notarizeKeychain: opts.notarizeKeychain,
    });
    process.stdout.write(`${JSON.stringify(plan, null, 2)}\n`);
    return;
  }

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
      let appBundlePath = "";
      if (opts.targetOs === "darwin") {
        appBundlePath = path.join(bundleDir, "Weft.app");
        const contentsDir = path.join(appBundlePath, "Contents");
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

      // 4. Optional inside-out macOS code signing, notarization, and strict verification.
      if (opts.sign && opts.targetOs === "darwin") {
        executeSigningPlan(appBundlePath, opts, desktopDir, process.env);
      }
    } else {
      mkdirSync(path.join(desktopDir, "build"), { recursive: true });
      const outFile = path.join("build", `weft-desktop${ext}`);
      runCommand("go", ["build", "-trimpath", "-ldflags", desktopLdflags, "-o", outFile, "."], desktopDir, goEnv);
    }
  }
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  main();
}
