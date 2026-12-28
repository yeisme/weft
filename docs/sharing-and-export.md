# Sharing and export

Weft shares are portable archives. Extract an archive to a static host or send the `.weftpack` file directly.

## Visibility

- **Public** shares contain a readable project pack and a static viewer. Anyone with the URL can read or download it.
- **Unlisted** shares contain the same readable content, add `noindex` metadata, and publish a disallowing `robots.txt`. Unlisted is a discovery control, not encryption.
- **Sealed** shares keep the project pack encrypted with AES-256-GCM. The viewer unlocks locally with a random recipient code. The code is never sent to the host.

## Export

Everything that goes out of Weft is on one page, **Deliver** (`/share`):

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

## Read-only results

Insert the current Agent result into a project before exporting. Both the in-app reader and the standalone viewer render metrics, bar charts, comparisons, timelines, card lists, callouts, checklists, the selected option and the saved A/B pair. Shared results have no edit, model, source or callback controls. Unfinished or unsupported result blocks show a short notice. Ordinary fenced code remains literal.

A viewer can read the results from the archive on a local static server without contacting a Weft daemon. Language switching also works once loaded. A local theme preference takes precedence over the operating system’s light or dark setting.

The file still contains the project document. A choice of display values or a differences-only filter does not remove alternative values from that file. Remove sensitive content from the document before export.

## Hosting

1. Extract the archive into a new directory.
2. Upload the directory without renaming files under `weft/`.
3. Publish the directory over HTTPS. Sealed viewers need a secure browser context.
4. Share the folder URL. A sealed recipient link may include `#c=CODE`.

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
