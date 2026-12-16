# Weft Clipper (Manifest V3 Browser Extension)

Save web images, pages, and live DOM `DESIGN.md` tokens directly into your local Weft Creator Workbench.

## Install locally (Chrome / Arc / Edge / Brave)

1. Start Weft locally on a fixed loopback port:
   ```sh
   weft up --addr 127.0.0.1:17788 --token-out ~/.weft-token
   ```
2. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select this `extensions/clipper/` directory.
3. Click the Weft Clipper icon (or press `Alt+Shift+W`), expand **Local Daemon Settings**, paste the token from `~/.weft-token`, and click **Save & Test**.

## Features

- **Right-click any image** -> **Save image to Weft** (preserves source URL, auto-palette, auto-tags).
- **Right-click any page** -> **Clip page to Weft**.
- **Popup quick capture** with custom tags and stage (`spark` / `curated`).
- **Extract `DESIGN.md`** samples computed colors & typography from the live DOM and saves a portable Design System directly into Weft Prototype Studio (`/prototypes`).
