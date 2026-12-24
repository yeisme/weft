# Design

The Go types in `internal/vault/format/format.go`, `internal/domain/blob_facts.go`, `internal/vault/preview/{preview,bag,tool}.go`, the DTOs and migration 019 are frozen. A lane that needs one of them changed says so instead of changing it.

## 1. Storing

- `cas.PutMedia` never refuses a file for what it is. Empty files and files above the size limit are still refused. `cas.Put` keeps its strict rules: it is used where a picture is required.
- A picture with more pixels than the limit is stored. It is left to the system tools, or has no picture.
- `blobs.mime` and `blobs.media_kind` come from the format list. `store.CreateAsset` takes `media_kind` from the blob, not from the MIME prefix.
- `assets.original_name` is the last path element of the name the file arrived with, without control characters, at most 255 bytes.
- When the same content arrives again under a name that places it better (it was `other`, or only its name can tell), its facts are refreshed.

## 2. Detection

`format.Detect(r, size, name)` decides in this order:

1. A UTF-16 BOM selects text. Printable binary signatures require a control byte in the first 64 KiB, apart from text-capable headers such as PDF, PostScript, RTF, PLY and Radiance. Transport streams require binary data and a third sync byte when present. Magic numbers. They win over the name: a PNG called `a.jpg` is a PNG.
2. What a container holds. Zip: `[Content_Types].xml` with `word/`, `xl/` or `ppt/`; a `mimetype` entry; `Index/Document.iwa` (then the name chooses between Keynote, Pages and Numbers); `document.json` with `pages/`; `canvas.fig`; `Document.archive` with `QuickLook/`; a first entry ending in `.usdc`, `.usda` or `.usd`; `mimetype` `application/x-krita`. ISO media: the major and compatible brands (`heic heix hevc mif1 msf1`, `avif avis`, `crx `, `qt  `, `M4A M4B`, `3gp*`), and for `M4A` whether the track is `alac`. EBML: DocType. RIFF: form type. TIFF: `DNGVersion`, then the make with the name, then the name.
3. Text: no NUL byte and few control characters in the first 64 KiB. The name then chooses between text formats; without a telling name, `<svg`, `<!doctype html`, `<html`, a JSON value or plain text.
4. Otherwise `Unknown`. A binary format named only by its extension is not believed, apart from formats with no magic number of their own: TGA, binary STL whose size is `84 + 50 n`, MP3 without a tag, MPEG-TS with its sync bytes.

Programs (`MZ`, ELF, Mach-O) are `Unknown` whatever their name says. A script is `code`.

## 3. Looking at a file

`ingest.Service` runs one background pass per blob, built on `preview.Maker`:

- Formats the existing analysers handle (PNG, JPEG, GIF, WebP and sound) keep going through them for palette, alpha, waveform and tags. The pass adds facts, and for sound a cover or nothing.
- For everything else `Maker.Make` returns a picture. It is stored as `thumb256`, `preview1024` and, when a browser cannot show the original, `display` (PNG with alpha, otherwise JPEG at quality 88). Palette and perceptual hash are computed from that picture.
- `Result.Files` are stored under their own names. Text is stored as `text.txt`; its index row holds the same text with every run of CJK characters written as overlapping pairs.
- `width`, `height` and `duration_ms` of the blob are filled in when they were empty. EXIF orientations 2–8 also correct existing photo dimensions and variants. Current raster and sound analysis with complete variants is reused during catch-up. Only a change of MIME, kind or picture triggers an event on this path.
- When an asset has no excerpt and the file has text, the first 320 characters become the excerpt.
- The state goes from `pending` to `ready`, `client` or `none`, and an `analyzed` event tells open windows.
- Known limits: one worker for new files beside the existing ones, at most two tools at a time, and the queue does not block an upload.
- Files without a facts row, or with an older `version`, are queued after start, newest first, one at a time. This also corrects a wrong MIME: pictures stored as `video/mp4` become pictures.

A position on the map is never read, stored or shown. `BlobFacts` has no field for it on purpose.

## 4. Variants and serving

| Variant | What it is |
|---|---|
| `original` | The file, unchanged |
| `thumb256`, `preview1024` | A picture or `404`. Never the original of something that is not a picture. SVG answers with itself |
| `display` | The largest version a browser shows or plays: `display.png`, `display.jpg` or `play.m4a` |
| `strip` | `strip.jpg`: ten moments of a film in one row, 240 px high, each from the middle of its tenth. Needs ffmpeg |
| `turntable` | `turntable.png`: 24 views of a 3D model, transparent, 400 by 300 px, in rows of six. View 0 stands as on the cover: on its axis, at half the width and four fifths of the height |
| `sheet`, `text` | `sheet.json`, `text.txt` when they exist |

`facts.views` names which of `strip`, `turntable` and `sheet` a file has, so a window never has to ask and fail.

