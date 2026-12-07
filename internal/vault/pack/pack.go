// Package pack implements Weft's portable .weftpack store-mode ZIP archive
// export/import (schema "weft.pack.v1") and differential SSH vault push to
// remote hosts (such as s101) without ever copying live SQLite WAL files.
package pack

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/evidence"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/store"
)

const (
	// SchemaVersion identifies the .weftpack manifest schema.
	SchemaVersion   = "weft.pack.v1"
	SchemaVersionV2 = "weft.pack.v2"

	manifestFileName = "manifest.json"
	objectDirPrefix  = "objects/sha256/"
	maxManifestBytes = 32 << 20 // 32 MiB cap for manifest.json
)

// Manifest is the path-free JSON index written to manifest.json inside a
// store-mode .weftpack archive.
type Manifest struct {
	TemplateDemos   []domain.TemplateDemo      `json:"template_demos,omitempty"`
	PackMeta        *PackMeta                  `json:"pack_meta,omitempty"`
	DramaProjects   []domain.DramaProject      `json:"drama_projects,omitempty"`
	DramaStageItems []domain.DramaStageItem    `json:"drama_stage_items,omitempty"`
	Schema          string                     `json:"schema"`
	ExportedAt      time.Time                  `json:"exported_at"`
	Kit             string                     `json:"kit,omitempty"`
	Blobs           []domain.BlobMeta          `json:"blobs,omitempty"`
	Assets          []domain.Asset             `json:"assets"`
	Links           []domain.TemplateAssetLink `json:"links"`
	Collections     []domain.Collection        `json:"collections"`
	Evidence        []domain.RenderEvidence    `json:"evidence"`
}

// ExportOptions configures .weftpack export.
type ExportOptions struct {
	Project  *domain.DramaProject
	PackMeta *PackMeta
	// Kit optionally selects a single collection/subject_kit by ID or name.
	// When empty, all eligible Vault assets, collections, links, and evidence are exported.
	Kit string
	// OutputPath is the target .weftpack path (written atomically via temp+rename).
	OutputPath string
	// IncludePrivate opts into exporting rights=="user-private" and
	// sensitivity!="normal" assets. False by default.
	IncludePrivate bool
	// ExcludeBlobs optionally lists SHA-256 digests already present on a remote
	// target so their blob bytes are omitted (used by PushS101 differential packs).
	ExcludeBlobs map[string]struct{}
}

// ExportResult summarizes a completed .weftpack export (strictly path-free).
type ExportResult struct {
	Schema          string `json:"schema"`
	Kit             string `json:"kit,omitempty"`
	AssetCount      int    `json:"asset_count"`
	BlobCount       int    `json:"blob_count"`
	LinkCount       int    `json:"link_count"`
	CollectionCount int    `json:"collection_count"`
	EvidenceCount   int    `json:"evidence_count"`
	SkippedPrivate  int    `json:"skipped_private"`
	SkippedBlobs    int    `json:"skipped_blobs,omitempty"`
	BytesWritten    int64  `json:"bytes_written"`
}

// ImportOptions configures .weftpack import.
type ImportOptions struct {
	InputPath string
	DryRun    bool
}

// ImportResult reports validation, deduplication, remapping, and conflicts
// during .weftpack import (strictly path-free).
type ImportResult struct {
	ProjectsImported    int               `json:"imported_projects,omitempty"`
	ItemsImported       int               `json:"imported_items,omitempty"`
	AssetsDeduplicated  int               `json:"deduplicated_assets,omitempty"`
	Schema              string            `json:"schema"`
	DryRun              bool              `json:"dry_run"`
	Imported            int               `json:"imported"`
	Deduplicated        int               `json:"deduplicated"`
	Remapped            int               `json:"remapped"`
	Conflicts           int               `json:"conflicts"`
	BlobsVerified       int               `json:"blobs_verified"`
	BlobsImported       int               `json:"blobs_imported"`
	BlobsDeduplicated   int               `json:"blobs_deduplicated"`
	LinksImported       int               `json:"links_imported"`
	CollectionsImported int               `json:"collections_imported"`
	EvidenceImported    int               `json:"evidence_imported"`
	AssetIDMap          map[string]string `json:"asset_id_map,omitempty"`
	CollectionIDMap     map[string]string `json:"collection_id_map,omitempty"`
	Issues              []string          `json:"issues,omitempty"`
}

// Packer handles .weftpack archive export, import, and SSH diff pushes against
// a local Asset Vault (CAS + SQLite).
type Packer struct {
	cas   *cas.Store
	store *store.Store
	ev    *evidence.Store
}

// NewPacker creates a Packer over a CAS store and Vault SQLite store.
func NewPacker(casStore *cas.Store, sqlStore *store.Store) (*Packer, error) {
	if casStore == nil || sqlStore == nil {
		return nil, domain.NewError(domain.ErrInvalidArgument, "cas store and vault metadata store are required")
	}
	evStore, err := evidence.NewStore(sqlStore)
	if err != nil {
		return nil, err
	}
	return &Packer{
		cas:   casStore,
		store: sqlStore,
		ev:    evStore,
	}, nil
}

// NewPackerFromService creates a Packer from an initialized Vault *ingest.Service.
func NewPackerFromService(svc *ingest.Service) (*Packer, error) {
	if svc == nil {
		return nil, domain.NewError(domain.ErrInvalidArgument, "vault service is required")
	}
	return NewPacker(svc.CAS(), svc.Store())
}

// ListLocalBlobSHA256s returns all sorted SHA-256 digests stored in the local Vault.
func (p *Packer) ListLocalBlobSHA256s(ctx context.Context) ([]string, error) {
	if p == nil || p.store == nil || p.store.DB() == nil {
		return nil, domain.NewError(domain.ErrDaemonRequired, "vault store is not initialized")
	}
	rows, err := p.store.DB().QueryContext(ctx, `SELECT sha256 FROM blobs ORDER BY sha256 ASC`)
	if err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed to list vault blobs", err)
	}
	defer rows.Close()

	out := make([]string, 0)
	for rows.Next() {
		var sha string
		if scanErr := rows.Scan(&sha); scanErr != nil {
			return nil, domain.WrapError(domain.ErrInternal, "failed to scan blob sha256", scanErr)
		}
		if cas.IsValidSHA256(sha) && p.cas.Exists(sha) {
			out = append(out, sha)
		}
	}
	if err := rows.Err(); err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed iterating vault blobs", err)
	}
	return out, nil
}

