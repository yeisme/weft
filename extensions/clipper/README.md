# Weft Clipper 2.5 (Manifest V3 Browser Extension)

Creator-grade local-first browser clipper for **Weft Creator Workbench** — zero external CDNs, strict Manifest V3 CSP, and bilingual **中文 / English** UI matching Weft's warm-paper Editorial Atelier aesthetic.

Save web images (including opt-in hover save badges), DPR-accurate region crops, page colors (**HEX + OKLCH**), clean page Markdown, viewport screenshots, highlight sparks, and live computed `DESIGN.md` tokens directly into your local Weft Vault and Prototype Studio.

---

## Install Unpacked (Chrome / Edge / Arc / Brave)

1. **Start your local Weft daemon** (or launch `Weft.app`):
   ```sh
   weft up --addr 127.0.0.1:17788
   ```
   *(Optional: run `weft clipper install-host` so Clipper can auto-discover dynamic loopback ports via Native Messaging `com.yeisme.weft`.)*
2. **Open your browser's Extensions page**:
   - **Chrome / Brave**: `chrome://extensions`
   - **Edge**: `edge://extensions`
   - **Arc**: `arc://extensions` (or `chrome://extensions`)
3. Toggle **Developer mode** (开发者模式) **ON** in the top-right corner.
4. Click **Load unpacked** (加载已解压的扩展程序) and select:
   ```text
   extensions/clipper/
   ```
5. Pin **Weft Clipper** to your toolbar (`Alt+Shift+W` popup · `Alt+Shift+S` region crop · `Alt+Shift+C` eyedropper).

---

## 1-Click Local Pairing (No Token Copy-Paste)

1. Click the **Weft Clipper** toolbar icon (`Alt+Shift+W`) and open **Settings** (gear button or click **Offline** pill).
2. Click **1-Click Pair Local Weft / 一键配对本机 Weft**:
   - Probes optional Native Messaging host (`com.yeisme.weft`), your saved endpoint, and `127.0.0.1:17788`.
   - Calls `POST /api/v1/companion/pair:start` (`scopes: ["capture", "read", "tag"]`) and shows a **6-digit verification code**.
   - Approve the matching pairing prompt in **Weft Studio**; Clipper polls `GET /api/v1/companion/pair/{challenge_id}` once and stores your origin-bound scoped `wft_cmp_*` token cleanly in `chrome.storage.local`.
3. Manual endpoint and `X-Weft-Token` override remain available under **Manual endpoint / token** for custom/remote daemons.

---

## What's New in 2.5

- **1-Click Companion Pairing**: Zero manual token copying, origin-bound scoped tokens revocable from Weft Studio Settings.
- **Hover Save Overlay (`hover-overlay.js`)**: Opt-in Shadow DOM isolated subtle save badge on web images `≥ 160×120` px with per-domain mute list; 1-click silent ingest preserving `source_url`, `alt` title, and your default Target Folder.
- **Region Crop Capture (`region-crop.js`)**: Crosshair selection overlay (`Alt+Shift+S`, context menu, or **Shot → Region Crop**) -> `captureVisibleTab` -> DPR-accurate `OffscreenCanvas` PNG crop -> direct Vault ingest.
- **Page Eyedropper (`color-picker.js`)**: Chromium native `EyeDropper API` with automatic Shadow DOM canvas pixel sampler fallback (`Alt+Shift+C` or **Style → Eyedropper**), copying **HEX** / **OKLCH** and saving 1-click Color Swatch Sparks.

---

## Verification

Run the built-in Node test suite (Node.js 18+, zero npm install required):

```sh
node --test extensions/clipper/*.test.mjs
```

The suite verifies:
- `extractor.test.mjs`: HTML-to-Markdown extraction, `DESIGN.md` palette/typography/radii sampling, folder hierarchy, MV3 manifest/CSP/zero-CDN/i18n/HTML-ID integrity.
- `companion.test.mjs`: 1-click pairing state machine (native host discovery, probe fallback, approval/denial/expiry/cancel), Hover Save Overlay eligibility (`>= 160x120`) and domain/subdomain muting, DPR-accurate region crop math, and sRGB-to-OKLCH conversion + canvas pixel sampling.
