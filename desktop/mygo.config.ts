import { defineConfig } from "mygo-cli";

const targetOs =
  process.env.WEFT_TARGET_OS ||
  (process.platform === "win32" ? "windows" : process.platform === "darwin" ? "darwin" : "linux");
const targetArch =
  process.env.WEFT_TARGET_ARCH ||
  (process.arch === "arm64" ? "arm64" : process.arch === "x64" ? "amd64" : process.arch);

const signingIdentity = (process.env.WEFT_SIGN_IDENTITY || "").trim();
const notarizeProfile = (process.env.WEFT_NOTARIZE_PROFILE || "").trim();
const notarizeKeychain = (process.env.WEFT_NOTARIZE_KEYCHAIN || "").trim();

const updatePublicKey = (process.env.WEFT_UPDATE_PUBLIC_KEY || "").trim();
const updateUrl = (process.env.WEFT_UPDATE_URL || "").trim();
const updateGithub = (process.env.WEFT_UPDATE_GITHUB || "").trim();

export default defineConfig({
  name: "Weft",
  identifier: "com.yeisme.weft",
  version: "1.0.0",
  urlSchemes: ["weft"],
  devUrl: "http://127.0.0.1:5178",
  devCommand: "bun run --cwd ../studio dev",
  buildCommand: "node build.mjs --prepare",
  out: "build",
  // Platform-scoped bundled CLI/daemon binaries: resources/<os>-<arch>/bin/*
  resources: [`resources/${targetOs}-${targetArch}/bin`],
  macos: {
    signingIdentity: signingIdentity || "-",
    ...(notarizeProfile
      ? {
          notarize: {
            keychainProfile: notarizeProfile,
            ...(notarizeKeychain ? { keychain: notarizeKeychain } : {}),
          },
        }
      : {}),
  },
  ...(updatePublicKey && (updateUrl || updateGithub)
    ? {
        updates: {
          publicKey: updatePublicKey,
          ...(updateUrl ? { url: updateUrl } : { github: updateGithub }),
          deltas: 3,
        },
      }
    : {}),
});
