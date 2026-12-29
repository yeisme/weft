# Weft share format v3

`weft.pack.v3` is a directory or a ZIP with identical relative paths. The
directory is directly publishable as a static site. The signed envelope lives
at `weft/site.json`, with its detached base64url Ed25519 signature at
`weft/site.json.sig`.

## Layout

```text
index.html  robots.txt  _headers  UPLOAD.md
weft/site.json  weft/site.json.sig  weft/content.json
weft/viewer/viewer-<hash>.js  weft/viewer/viewer-<hash>.css
weft/viewer/chunk-<hash>.js  weft/viewer/local.js
weft/preview/<id>.<ext>  weft/objects/<aa>/<sha256>.<ext>
weft/sealed/content.enc  weft/sealed/keys.json
weft/sealed/o/<object-id>/<chunk>.bin
```

`site.json` contains `schema`, `pack_id` (32 lowercase hex characters),
`version`, `exported_at`, `visibility` (`public`, `unlisted`, or `sealed`),
`locale`, a localized `teaser`, a content pointer with SHA-256 and byte count,
an optional sealed descriptor, the creator public key and fingerprint, and the
generator version. The inner manifest uses schema `weft.content.v3`, retains
the v2 `projects`, `collections`, `assets`, `translations`, and `blobs` shapes,
and adds `entry` and an `objects` array of `{id, sha256, bytes, mime}`.

## Sealed derivations

All integers are big-endian. `pack_id` is decoded as 16 raw bytes. Content uses
`CEK = random(32)` and `HKDF-SHA256(CEK, "", "weft.v3.content")`. Its nonce is
12 random bytes and its AAD is `"weft.v3.content" || pack_id || u32(version)`.
Each object has a random 32-byte key and 16-byte identifier. Four MiB chunks
use nonce `u64(chunk_index) || u32(0)` and AAD
`"weft.v3.chunk" || object_id || u64(index) || u64(chunk_count)`.

Codes are 16 random bytes encoded as Crockford base32, 26 characters grouped
by four. Parsing ignores case, spaces and hyphens and maps `I/L` to `1` and
`O` to `0`. `code_id` is the first eight bytes of
`SHA-256("weft.v3.code-id" || 0x00 || code)`, written as lowercase hex.
`KEK = HKDF-SHA256(code, pack_id, "weft.v3.kek")`. A key entry is
`nonce(12) || AES-256-GCM(KEK, CEK, AAD)` where the AAD is
`"weft.v3.wrap" || pack_id || u32(version)`. Decoy entries are random 60-byte
values and pad the table to a multiple of eight entries.

Import verifies the signature, envelope hash, manifest hashes, object hashes,
and GCM tags. Public and unlisted content is plaintext. Sealed exports expose
only the teaser until a valid access code unlocks the content key.