// Export writes a store-mode .weftpack archive atomically to opts.OutputPath.
func (p *Packer) Export(ctx context.Context, opts ExportOptions) (ExportResult, error) {
	outPath := strings.TrimSpace(opts.OutputPath)
	if outPath == "" {
		return ExportResult{}, domain.NewError(domain.ErrInvalidArgument, "output path is required")
	}
	absOut, err := filepath.Abs(outPath)
	if err != nil {
		return ExportResult{}, domain.WrapError(domain.ErrInvalidArgument, "failed to resolve output path", err)
	}
	outDir := filepath.Dir(absOut)
	if err := os.MkdirAll(outDir, 0o755); err != nil {
		return ExportResult{}, domain.WrapError(domain.ErrInternal, "failed to prepare output directory", err)
	}

	tmpFile, err := os.CreateTemp(outDir, ".weftpack-export-*.tmp")
	if err != nil {
		return ExportResult{}, domain.WrapError(domain.ErrInternal, "failed to create staging pack file", err)
	}
	tmpPath := tmpFile.Name()
	closed := false
	cleanup := true
	defer func() {
		if !closed {
			_ = tmpFile.Close()
		}
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()

	res, err := p.ExportToWriter(ctx, tmpFile, opts)
	if err != nil {
		return ExportResult{}, err
	}
	if err := tmpFile.Sync(); err != nil {
		return ExportResult{}, domain.WrapError(domain.ErrInternal, "failed to sync weftpack file", err)
	}
	if err := tmpFile.Close(); err != nil {
		return ExportResult{}, domain.WrapError(domain.ErrInternal, "failed to close weftpack file", err)
	}
	closed = true

	if err := os.Rename(tmpPath, absOut); err != nil {
		return ExportResult{}, domain.WrapError(domain.ErrInternal, "failed to commit weftpack file", err)
	}
	cleanup = false
	return res, nil
}

// ExportToWriter streams a deterministic store-mode .weftpack ZIP archive to w.
func (p *Packer) ExportToWriter(ctx context.Context, w io.Writer, opts ExportOptions) (ExportResult, error) {
	if p == nil || p.cas == nil || p.store == nil {
		return ExportResult{}, domain.NewError(domain.ErrDaemonRequired, "vault packer is not initialized")
	}
	if w == nil {
		return ExportResult{}, domain.NewError(domain.ErrInvalidArgument, "export writer is required")
	}

	assets, collections, skippedPrivate, resolvedKit, err := p.collectExportEntities(ctx, opts)
	if err != nil {
		return ExportResult{}, err
	}

	demos, assets, err := p.exportDemos(ctx, opts, assets)
	if err != nil {
		return ExportResult{}, err
	}
	sort.Slice(assets, func(i, j int) bool { return assets[i].ID < assets[j].ID })
	exportedAssetIDs := make(map[string]struct{}, len(assets))
	blobMap := make(map[string]domain.BlobMeta, len(assets))
	for i := range assets {
		assets[i] = sanitizeAssetForManifest(assets[i])
		exportedAssetIDs[assets[i].ID] = struct{}{}
		if assets[i].Blob != nil {
			blobMap[assets[i].BlobSHA256] = *assets[i].Blob
		} else if bm, bErr := p.store.GetBlob(ctx, assets[i].BlobSHA256); bErr == nil {
			blobMap[assets[i].BlobSHA256] = bm
		}
	}
	sort.Slice(assets, func(i, j int) bool { return assets[i].ID < assets[j].ID })

	// Filter collection items to exported assets only so the pack is self-contained.
	cleanCollections := make([]domain.Collection, 0, len(collections))
	for _, col := range collections {
		col = sanitizeCollectionForManifest(col, exportedAssetIDs)
		cleanCollections = append(cleanCollections, col)
	}
	sort.Slice(cleanCollections, func(i, j int) bool { return cleanCollections[i].ID < cleanCollections[j].ID })

	// Collect template_asset_links referencing exported assets.
	allLinks, err := p.store.ListLinks(ctx, "", "", "")
	if err != nil {
		return ExportResult{}, err
	}
	links := make([]domain.TemplateAssetLink, 0)
	for _, lnk := range allLinks {
		if _, ok := exportedAssetIDs[lnk.AssetID]; ok {
			links = append(links, sanitizeLinkForManifest(lnk))
		}
	}
	sort.Slice(links, func(i, j int) bool { return links[i].ID < links[j].ID })

	// Collect render_evidence referencing exported output assets.
	allEv, err := p.loadAllEvidenceForExport(ctx)
	if err != nil {
		return ExportResult{}, err
	}
	exportedEvIDs := make(map[string]struct{})
	rawEv := make([]domain.RenderEvidence, 0)
	for _, ev := range allEv {
		if _, ok := exportedAssetIDs[ev.OutputAssetID]; ok {
			exportedEvIDs[ev.ID] = struct{}{}
			rawEv = append(rawEv, sanitizeEvidenceForManifest(ev))
		}
	}
	// Clear parent_evidence_id if parent is outside the exported slice, and
	// order chronologically so parents precede children on import.
	for i := range rawEv {
		if rawEv[i].ParentEvidenceID != "" {
			if _, ok := exportedEvIDs[rawEv[i].ParentEvidenceID]; !ok {
				rawEv[i].ParentEvidenceID = ""
			}
		}
	}
	sort.Slice(rawEv, func(i, j int) bool {
		if !rawEv[i].CreatedAt.Equal(rawEv[j].CreatedAt) {
			return rawEv[i].CreatedAt.Before(rawEv[j].CreatedAt)
		}
		return rawEv[i].ID < rawEv[j].ID
	})

	// Sort unique blob digests.
	blobSHAs := make([]string, 0, len(blobMap))
	for sha := range blobMap {
		blobSHAs = append(blobSHAs, sha)
	}
	sort.Strings(blobSHAs)

	blobsList := make([]domain.BlobMeta, 0, len(blobSHAs))
	for _, sha := range blobSHAs {
		blobsList = append(blobsList, blobMap[sha])
	}

	now := time.Now().UTC()
	manifest := Manifest{TemplateDemos: demos,
		Schema:      SchemaVersion,
		ExportedAt:  now,
		Kit:         resolvedKit,
		Blobs:       blobsList,
		Assets:      assets,
		Links:       links,
		Collections: cleanCollections,
		Evidence:    rawEv,
	}

	if len(demos) > 0 {
		manifest.Schema = SchemaVersionV2
	}
	if opts.Project != nil {
		project := *opts.Project
		manifest.Schema = SchemaVersionV2
		manifest.PackMeta = opts.PackMeta
		exportedColIDs := make(map[string]struct{}, len(cleanCollections))
		for _, col := range cleanCollections {
			exportedColIDs[col.ID] = struct{}{}
		}
		for _, it := range project.Items {
			if it.KitCollectionID != "" {
				if _, ok := exportedColIDs[it.KitCollectionID]; !ok {
					it.KitCollectionID = ""
				}
			}
			ids := []string{}
			for _, id := range it.LinkedAssetIDs {
				if _, ok := exportedAssetIDs[id]; ok {
					ids = append(ids, id)
				}
			}
			it.LinkedAssetIDs = ids
			manifest.DramaStageItems = append(manifest.DramaStageItems, it)
		}
		project.Items = nil
		manifest.DramaProjects = []domain.DramaProject{project}
	}
	if err := domain.ValidatePublicData(manifest); err != nil {
		return ExportResult{}, err
	}
	manifestBytes, err := marshalNoEscapeIndent(manifest)
	if err != nil {
		return ExportResult{}, domain.WrapError(domain.ErrInternal, "failed to encode weftpack manifest", err)
	}

	cw := &countingWriter{w: w}
	zw := zip.NewWriter(cw)

	// Write manifest.json in store mode.
	mh := &zip.FileHeader{
		Name:     manifestFileName,
		Method:   zip.Store,
		Modified: now,
	}
	mw, err := zw.CreateHeader(mh)
	if err != nil {
		_ = zw.Close()
		return ExportResult{}, domain.WrapError(domain.ErrInternal, "failed to write manifest header", err)
	}
	if _, err := mw.Write(manifestBytes); err != nil {
		_ = zw.Close()
		return ExportResult{}, domain.WrapError(domain.ErrInternal, "failed to write manifest payload", err)
	}

	// Write each blob in store mode (zero wasted re-compression on media).
	blobsWritten := 0
	blobsSkipped := 0
	for _, sha := range blobSHAs {
		if opts.ExcludeBlobs != nil {
			if _, existsRemote := opts.ExcludeBlobs[sha]; existsRemote {
				blobsSkipped++
				continue
			}
		}
		if err := p.writeBlobEntry(zw, sha, now); err != nil {
			_ = zw.Close()
			return ExportResult{}, err
		}
		blobsWritten++
	}

	if err := zw.Close(); err != nil {
		return ExportResult{}, domain.WrapError(domain.ErrInternal, "failed to finalize weftpack archive", err)
	}

	return ExportResult{
		Schema:          manifest.Schema,
		Kit:             resolvedKit,
		AssetCount:      len(assets),
		BlobCount:       blobsWritten,
		LinkCount:       len(links),
		CollectionCount: len(cleanCollections),
		EvidenceCount:   len(rawEv),
		SkippedPrivate:  skippedPrivate,
		SkippedBlobs:    blobsSkipped,
		BytesWritten:    cw.n,
	}, nil
}

func (p *Packer) writeBlobEntry(zw *zip.Writer, sha string, modTime time.Time) error {
	f, err := p.cas.OpenObject(sha)
	if err != nil {
		return err
	}
	defer f.Close()

	hdr := &zip.FileHeader{
		Name:     objectDirPrefix + sha,
		Method:   zip.Store,
		Modified: modTime,
	}
	ew, err := zw.CreateHeader(hdr)
	if err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to create blob entry in weftpack", err)
	}

	hasher := sha256.New()
	if _, err := io.Copy(io.MultiWriter(ew, hasher), f); err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to stream blob into weftpack", err)
	}
	actual := hex.EncodeToString(hasher.Sum(nil))
	if actual != sha {
		return domain.NewError(domain.ErrInternal, "local CAS blob checksum mismatch during export")
	}
	return nil
}

