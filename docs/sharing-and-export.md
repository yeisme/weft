# Sharing and export

Weft shares are portable archives. Extract an archive to a static host or send the `.weftpack` file directly.

## Visibility

- **Public** shares contain a readable project pack and a static viewer. Anyone with the URL can read or download it.
- **Unlisted** shares contain the same readable content, add `noindex` metadata, and publish a disallowing `robots.txt`. Unlisted is a discovery control, not encryption.
- **Sealed** shares keep the project pack encrypted with AES-256-GCM. The viewer unlocks locally with a random recipient code. The code is never sent to the host.

## Export

Open **Deliver** (`/share`) to manage portable archives and publishing. The side bar takes you to the corresponding tab. New works start at the `realized` stage. An empty work with no eligible assets, text, exports, sales or published address shows **Needs content** after the check. If the check fails, it shows **Not checked**. Select a missing item to open the document. This check leaves delivery records intact.

- **Works** lists what is ready, with what is still missing. **Export** asks who may see it, checks what goes along and writes the file. If an access code was made, it is shown then.
- **Sent** keeps every share: its versions and, for sealed ones, who has a code. Add somebody, copy their link or show it as a QR code, revoke a code, or save the list of names as CSV. A code can be read again until Weft is closed; the ledger never returns it.
- **Publish** puts works on a website. See [Vercel and Cloudflare](deploy-vercel-cloudflare.md).
- **Open a share** reads what somebody sent you, a file or a link. It asks for a code only if the share is locked, and shows what would be imported before anything is written.

On the command line:

```sh
weft share export --project PROJECT_ID --visibility public --out project.weftpack
weft share export --project PROJECT_ID --visibility unlisted --out project-unlisted.weftpack
weft share export --project PROJECT_ID --visibility sealed --series SERIES_ID --out project-sealed.weftpack
```

Sealed exports require at least one active code. Create and manage codes with `weft share codes SERIES_ID`. Plaintext is returned only when a code is created. Use `weft share link --site-url URL --code CODE` to format a recipient fragment link, `--site-url URL` when creating a code to print one immediately, or `--csv` to export non-secret recipient metadata.

## Export a single document

In Build, open **More → Export or print**. A web page is a single HTML file with its own pictures and print styles. It opens directly from disk. **Copy the text** uses the same filtered document for rich text and plain text, without pictures. Both actions wait for pending edits to be saved. If saving fails, the draft stays in the editor. The outline includes headings, word count, reading time and task progress.

For a saved draft, Weft checks how many private assets will be left out. The finished export replaces this estimate. A confirmed zero needs no notice. If the count is missing or invalid, Weft says it is unavailable. The same privacy filter applies in all three cases.

Choose **Print / Save as PDF** to open the print dialog. Weft waits for the draft to save, then uses the same filtered offline page and its 18 mm print margins. Choose a printer or, if available, a PDF destination. **Print requested** means the browser started printing. Only the system dialog knows whether you confirmed or cancelled. If the dialog cannot open, download the web page and print it in a browser.

Your own Markdown download keeps the original references and can include the document properties. Check it before sending. A live link and its Markdown download omit private assets, private properties and comments. An asset comparison shows only its saved pair when both assets can be shared.

## A link from the running Studio

While Weft runs, a document can also be opened by link: **Share** in a document makes one, with a passcode, an end date, the contents list and the download as you choose. The page is the document and nothing around it. Whoever opens it reads in the language of the share or of their browser, and in the dark if their computer is dark.

What such a page gives out is the text and the pictures that are attached to the document. It gives out no sounds, films or other files: they stand in the text as a line with their name, and a sound or a film says that it cannot be played there. Tasks, topics, tags and links to other documents are plain words that lead nowhere, and the page asks the vault for nothing. A cover can appear without a separate attachment. In that case only the picture is included, and the library title and notes stay private.

When a passcode is required, the reader sends it in a request header for the document, its pictures and the Markdown download. It stays out of the URLs and is remembered in that tab only after a successful unlock. The server asks browsers not to cache these share responses. Revoking a link stops new requests. It cannot remove a copy someone already downloaded.

A link that was taken back or has run out says so. Weft has to be reachable for the reader; to hand something out without that, export it.

## Read-only results

Insert the current Agent result into a project before exporting. Both the in-app reader and the standalone viewer render metrics, bar charts, comparisons, timelines, card lists, callouts, checklists, the selected option and the saved A/B pair. Shared results have no edit, model, source or callback controls. Unfinished or unsupported result blocks show a short notice. Ordinary fenced code remains literal.

The file still contains the project document. A choice of display values or a differences-only filter does not remove alternative values from that file. Remove sensitive content from the document before export.

## What a recipient sees

The page in an export reads like a document shared from a running Weft: the title, one line with the date and the reading time, the contents at the left where the window is wide enough, and the text set as it is in Studio, with its tables, remarks, checklists, code, formulas, drawings and read-only results. Files that came along stand where the text puts them; the others follow under **Files that came with it**. Pictures, sounds and films open in the page, other files are downloaded one by one. Links between notes, tasks, topics and tags are plain words; only web and mail addresses lead anywhere. Nothing is asked of a Weft daemon.

It speaks the language of the browser and is dark if the computer is dark. Language and look can be changed in the bar and are remembered in that browser. **Download** saves the text as Markdown, or everything as a Weft pack to import. A sealed share asks for the access code first; when it opens, the unlocked pack is also saved to the recipient's device.

## Hosting

1. Extract the archive into a new directory.
2. Upload the directory without renaming files under `weft/`.
3. Publish the directory over HTTPS. Sealed viewers need a secure browser context.
4. Share the folder URL. A sealed recipient link may include `#c=CODE`.

The page has to come from a web server, also one on your own computer: `python3 -m http.server 8000` in the folder, then `http://localhost:8000`. Opened straight from the folder, a browser reads none of the files beside `index.html`; the page then says so and names the ways to read it.

The fragment is removed from browser history after loading and is never sent in an HTTP request. A recipient can also enter the code in the viewer.

## Revocation and import

Revoking a code prevents it from unlocking future sealed exports. It cannot retract a pack that was already downloaded. Export a new version after revocation so the new key table excludes the revoked recipient.

```sh
weft share open project-sealed.weftpack --code RECIPIENT_CODE --dry-run
weft share open project-sealed.weftpack --code RECIPIENT_CODE
```

`--dry-run` validates the archive, decrypts it and reports the import without writing project data.

## Runtime smoke test

`scripts/share-e2e.sh` runs a temporary daemon, creates two recipient codes, exports and revokes a sealed share, checks both CLI and Chromium behavior, and removes its temporary vault on exit.
