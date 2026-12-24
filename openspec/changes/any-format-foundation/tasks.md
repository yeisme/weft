# Tasks

## 1. Contract

- [x] 1.1 Reproduce with 72 real samples: 40 refused, two pictures stored as films, originals returned as thumbnails
- [x] 1.2 Format list, facts, preview interface, bounded unpacking, tool runner, migration 019, DTOs

## 2. Lane `preview-media`

- [x] 2.1 Pictures: TIFF, BMP, ICO, ICNS, and orientation and exposure from EXIF
- [x] 2.2 PSD: the merged picture and the layer names
- [x] 2.3 Camera negatives: the largest embedded JPEG and the exposure
- [x] 2.4 Artwork with a picture inside: Sketch, Figma, Procreate, Krita, XD, Affinity, AI
- [x] 2.5 Film: size, duration, codecs, one frame
- [x] 2.6 Sound a browser cannot play: a copy it can
- [x] 2.7 System tools: `sips`, `qlmanage`, `ffmpeg`, `afconvert`

## 3. Lane `preview-documents`

- [x] 3.1 Word processing: text and title of DOCX, ODT, RTF, DOC, plain text and Markdown
- [x] 3.2 Tables: XLSX, ODS, CSV, TSV, their first cells and sizes
- [x] 3.3 Slides: text per slide, the picture inside, Keynote and PowerPoint
- [x] 3.4 Books: page count and first page of a PDF, cover and text of an EPUB
- [x] 3.5 Fonts: names, axes, glyphs and a specimen
- [x] 3.6 3D: GLB, glTF, OBJ, STL, PLY as a shaded picture and a turntable; facts of the rest
- [x] 3.7 Saved pages and archives

## 4. Lane `formats`

- [x] 4.1 Detection, with a test for every rule of section 2
- [x] 4.2 Storing, serving, variants and `display_url`
- [x] 4.3 The background pass, its states, the catch-up after an upgrade
- [x] 4.4 Text index, `type:`, `text:`, `has:`
- [x] 4.5 Import, watched folders, packs, share pages, showcase
- [x] 4.6 Pending previews, drawn previews, opening in the default app
- [x] 4.7 Agents see any attached file
- [x] 4.8 Studio: entrances, cards, Quick Look, inspector, painter, the mirrored list

- [x] 4.9 Preserve specialized cards, hover previews and readers. Switch between extracted text and the cover where both exist.
- [x] 4.10 Share picture selection, store cover dimensions, orient phone photos and match the font specimen layout.
- [x] 4.11 Bound variant waits, reuse analysis, filter painter work, remove obsolete variants and guard local opening.
- [x] 4.12 Test detection against text lookalikes and search file text by prefix.

## 5. Acceptance

- [x] 5.1 104 real files (77 general, 12 odd, 5 encodings, 10 camera negatives) sent to a running daemon, with and without system tools: all kept, 60 and 40 of them with a cover, nothing left in `tmp`
- [x] 5.2 64 harmful files sent to a running daemon: archives that unpack to 700 MB, nested archives, cut-off and randomly damaged files, headers that lie about sizes, wrong names. It keeps running, stays below 350 MB and is done after 22 s. Quick Look used to hold up the queue for 25 s per damaged file; it now runs alone, for 10 s at most, and never sees a file our own reader found too large or broken
- [x] 5.3 An older library is caught up; pictures stored as films are corrected
- [x] 5.4 Docs and changelog
- [x] 5.5 In-process HTTP upload and picture checks with tools enabled and disabled for 77 general, 12 odd and 5 encoding samples. The live daemon probe remains separate.
