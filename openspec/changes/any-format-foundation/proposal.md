# Any format, part 1: the foundation

## Why

Inspiration is not only text and web pictures, and the library turns most of it away. On 2026-12-23 one real sample of each of 72 file types was uploaded to an isolated daemon built from `646eb06`:

- **40 of 72 were refused** with `UNSUPPORTED_MEDIA`: TIFF, BMP, PSD, camera RAW, FLAC, AIFF, MKV, AVI, every font, every 3D file, Word, Excel, PowerPoint, Keynote, Sketch, Figma, Procreate, EPUB.
- **HEIC and AVIF pictures were stored as `video/mp4`**, because any file with an `ftyp` box counted as a film.
- **Asking for a thumbnail of a film, a PDF or a sound returned the whole original file.** 44 Studio components ask for thumbnails.
- FLAC was refused although the audio analyser already reads it.

The list of accepted types is written down in five places that disagree.

## What Changes

- One list of formats (`internal/vault/format`) replaces the five. It names 101 formats in 15 families and says how each may be shown, read and opened.
- Anything dropped by hand is kept. A file nothing recognises is stored as `other` and can only be downloaded.
- Every file is looked at once in the background: a picture, facts the file carries (camera, pages, layers, axes, triangles), and its text. A picture comes from the file itself, from pure Go code, from the computer's own tools, or from an open Studio window, in that order. When none works, the library says so.
- `thumb256` and `preview1024` answer with a picture or `404`.
- Text inside files can be searched, two-character Chinese words included. `type:` understands the new families.
- Agents see the picture and the text of any attached file, not only of web images.

## Capabilities

### Modified Capabilities

- `vault-and-bitset-index`: what may be stored, detection, previews, facts, serving originals.
- `sooty-query-and-tags`: families in `type:`, `text:`, `has:text`, `has:preview`.
- `studio-craft-and-themes`: how a file without its own viewer is shown.
- `acp-and-dynamic-engine`: what an agent receives for an attached file.

## Impact

- **Data:** migration `019_any_format` adds `blob_facts`, the text index `blob_text` and `assets.original_name`. `blobs.media_kind` keeps its five values, so share pages, MCP and older clients are unaffected. Existing files are looked at again in the background after an upgrade; pictures that were stored as films are corrected. The old version did not keep file names, so a table, a 3D model or source code that was stored as plain text before stays plain text until it is added again.
- **API:** new optional fields on assets, `GET /vault/previews:pending`, `PUT /vault/assets/{id}/preview`, `POST /vault/assets/{id}:open`. Nothing is removed.
- **Dependencies:** none. macOS tools (`sips`, `qlmanage`, `afconvert`) and `ffmpeg` are used when present.
- **Not in this change:** viewers for PDF, tables, fonts and 3D, and the new ways to capture. They follow in their own change.