`display_url` on an asset: the original for a format with `Browser: Yes`; the derived copy for `Some` and `No` when there is one; the original for `Some` when there is not; otherwise empty. A picture above 50 million pixels counts as `No`.

Originals are sent inline for pictures a browser draws, film, sound, PDF, fonts and plain text formats. Everything else, and anything asked for with `?download=1`, is sent as an attachment under its original name. `other` is always `application/octet-stream`. Attachments carry `Content-Security-Policy: sandbox; default-src 'none'`. HTML and SVG keep their sandbox. MOV is sent as `video/mp4`, as before.

For video, `display_url` points to the original for Yes and Some and is absent for No. Use `preview_url` for the still. Only PNG, JPEG, GIF, WebP and audio requests may wait for analysis, for at most three seconds. Errors carry `Cache-Control: no-store`. The address of a derived picture names the edition it was drawn by (`&v=5`, `format.PreviewVersion`). Only such an address may be kept for good; any other gets 60 seconds. Raising the edition therefore draws every cover again and gives it a new address, so no browser goes on showing the old one. Replacing a picture removes the older extension of the same variant.

## 5. API

- `AssetDTO`: `original_name`, `display_url`; `blob`: `format`, `family`, `preview`, `preview_note`, `preview_width`, `preview_height`, `has_text`, `facts`.
- `GET /api/v1/vault/previews:pending?limit=8`: assets in state `client`, newest first, at most 20. Optional `for=video,woff2` matches families or format IDs before the limit.
- `PUT /api/v1/vault/assets/{id}/preview`, multipart: `image` (PNG, JPEG or WebP, at most 8 MiB and 40 million pixels) and optional `facts`. Only from state `client` or `none`, otherwise `409`. The server decodes the picture again and makes the variants itself. From `facts` it takes `duration_ms`, `width`, `height`, `pages`, `glyphs` and `triangles`, each only when it had none.
- `POST /api/v1/vault/assets/{id}:open`: opens a read-only copy under its original name in the default app. Only for a request from this computer to a daemon with a desktop (`darwin`, or a display on Linux, or Windows), only when the format has `Open`, and never for a name ending in `.xlsm`, `.docm` or `.pptm`. Otherwise `403`. Forwarded requests are refused. Startup removes `tmp/open-*` directories older than one day.
- `GET /api/v1/vault/facets` adds `by_family`.

## 6. Search

- `type:` takes a family as well as the five kinds. `format:` takes the ID or any extension of a format.
- `text:"…"` looks inside files. A plain word looks at the metadata and inside files. The final token matches by prefix, including a single CJK character at the beginning of a pair. A single Latin letter matches only itself.
- `has:text`, `has:preview`.
- The in-memory index asks `blob_text` through a function it is given. It holds no file text itself.

## 7. Import and watched folders

Both use `format.Known`: they skip hidden files, lock files and formats that are not on the list, and report how many of which extension they skipped (`skipped_types`, at most 10).

## 8. Agents

`loadVisionImages` takes `preview1024` of any attached asset that has a picture. The context block of an attached file gains one line of facts and the first 4000 characters of its text. The size limits stay.

## 9. Studio in this change

- Every entrance takes any file: drop, paste, picker.
- Specialized cards and hover previews take precedence. Lists and pickers use any available picture. A document tile uses the cover proportions. Plain text and audio have an empty preview note. A file with no reader, text or picture shows its format, size and reason. `pending` says that the preview is being made.
- Quick Look: pictures and sound use `display_url`; a film the browser cannot play falls back to its picture and says so; PDF and text formats use the document reader. Small text files below 2 MiB use the extracted UTF-8 variant when present. Other files show their picture, facts and actions to download or open in the default app. Extracted text can be read and copied, with a switch when a cover also exists.
- The inspector lists the facts under plain names.
- A small painter draws `client` files while a window is visible: a frame of a film, a specimen of a WOFF2 font.
- `src/formats/registry.ts` mirrors the Go list. A Go test compares them and can rewrite the file.

## Lanes

| Lane | Owns |
|---|---|
| `formats` | `internal/vault/{format,cas,ingest,store,index,pack,phash}`, `internal/{importer,watch,httpapi,deploy,share,client,kernel,app}`, `internal/acp/vision.go`, and the Studio files of section 9 |
| `preview-media` | in `internal/vault/preview`: `plans_media.go` and new files for pictures, RAW, PSD, artwork, film and sound |
| `preview-documents` | in `internal/vault/preview`: `plans_documents.go` and new files for books, tables, slides, word processing, fonts, 3D and archives |

## Acceptance

`probe.sh` uploads the same 72 samples. Before: 40 refused. After: none refused, and for each the expected format, a picture or a stated reason, no original sent as a thumbnail. Then again with the system tools off, and with truncated files, a zip bomb, a PNG named `.jpg` and a program named `.png`.
