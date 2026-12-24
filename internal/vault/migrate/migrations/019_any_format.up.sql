-- Any-format library: what a file is, what it says about itself, and whether there is a picture of it.
-- blobs.media_kind keeps its five coarse values, so share pages, MCP and older clients see what they always saw.
CREATE TABLE IF NOT EXISTS blob_facts (
  blob_sha256 TEXT PRIMARY KEY REFERENCES blobs(sha256) ON DELETE CASCADE,
  format      TEXT NOT NULL,                  -- an ID from internal/vault/format
  family      TEXT NOT NULL,
  facts_json  TEXT NOT NULL DEFAULT '{}',     -- domain.BlobFacts
  preview     TEXT NOT NULL DEFAULT 'pending' CHECK(preview IN ('pending','ready','client','none')),
  preview_w   INTEGER NOT NULL DEFAULT 0,
  preview_h   INTEGER NOT NULL DEFAULT 0,
  preview_by  TEXT NOT NULL DEFAULT '',       -- which step drew it
  note        TEXT NOT NULL DEFAULT '',       -- why there is no picture
  text_rowid  INTEGER NOT NULL DEFAULT 0,     -- its row in blob_text, 0 when it has no text
  version     INTEGER NOT NULL DEFAULT 0,     -- raised when files should be looked at again
  updated_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS blob_facts_family ON blob_facts(family);
CREATE INDEX IF NOT EXISTS blob_facts_waiting ON blob_facts(preview) WHERE preview IN ('pending','client');

-- Text found inside files. The caller writes CJK runs as overlapping pairs, so a two-character word is found too.
CREATE VIRTUAL TABLE IF NOT EXISTS blob_text USING fts5(
  body,
  tokenize='unicode61 remove_diacritics 2'
);

-- The name a file arrived with. The title drops the extension, and a download or another app needs it back.
ALTER TABLE assets ADD COLUMN original_name TEXT NOT NULL DEFAULT '';
