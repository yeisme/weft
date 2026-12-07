import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import os from "node:os";
import { createHash } from "node:crypto";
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
  return "1.0.0";
}

export function parseArgs(argv, desktopDir, env = process.env) {
  let prepare = false;
  let bundle = false;
  let dmg = false;
  let tarball = false;
  let skipUI = false;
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
    } else if (arg === "--dmg") {
      dmg = true;
    } else if (arg === "--tarball") {
      tarball = true;
    } else if (arg === "--skip-ui") {
      skipUI = true;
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
  if (dmg && (!bundle || targetOs !== "darwin" || process.platform !== "darwin")) {
    throw new Error("--dmg requires --bundle with a macOS target on macOS");
  }
  if (prepare && (bundle || tarball)) throw new Error("--prepare runs separately from packaging");
  if (!/^[0-9A-Za-z][0-9A-Za-z.+-]*$/.test(version)) throw new Error("Invalid release version");
  return {
    prepare, dmg, tarball, skipUI,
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

// Sign from the innermost executable out, then notarize and verify the bundle.
export function signingPlan(appBundlePath, opts = {}) {
  const identity = (opts.identity || "").trim();
  if (!identity) {
    throw new Error("macOS signing requires a signing identity (--sign or WEFT_SIGN_IDENTITY)");
  }

  const normalizedBundle = path.normalize(appBundlePath);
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
  if (result.status !== 0) throw new Error(`${command} failed (${result.signal ?? result.status})`);
}

function executeSigningPlan(appBundlePath, opts, cwd, env) {
  const tmp = opts.notarizeProfile ? mkdtempSync(path.join(os.tmpdir(), "weft-notarize-")) : null;
  try {
    const steps = signingPlan(appBundlePath, {
      identity: opts.signIdentity,
      entitlements: opts.entitlements,
      notarizeProfile: opts.notarizeProfile,
      notarizeKeychain: opts.notarizeKeychain,
      archivePath: tmp && path.join(tmp, "Weft.app.zip"),
    });
    for (const step of steps) runCommand(step.command, step.args, cwd, env);
  } finally {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
  }
}

function prepareRenderer(desktopDir, studioDist) {
  const rendererDir = path.join(desktopDir, "renderer");
  mkdirSync(rendererDir, { recursive: true });

  // Preserve .gitkeep (the only tracked file in desktop/renderer/).
  for (const entry of readdirSync(rendererDir)) {
    if (entry === ".gitkeep") continue;
    rmSync(path.join(rendererDir, entry), { recursive: true, force: true });
  }

  if (studioDist && existsSync(studioDist)) {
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

function buildWeft(repoRoot, output, opts, env, studioDist) {
  const ldflags = `-s -w -X github.com/yeisme/weft/internal/app.Version=${opts.version}`;
  const compile = () => runCommand("go", ["build", "-trimpath", "-ldflags", ldflags, "-o", output, "./cmd/weft"], repoRoot, env);
  if (!studioDist) return compile();

  const dist = path.join(repoRoot, "internal/webui/dist");
  // Exclusive staging also preserves ignored assets and restores on compiler failure.
  const backup = path.join(path.dirname(dist), ".release-staging");
  mkdirSync(backup);
  const saved = path.join(backup, "dist");
  try {
    renameSync(dist, saved);
    try {
      cpSync(studioDist, dist, { recursive: true });
      compile();
    } finally {
      rmSync(dist, { recursive: true, force: true });
      renameSync(saved, dist);
    }
  } finally {
    if (!existsSync(saved)) rmSync(backup, { recursive: true, force: true });
  }
}

function packageTarball(binary, output, env) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), "weft-tar-"));
  try {
    const name = path.basename(binary);
    copyFileSync(binary, path.join(tmp, name));
    const sha = createHash("sha256").update(readFileSync(binary)).digest("hex");
    writeFileSync(path.join(tmp, "SHA256SUMS"), `${sha}  ${name}\n`);
    runCommand("tar", ["-czf", output, name, "SHA256SUMS"], tmp, env);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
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

  const builtUI = path.join(repoRoot, "studio/dist");
  const studioDist = !opts.skipUI && existsSync(path.join(builtUI, "index.html")) ? builtUI : null;
  if (opts.bundle && !opts.skipUI && !studioDist) {
    throw new Error("Build studio/dist with bun run build in studio, or pass --skip-ui");
  }
  if (!opts.tarball || opts.bundle) prepareRenderer(desktopDir, studioDist);

  if (!opts.prepare) {
    const goEnv = {
      ...process.env,
      CGO_ENABLED: "0",
      GOOS: opts.targetOs,
      GOARCH: opts.targetArch,
      GOPRIVATE: process.env.GOPRIVATE || "github.com/yeisme/*",
    };
    const desktopLdflags = `-s -w -X main.appVersion=${opts.version}`;
    const dist = path.join(desktopDir, "dist");
    let bundledWeft;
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

      bundledWeft = path.join(resourcesBinDir, `weft${ext}`);
      buildWeft(repoRoot, bundledWeft, opts, goEnv, studioDist);
      if (opts.sign && opts.targetOs === "darwin") {
        executeSigningPlan(appBundlePath, opts, desktopDir, process.env);
      }
      if (opts.dmg) {
        const output = path.join(dist, `Weft-${opts.version}-${opts.targetArch}.dmg`);
        runCommand("hdiutil", ["create", "-ov", "-format", "UDZO", "-volname", "Weft", "-srcfolder", bundleDir, output], desktopDir, goEnv);
      }
    } else if (!opts.tarball) {
      mkdirSync(path.join(desktopDir, "build"), { recursive: true });
      const outFile = path.join("build", `weft-desktop${ext}`);
      runCommand("go", ["build", "-trimpath", "-ldflags", desktopLdflags, "-o", outFile, "."], desktopDir, goEnv);
    }
    if (opts.tarball) {
      mkdirSync(dist, { recursive: true });
      const output = path.join(dist, `weft-${opts.version}-${opts.targetOs}-${opts.targetArch}.tar.gz`);
      if (bundledWeft) {
        packageTarball(bundledWeft, output, goEnv);
      } else {
        const tmp = mkdtempSync(path.join(os.tmpdir(), "weft-cli-"));
        try {
          const binary = path.join(tmp, `weft${ext}`);
          buildWeft(repoRoot, binary, opts, goEnv, studioDist);
          packageTarball(binary, output, goEnv);
        } finally {
          rmSync(tmp, { recursive: true, force: true });
        }
      }
    }
  }
}

const isEntrypoint = process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  main();
}