func (p *Packer) collectExportEntities(ctx context.Context, opts ExportOptions) ([]domain.Asset, []domain.Collection, int, string, error) {
	if opts.Project != nil {
		return p.collectDramaEntities(ctx, *opts.Project, opts.IncludePrivate)
	}
	kitQuery := strings.TrimSpace(opts.Kit)
	if kitQuery != "" {
		col, err := p.findCollectionByIDOrName(ctx, kitQuery)
		if err != nil {
			return nil, nil, 0, "", err
		}
		assets := make([]domain.Asset, 0, len(col.Items))
		seen := make(map[string]struct{}, len(col.Items))
		skippedPrivate := 0
		for _, item := range col.Items {
			if _, dup := seen[item.AssetID]; dup {
				continue
			}
			seen[item.AssetID] = struct{}{}
			asset, aErr := p.store.GetAsset(ctx, item.AssetID)
			if aErr != nil {
				if apiErr, ok := domain.AsAPIError(aErr); ok && apiErr.Code == domain.ErrNotFound {
					continue
				}
				return nil, nil, 0, "", aErr
			}
			if !isExportEligible(asset, opts.IncludePrivate) {
				skippedPrivate++
				continue
			}
			assets = append(assets, asset)
		}
		return assets, []domain.Collection{col}, skippedPrivate, evidence.SanitizeHostPaths(col.Name), nil
	}

	// Export all active assets across pages (fetching private too so we can
	// accurately count skippedPrivate).
	allAssets := make([]domain.Asset, 0)
	cursor := ""
	for {
		page, err := p.store.ListAssets(ctx, kernel.ListAssetsQuery{
			IncludeRestricted:  true,
			IncludeUserPrivate: true,
			Cursor:             cursor,
			Limit:              200,
		})
		if err != nil {
			return nil, nil, 0, "", err
		}
		allAssets = append(allAssets, page.Items...)
		if page.NextCursor == "" || len(page.Items) == 0 {
			break
		}
		cursor = page.NextCursor
	}

	eligible := make([]domain.Asset, 0, len(allAssets))
	skippedPrivate := 0
	for _, a := range allAssets {
		if !isExportEligible(a, opts.IncludePrivate) {
			skippedPrivate++
			continue
		}
		eligible = append(eligible, a)
	}

	cols, err := p.store.ListCollections(ctx, "")
	if err != nil {
		return nil, nil, 0, "", err
	}
	return eligible, cols, skippedPrivate, "", nil
}

func (p *Packer) findCollectionByIDOrName(ctx context.Context, idOrName string) (domain.Collection, error) {
	if col, err := p.store.GetCollection(ctx, idOrName); err == nil {
		return col, nil
	}
	cols, err := p.store.ListCollections(ctx, "")
	if err != nil {
		return domain.Collection{}, err
	}

	// Prefer exact subject_kit name match, then any exact name match, then case-insensitive match.
	var exactBoard *domain.Collection
	var ciKit *domain.Collection
	var ciBoard *domain.Collection
	for i := range cols {
		c := cols[i]
		if c.Name == idOrName {
			if c.Kind == domain.CollectionSubjectKit {
				return c, nil
			}
			if exactBoard == nil {
				cp := c
				exactBoard = &cp
			}
		} else if strings.EqualFold(c.Name, idOrName) {
			if c.Kind == domain.CollectionSubjectKit && ciKit == nil {
				cp := c
				ciKit = &cp
			} else if ciBoard == nil {
				cp := c
				ciBoard = &cp
			}
		}
	}
	if exactBoard != nil {
		return *exactBoard, nil
	}
	if ciKit != nil {
		return *ciKit, nil
	}
	if ciBoard != nil {
		return *ciBoard, nil
	}
	return domain.Collection{}, domain.NewError(domain.ErrNotFound, "collection or subject kit not found")
}

func (p *Packer) loadAllEvidenceForExport(ctx context.Context) ([]domain.RenderEvidence, error) {
	rows, err := p.store.DB().QueryContext(ctx, `
		SELECT id FROM render_evidence ORDER BY created_at ASC, id ASC`)
	if err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed to list render evidence for export", err)
	}
	defer rows.Close()

	var ids []string
	for rows.Next() {
		var id string
		if scanErr := rows.Scan(&id); scanErr != nil {
			return nil, domain.WrapError(domain.ErrInternal, "failed to scan evidence id", scanErr)
		}
		ids = append(ids, id)
	}
	if err := rows.Err(); err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed iterating evidence ids", err)
	}

	out := make([]domain.RenderEvidence, 0, len(ids))
	for _, id := range ids {
		ev, gErr := p.ev.GetEvidence(ctx, id)
		if gErr != nil {
			return nil, gErr
		}
		out = append(out, ev)
	}
	return out, nil
}

func isExportEligible(a domain.Asset, includePrivate bool) bool {
	if includePrivate {
		return true
	}
	if a.Rights == domain.RightsUserPrivate {
		return false
	}
	if a.Sensitivity != domain.SensitivityNormal {
		return false
	}
	return true
}

// Import validates and imports a .weftpack archive from opts.InputPath.
// When opts.DryRun is true, full ZIP structure, manifest, SHA-256 verification,
// deduplication, and ID remap analysis run with ZERO DB or CAS writes.
func (p *Packer) Import(ctx context.Context, opts ImportOptions) (ImportResult, error) {
	inPath := strings.TrimSpace(opts.InputPath)
	if inPath == "" {
		return ImportResult{}, domain.NewError(domain.ErrInvalidArgument, "input path is required")
	}
	f, err := os.Open(inPath)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return ImportResult{}, domain.NewError(domain.ErrNotFound, "weftpack file not found")
		}
		return ImportResult{}, domain.WrapError(domain.ErrInvalidArgument, "failed to open weftpack file", err)
	}
	defer f.Close()

	info, err := f.Stat()
	if err != nil {
		return ImportResult{}, domain.WrapError(domain.ErrInternal, "failed to stat weftpack file", err)
	}
	if info.IsDir() {
		return ImportResult{}, domain.NewError(domain.ErrInvalidArgument, "weftpack input must be a regular file")
	}
	return p.ImportFromReaderAt(ctx, f, info.Size(), opts)
}

// ImportFromReader buffers a streamed .weftpack archive into a temporary file
// and imports it (used for SSH stdin streaming).
func (p *Packer) ImportFromReader(ctx context.Context, r io.Reader, opts ImportOptions) (ImportResult, error) {
	if r == nil {
		return ImportResult{}, domain.NewError(domain.ErrInvalidArgument, "pack reader is required")
	}
	tmpDir := os.TempDir()
	if p != nil && p.cas != nil {
		candidate := filepath.Join(p.cas.Root(), "tmp")
		if info, err := os.Stat(candidate); err == nil && info.IsDir() {
			tmpDir = candidate
		}
	}
	tmpFile, err := os.CreateTemp(tmpDir, "weftpack-import-*.zip")
	if err != nil {
		return ImportResult{}, domain.WrapError(domain.ErrInternal, "failed to create staging import file", err)
	}
	tmpPath := tmpFile.Name()
	defer func() {
		_ = tmpFile.Close()
		_ = os.Remove(tmpPath)
	}()

	written, err := io.Copy(tmpFile, r)
	if err != nil {
		return ImportResult{}, domain.WrapError(domain.ErrInvalidArgument, "failed to read weftpack stream", err)
	}
	if written == 0 {
		return ImportResult{}, domain.NewError(domain.ErrInvalidArgument, "weftpack archive is empty")
	}
	return p.ImportFromReaderAt(ctx, tmpFile, written, opts)
}

// ImportFromReaderAt validates and imports a .weftpack ZIP archive directly
// from an io.ReaderAt.
func (p *Packer) ImportFromReaderAt(ctx context.Context, r io.ReaderAt, size int64, opts ImportOptions) (ImportResult, error) {
	if p == nil || p.cas == nil || p.store == nil {
		return ImportResult{}, domain.NewError(domain.ErrDaemonRequired, "vault packer is not initialized")
	}
	if !opts.DryRun && p.store.ReadOnly() {
		return ImportResult{}, domain.NewError(domain.ErrDaemonRequired, "vault is running in read-only mode; leader daemon required for import")
	}

	zr, err := zip.NewReader(r, size)
	if err != nil {
		return ImportResult{}, domain.WrapError(domain.ErrInvalidArgument, "invalid weftpack zip archive", err)
	}

	var manifestFile *zip.File
	blobFiles := make(map[string]*zip.File)
	seenNames := make(map[string]struct{}, len(zr.File))

	for _, zf := range zr.File {
		name := zf.Name
		if _, dup := seenNames[name]; dup {
			return ImportResult{}, domain.NewError(domain.ErrInvalidArgument, "duplicate entry in weftpack archive")
		}
		seenNames[name] = struct{}{}

		if err := validateZipEntryName(name); err != nil {
			return ImportResult{}, err
		}
		if name == manifestFileName {
			manifestFile = zf
			continue
		}
		shaHex := strings.TrimPrefix(name, objectDirPrefix)
		blobFiles[shaHex] = zf
	}

	if manifestFile == nil {
		return ImportResult{}, domain.NewError(domain.ErrInvalidArgument, "weftpack archive is missing manifest.json")
	}

	manifest, err := readManifestEntry(manifestFile)
	if err != nil {
		return ImportResult{}, err
	}

	// Verify SHA-256 of EVERY zip blob entry BEFORE touching CAS or SQLite.
	maxBlobBytes := p.cas.MaxBytes()
	if maxBlobBytes <= 0 {
		maxBlobBytes = cas.DefaultMaxBlobBytes
	}
	blobSHAs := make([]string, 0, len(blobFiles))
	for sha := range blobFiles {
		blobSHAs = append(blobSHAs, sha)
	}
	sort.Strings(blobSHAs)

	verifiedBlobs := make(map[string]int64, len(blobSHAs))
	for _, expectedSHA := range blobSHAs {
		zf := blobFiles[expectedSHA]
		n, vErr := verifyZipBlobChecksum(zf, expectedSHA, maxBlobBytes)
		if vErr != nil {
			return ImportResult{}, vErr
		}
		verifiedBlobs[expectedSHA] = n
	}

	res := ImportResult{
		Schema:          manifest.Schema,
		DryRun:          opts.DryRun,
		BlobsVerified:   len(verifiedBlobs),
		AssetIDMap:      make(map[string]string),
		CollectionIDMap: make(map[string]string),
	}

	blobMetaBySHA := make(map[string]domain.BlobMeta, len(manifest.Blobs))
	for _, bm := range manifest.Blobs {
		if cas.IsValidSHA256(bm.SHA256) {
			blobMetaBySHA[bm.SHA256] = bm
		}
	}

	// Track which blobs need CAS Put.
	blobsToImport := make([]string, 0)
	blobsPlanned := make(map[string]struct{})
	for _, sha := range blobSHAs {
		if p.cas.Exists(sha) {
			res.BlobsDeduplicated++
		} else {
			res.BlobsImported++
			blobsToImport = append(blobsToImport, sha)
		}
		blobsPlanned[sha] = struct{}{}
	}

	// Plan asset imports, dedupes, and ID remaps.
	type plannedAsset struct {
		asset domain.Asset
		blob  domain.BlobMeta
	}
	assetsToCreate := make([]plannedAsset, 0)
	availableAssets := make(map[string]struct{})

	for _, rawAsset := range manifest.Assets {
		a := sanitizeAssetForManifest(rawAsset)
		if a.ID == "" {
			a.ID = store.NewAssetID()
		}
		if _, dup := res.AssetIDMap[a.ID]; dup {
			res.Conflicts++
			res.Issues = append(res.Issues, fmt.Sprintf("duplicate asset id %s in manifest", a.ID))
			continue
		}
		if !cas.IsValidSHA256(a.BlobSHA256) {
			res.Conflicts++
			res.Issues = append(res.Issues, fmt.Sprintf("asset %s has invalid blob_sha256", a.ID))
			continue
		}
		if _, inZip := verifiedBlobs[a.BlobSHA256]; !inZip && !p.cas.Exists(a.BlobSHA256) {
			res.Conflicts++
			res.Issues = append(res.Issues, fmt.Sprintf("asset %s references missing blob %s", a.ID, a.BlobSHA256[:12]))
			continue
		}

		if a.Kind == "" {
			a.Kind = domain.AssetKindReference
		}
		if a.Rights == "" {
			a.Rights = domain.RightsUserPrivate
		}
		if a.Sensitivity == "" {
			a.Sensitivity = domain.SensitivityNormal
		}
		if a.QAStatus == "" {
			a.QAStatus = domain.QAPending
		}
		if !a.Kind.Valid() || !a.Slot.Valid() || !a.ViewID.Valid() || !a.Rights.Valid() || !a.Sensitivity.Valid() || !a.QAStatus.Valid() {
			res.Conflicts++
			res.Issues = append(res.Issues, fmt.Sprintf("asset %s has invalid enum metadata", a.ID))
			continue
		}

		// Inspect existing asset by ID (including soft-deleted rows since id is PK).
		existingSHA, existingDeleted, exists, qErr := p.lookupAssetRow(ctx, a.ID)
		if qErr != nil {
			return ImportResult{}, qErr
		}
		if exists {
			if existingSHA == a.BlobSHA256 && !existingDeleted {
				// Exact same asset already in local Vault -> deduplicated, zero conflicts.
				res.AssetsDeduplicated++
				res.AssetIDMap[a.ID] = a.ID
				availableAssets[a.ID] = struct{}{}
				res.Deduplicated++
				continue
			}
			// ID collision with a different blob (or deleted row) -> remap cleanly.
			newID := store.NewAssetID()
			res.AssetIDMap[a.ID] = newID
			a.ID = newID
			res.Remapped++
		} else {
			res.AssetIDMap[a.ID] = a.ID
		}

		bm := blobMetaBySHA[a.BlobSHA256]
		if a.Blob != nil {
			bm = *a.Blob
		}
		bm.SHA256 = a.BlobSHA256
		if sz, ok := verifiedBlobs[a.BlobSHA256]; ok && bm.Size <= 0 {
			bm.Size = sz
		}
		if (bm.MIME == "" || bm.Size <= 0) && p.cas.Exists(a.BlobSHA256) {
			if existingBlob, bErr := p.store.GetBlob(ctx, a.BlobSHA256); bErr == nil {
				bm = existingBlob
			}
		}

		availableAssets[a.ID] = struct{}{}
		assetsToCreate = append(assetsToCreate, plannedAsset{asset: a, blob: bm})
		res.Imported++
	}

	// Plan collections & items.
	type plannedCollection struct {
		col    domain.Collection
		create bool
		items  []domain.CollectionItem
	}
	colsToApply := make([]plannedCollection, 0, len(manifest.Collections))
	for _, rawCol := range manifest.Collections {
		col := domain.Collection{
			ID:           strings.TrimSpace(rawCol.ID),
			Kind:         rawCol.Kind,
			Name:         evidence.SanitizeHostPaths(strings.TrimSpace(rawCol.Name)),
			DefaultsJSON: rawCol.DefaultsJSON,
			CreatedAt:    rawCol.CreatedAt,
			UpdatedAt:    rawCol.UpdatedAt,
		}
		if !col.Kind.Valid() || col.Name == "" {
			res.Conflicts++
			res.Issues = append(res.Issues, "collection has invalid kind or empty name")
			continue
		}
		if col.ID == "" {
			col.ID = store.NewCollectionID()
		}

		existingCol, err := p.store.GetCollection(ctx, col.ID)
		createCol := true
		if err == nil {
			if existingCol.Kind == col.Kind && existingCol.Name == col.Name {
				res.CollectionIDMap[col.ID] = col.ID
				res.Deduplicated++
				createCol = false
			} else {
				newID := store.NewCollectionID()
				res.CollectionIDMap[col.ID] = newID
				col.ID = newID
				res.Remapped++
			}
		} else {
			res.CollectionIDMap[col.ID] = col.ID
		}

		mappedItems := make([]domain.CollectionItem, 0, len(rawCol.Items))
		for _, it := range rawCol.Items {
			targetAssetID := mapID(res.AssetIDMap, it.AssetID)
			if !p.assetKnown(ctx, targetAssetID, availableAssets) {
				res.Conflicts++
				res.Issues = append(res.Issues, fmt.Sprintf("collection %s references unknown asset %s", col.Name, targetAssetID))
				continue
			}
			mappedItems = append(mappedItems, domain.CollectionItem{
				CollectionID: col.ID,
				AssetID:      targetAssetID,
				Position:     it.Position,
				BindingRole:  evidence.SanitizeHostPaths(it.BindingRole),
				InheritJSON:  it.InheritJSON,
				ForbidJSON:   it.ForbidJSON,
			})
		}

		colsToApply = append(colsToApply, plannedCollection{
			col:    col,
			create: createCol,
			items:  mappedItems,
		})
		if createCol {
			res.CollectionsImported++
		}
	}

	// Plan template_asset_links.
	linksToCreate := make([]domain.TemplateAssetLink, 0, len(manifest.Links))
	for _, rawLink := range manifest.Links {
		lnk := sanitizeLinkForManifest(rawLink)
		lnk.AssetID = mapID(res.AssetIDMap, lnk.AssetID)
		if !p.assetKnown(ctx, lnk.AssetID, availableAssets) {
			res.Conflicts++
			res.Issues = append(res.Issues, fmt.Sprintf("link %s references unknown asset %s", lnk.ID, lnk.AssetID))
			continue
		}
		if !store.ValidateVersionedSolutionRef(lnk.SolutionRef) || !lnk.Purpose.Valid() || strings.TrimSpace(lnk.RepoID) == "" {
			res.Conflicts++
			res.Issues = append(res.Issues, fmt.Sprintf("link %s has invalid ref, repo_id, or purpose", lnk.ID))
			continue
		}
		existsTuple, existingID, lErr := p.lookupLink(ctx, lnk)
		if lErr != nil {
			return ImportResult{}, lErr
		}
		if existsTuple {
			res.Deduplicated++
			continue
		}
		if existingID != "" && existingID == lnk.ID {
			lnk.ID = store.NewLinkID()
			res.Remapped++
		}
		linksToCreate = append(linksToCreate, lnk)
		res.LinksImported++
	}

	// Plan render_evidence (append-only, preserving immutability).
	evidenceIDMap := make(map[string]string, len(manifest.Evidence))
	evidenceToCreate := make([]domain.RenderEvidence, 0, len(manifest.Evidence))
	for _, rawEv := range manifest.Evidence {
		ev := sanitizeEvidenceForManifest(rawEv)
		ev.OutputAssetID = mapID(res.AssetIDMap, ev.OutputAssetID)
		if !p.assetKnown(ctx, ev.OutputAssetID, availableAssets) {
			res.Conflicts++
			res.Issues = append(res.Issues, fmt.Sprintf("evidence %s references unknown output_asset_id %s", ev.ID, ev.OutputAssetID))
			continue
		}
		if !store.ValidateVersionedSolutionRef(ev.SolutionRef) || strings.TrimSpace(ev.Role) == "" || strings.TrimSpace(ev.Locale) == "" {
			res.Conflicts++
			res.Issues = append(res.Issues, fmt.Sprintf("evidence %s has invalid solution_ref/role/locale", ev.ID))
			continue
		}
		if len(ev.InputAssetIDs) > 0 {
			remappedInputs := make([]string, len(ev.InputAssetIDs))
			for i, id := range ev.InputAssetIDs {
				remappedInputs[i] = mapID(res.AssetIDMap, id)
			}
			ev.InputAssetIDs = remappedInputs
		}
		if ev.ParentEvidenceID != "" {
			ev.ParentEvidenceID = mapID(evidenceIDMap, ev.ParentEvidenceID)
		}

		// Re-redact imported variables JSON so untrusted packs can never inject secrets or host paths.
		redacted, rErr := evidence.RedactVariablesJSON(ev.VariablesRedactedJSON, nil)
		if rErr != nil {
			res.Conflicts++
			res.Issues = append(res.Issues, fmt.Sprintf("evidence %s has invalid variables_redacted_json", ev.ID))
			continue
		}
		ev.VariablesRedactedJSON = redacted.RedactedJSON
		if strings.TrimSpace(ev.VariablesDigest) == "" {
			ev.VariablesDigest = redacted.Digest
		}

		origID := ev.ID
		if origID == "" {
			origID = evidence.NewEvidenceID()
			ev.ID = origID
		}
		existingEv, eErr := p.ev.GetEvidence(ctx, ev.ID)
		if eErr == nil {
			if existingEv.OutputAssetID == ev.OutputAssetID &&
				existingEv.TemplateDigest == ev.TemplateDigest &&
				existingEv.VariablesDigest == ev.VariablesDigest {
				evidenceIDMap[origID] = existingEv.ID
				res.Deduplicated++
				continue
			}
			newID := evidence.NewEvidenceID()
			evidenceIDMap[origID] = newID
			ev.ID = newID
			res.Remapped++
		} else {
			evidenceIDMap[origID] = ev.ID
		}
		evidenceToCreate = append(evidenceToCreate, ev)
		res.EvidenceImported++
	}

	demos, err := p.planDemos(ctx, manifest.TemplateDemos, res.AssetIDMap)
	if err != nil {
		return res, err
	}
	projects, err := p.planDramaImport(ctx, manifest, &res)
	if err != nil {
		return res, err
	}
	if opts.DryRun {
		return res, nil
	}
	if res.Conflicts > 0 {
		return res, domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("weftpack import aborted with %d conflict(s)", res.Conflicts)).
			WithDetails(map[string]any{"conflicts": res.Conflicts, "issues": res.Issues})
	}

	// Commit phase: 1. Put missing blobs into CAS.
	casBlobInfos := make(map[string]cas.BlobInfo, len(blobsToImport))
	for _, sha := range blobsToImport {
		zf := blobFiles[sha]
		rc, openErr := zf.Open()
		if openErr != nil {
			return res, domain.WrapError(domain.ErrInternal, "failed to open blob entry in weftpack", openErr)
		}
		info, putErr := p.cas.PutMedia(rc, mediaHint(blobMetaBySHA[sha].MIME))
		_ = rc.Close()
		if putErr != nil {
			return res, putErr
		}
		if info.SHA256 != sha {
			return res, domain.NewError(domain.ErrInvalidArgument, "imported blob sha256 mismatch")
		}
		casBlobInfos[sha] = info
	}

	// 2. Insert new assets + restore any blob analysis metadata.
	for _, pa := range assetsToCreate {
		bm := pa.blob
		if info, ok := casBlobInfos[pa.asset.BlobSHA256]; ok {
			bm.Size = info.Size
			bm.MIME = info.MIME
			bm.MediaKind = info.MediaKind
			bm.DurationMS = info.DurationMS
			if bm.Width == 0 {
				bm.Width = info.Width
			}
			if bm.Height == 0 {
				bm.Height = info.Height
			}
		}
		if _, err := p.store.CreateAsset(ctx, pa.asset, bm); err != nil {
			return res, err
		}
		if bm.AnalysisVersion > 0 || bm.PHash != nil || len(bm.Palette) > 0 {
			_ = p.store.UpdateBlobAnalysis(ctx, bm)
		}
	}

	// 3. Create collections and upsert items.
	for _, pc := range colsToApply {
		if pc.create {
			if _, err := p.store.CreateCollection(ctx, pc.col); err != nil {
				return res, err
			}
		}
		for _, it := range pc.items {
			if err := p.store.UpsertCollectionItem(ctx, it); err != nil {
				return res, err
			}
		}
	}

	// 4. Create template_asset_links.
	for _, lnk := range linksToCreate {
		if _, err := p.store.CreateLink(ctx, lnk); err != nil {
			return res, err
		}
	}

	// 5. Insert immutable render_evidence rows preserving original VariablesDigest.
	for _, ev := range evidenceToCreate {
		if err := p.insertImportedEvidence(ctx, ev); err != nil {
			return res, err
		}
	}

	if err := p.store.ImportStudio(ctx, projects, demos); err != nil {
		return res, err
	}
	return res, nil
}

func (p *Packer) insertImportedEvidence(ctx context.Context, ev domain.RenderEvidence) error {
	conn, err := p.store.DB().Conn(ctx)
	if err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to acquire vault DB connection", err)
	}
	defer conn.Close()

	if _, err := conn.ExecContext(ctx, "BEGIN IMMEDIATE"); err != nil {
		return domain.WrapError(domain.ErrRepoBusy, "failed to start evidence import transaction", err)
	}
	committed := false
	defer func() {
		if !committed {
			_, _ = conn.ExecContext(context.Background(), "ROLLBACK")
		}
	}()

	// Enforce preview canonical=false invariant on import too.
	var slotNull sql.NullString
	if err := conn.QueryRowContext(ctx, `SELECT slot FROM assets WHERE id = ?`, ev.OutputAssetID).Scan(&slotNull); err != nil {
		return domain.WrapError(domain.ErrNotFound, "imported evidence output asset not found", err)
	}
	canonical := ev.Canonical
	if domain.AssetSlot(slotNull.String) == domain.SlotPreview || strings.Contains(strings.ToLower(ev.Role), "preview") {
		canonical = false
	}
	canonicalInt := 0
	if canonical {
		canonicalInt = 1
	}

	var inputAssetsJSON sql.NullString
	if len(ev.InputAssetIDs) > 0 {
		raw, _ := json.Marshal(ev.InputAssetIDs)
		inputAssetsJSON = sql.NullString{String: string(raw), Valid: true}
	}
	var failureTagsJSON sql.NullString
	if len(ev.FailureTags) > 0 {
		raw, _ := json.Marshal(ev.FailureTags)
		failureTagsJSON = sql.NullString{String: string(raw), Valid: true}
	}
	qaStatus := ev.QAStatus
	if !qaStatus.Valid() {
		qaStatus = domain.QAPending
	}
	createdAt := ev.CreatedAt
	if createdAt.IsZero() {
		createdAt = time.Now().UTC()
	}

	_, err = conn.ExecContext(ctx, `
		INSERT INTO render_evidence(
			id, output_asset_id, solution_ref, role, locale,
			template_digest, contract_digest,
			variables_redacted_json, variables_digest,
			input_asset_ids, provider, model, seed, run_id, result_id,
			registry_session_ref, canonical, qa_status, failure_tags,
			parent_evidence_id, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		ev.ID,
		ev.OutputAssetID,
		ev.SolutionRef,
		ev.Role,
		ev.Locale,
		ev.TemplateDigest,
		nullString(ev.ContractDigest),
		string(ev.VariablesRedactedJSON),
		ev.VariablesDigest,
		inputAssetsJSON,
		nullString(ev.Provider),
		nullString(ev.Model),
		nullString(ev.Seed),
		nullString(ev.RunID),
		nullString(ev.ResultID),
		nullString(ev.RegistrySessionRef),
		canonicalInt,
		string(qaStatus),
		failureTagsJSON,
		nullString(ev.ParentEvidenceID),
		createdAt.UTC().Format(time.RFC3339Nano),
	)
	if err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to insert imported render evidence", err)
	}
	if _, err := conn.ExecContext(ctx, "COMMIT"); err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to commit evidence import transaction", err)
	}
	committed = true
	return nil
}

func (p *Packer) lookupAssetRow(ctx context.Context, id string) (blobSHA string, deleted bool, exists bool, err error) {
	var del sql.NullString
	rowErr := p.store.DB().QueryRowContext(ctx,
		`SELECT blob_sha256, deleted_at FROM assets WHERE id = ?`, id,
	).Scan(&blobSHA, &del)
	if errors.Is(rowErr, sql.ErrNoRows) {
		return "", false, false, nil
	}
	if rowErr != nil {
		return "", false, false, domain.WrapError(domain.ErrInternal, "failed to check existing asset", rowErr)
	}
	return blobSHA, del.Valid && del.String != "", true, nil
}

func (p *Packer) assetKnown(ctx context.Context, id string, planned map[string]struct{}) bool {
	if _, ok := planned[id]; ok {
		return true
	}
	_, deleted, exists, err := p.lookupAssetRow(ctx, id)
	return err == nil && exists && !deleted
}

func (p *Packer) lookupLink(ctx context.Context, lnk domain.TemplateAssetLink) (tupleExists bool, collidingID string, err error) {
	var id string
	rowErr := p.store.DB().QueryRowContext(ctx, `
		SELECT id FROM template_asset_links
		WHERE asset_id = ? AND solution_ref = ? AND role = ? AND purpose = ?`,
		lnk.AssetID, lnk.SolutionRef, lnk.Role, string(lnk.Purpose),
	).Scan(&id)
	if rowErr == nil {
		return true, id, nil
	}
	if !errors.Is(rowErr, sql.ErrNoRows) {
		return false, "", domain.WrapError(domain.ErrInternal, "failed to check template asset link", rowErr)
	}
	if lnk.ID != "" {
		var found string
		idErr := p.store.DB().QueryRowContext(ctx, `SELECT id FROM template_asset_links WHERE id = ?`, lnk.ID).Scan(&found)
		if idErr == nil {
			return false, found, nil
		}
		if !errors.Is(idErr, sql.ErrNoRows) {
			return false, "", domain.WrapError(domain.ErrInternal, "failed to check link id", idErr)
		}
	}
	return false, "", nil
}

func validateZipEntryName(name string) error {
	if name == "" || strings.HasPrefix(name, "/") || strings.Contains(name, "\\") || strings.Contains(name, "..") {
		return domain.NewError(domain.ErrInvalidArgument, "unsafe path entry in weftpack archive")
	}
	if name == manifestFileName {
		return nil
	}
	if strings.HasPrefix(name, objectDirPrefix) {
		hexPart := strings.TrimPrefix(name, objectDirPrefix)
		if cas.IsValidSHA256(hexPart) {
			return nil
		}
	}
	return domain.NewError(domain.ErrInvalidArgument, "unexpected entry in weftpack archive")
}

func readManifestEntry(zf *zip.File) (Manifest, error) {
	rc, err := zf.Open()
	if err != nil {
		return Manifest{}, domain.WrapError(domain.ErrInvalidArgument, "failed to open manifest.json in weftpack", err)
	}
	defer rc.Close()

	raw, err := io.ReadAll(io.LimitReader(rc, maxManifestBytes+1))
	if err != nil {
		return Manifest{}, domain.WrapError(domain.ErrInvalidArgument, "failed to read manifest.json in weftpack", err)
	}
	if int64(len(raw)) > maxManifestBytes {
		return Manifest{}, domain.NewError(domain.ErrPayloadTooLarge, "weftpack manifest.json exceeds size limit")
	}

	var m Manifest
	if err := json.Unmarshal(raw, &m); err != nil {
		return Manifest{}, domain.WrapError(domain.ErrInvalidArgument, "invalid manifest.json in weftpack", err)
	}
	if m.Schema != SchemaVersion && m.Schema != SchemaVersionV2 {
		return Manifest{}, domain.NewError(domain.ErrInvalidArgument, "unsupported weftpack schema")
	}
	if m.Schema == SchemaVersion && (len(m.TemplateDemos) > 0 || len(m.DramaProjects) > 0 || len(m.DramaStageItems) > 0 || m.PackMeta != nil) {
		return Manifest{}, domain.NewError(domain.ErrInvalidArgument, "drama metadata requires v2")
	}
	if err := domain.ValidatePublicData(m); err != nil {
		return Manifest{}, err
	}
	return m, nil
}

func verifyZipBlobChecksum(zf *zip.File, expectedSHA string, maxBytes int64) (int64, error) {
	rc, err := zf.Open()
	if err != nil {
		return 0, domain.WrapError(domain.ErrInvalidArgument, "failed to open blob entry in weftpack", err)
	}
	defer rc.Close()

	hasher := sha256.New()
	n, err := io.Copy(hasher, io.LimitReader(rc, maxBytes+1))
	if err != nil {
		return 0, domain.WrapError(domain.ErrInvalidArgument, "failed to read blob entry in weftpack", err)
	}
	if n == 0 {
		return 0, domain.NewError(domain.ErrInvalidArgument, "empty blob entry in weftpack")
	}
	if n > maxBytes {
		return 0, domain.NewError(domain.ErrPayloadTooLarge, "blob entry in weftpack exceeds maximum allowed size")
	}
	actual := hex.EncodeToString(hasher.Sum(nil))
	if actual != expectedSHA {
		return 0, domain.NewError(domain.ErrInvalidArgument, "weftpack blob sha256 checksum mismatch")
	}
	return n, nil
}

func sanitizeAssetForManifest(a domain.Asset) domain.Asset {
	a.Title = evidence.SanitizeHostPaths(strings.TrimSpace(a.Title))
	a.Note = evidence.SanitizeHostPaths(strings.TrimSpace(a.Note))
	a.SourceLabel = store.SanitizeSourceLabel(a.SourceLabel)
	a.DeletedAt = nil
	return a
}

func sanitizeCollectionForManifest(col domain.Collection, allowedAssets map[string]struct{}) domain.Collection {
	col.Name = evidence.SanitizeHostPaths(strings.TrimSpace(col.Name))
	if len(col.Items) > 0 {
		filtered := make([]domain.CollectionItem, 0, len(col.Items))
		for _, it := range col.Items {
			if _, ok := allowedAssets[it.AssetID]; ok {
				it.BindingRole = evidence.SanitizeHostPaths(it.BindingRole)
				filtered = append(filtered, it)
			}
		}
		col.Items = filtered
	}
	return col
}

func sanitizeLinkForManifest(lnk domain.TemplateAssetLink) domain.TemplateAssetLink {
	lnk.RepoID = evidence.SanitizeHostPaths(strings.TrimSpace(lnk.RepoID))
	lnk.SolutionRef = strings.TrimSpace(lnk.SolutionRef)
	lnk.Role = evidence.SanitizeHostPaths(strings.TrimSpace(lnk.Role))
	lnk.Locale = evidence.SanitizeHostPaths(strings.TrimSpace(lnk.Locale))
	lnk.TemplateDrifted = false
	return lnk
}

func sanitizeEvidenceForManifest(ev domain.RenderEvidence) domain.RenderEvidence {
	ev.Role = evidence.SanitizeHostPaths(strings.TrimSpace(ev.Role))
	ev.Locale = evidence.SanitizeHostPaths(strings.TrimSpace(ev.Locale))
	ev.Provider = evidence.SanitizeHostPaths(strings.TrimSpace(ev.Provider))
	ev.Model = evidence.SanitizeHostPaths(strings.TrimSpace(ev.Model))
	ev.Seed = evidence.SanitizeHostPaths(strings.TrimSpace(ev.Seed))
	ev.RunID = evidence.SanitizeHostPaths(strings.TrimSpace(ev.RunID))
	ev.ResultID = evidence.SanitizeHostPaths(strings.TrimSpace(ev.ResultID))
	ev.RegistrySessionRef = evidence.SanitizeHostPaths(strings.TrimSpace(ev.RegistrySessionRef))
	return ev
}

func mapID(m map[string]string, orig string) string {
	if mapped, ok := m[orig]; ok && mapped != "" {
		return mapped
	}
	return orig
}

func nullString(s string) sql.NullString {
	if strings.TrimSpace(s) == "" {
		return sql.NullString{}
	}
	return sql.NullString{String: s, Valid: true}
}

func marshalNoEscapeIndent(v any) ([]byte, error) {
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(v); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

type countingWriter struct {
	w io.Writer
	n int64
}

func (c *countingWriter) Write(p []byte) (int, error) {
	n, err := c.w.Write(p)
	c.n += int64(n)
	return n, err
}
