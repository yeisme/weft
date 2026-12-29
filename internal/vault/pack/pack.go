// Package pack implements Weft's portable .weftpack store-mode ZIP archive
// export/import (schema "weft.pack.v2") for Creator Projects & Collections
// with privacy-by-default redaction and strict SHA-256 verification.
package pack

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/analyze"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/ingest"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	SchemaVersion    = "weft.pack.v2"
	manifestFileName = "manifest.json"
	objectDirPrefix  = "objects/sha256/"
	maxManifestBytes = 32 << 20
)

type Manifest struct {
	Schema       string                      `json:"schema"`
	ExportedAt   time.Time                   `json:"exported_at"`
	Projects     []domain.CreatorProject     `json:"projects,omitempty"`
	Collections  []domain.Collection         `json:"collections,omitempty"`
	Blobs        []domain.BlobMeta           `json:"blobs,omitempty"`
	Assets       []domain.Asset              `json:"assets"`
	Regions      []domain.AssetRegion        `json:"regions,omitempty"`
	Translations []domain.ContentTranslation `json:"translations,omitempty"`
}

type ExportOptions struct {
	ProjectID, CollectionID, OutputPath string
	IncludePrivate                      bool
}

type ExportResult struct {
	Schema          string `json:"schema"`
	AssetCount      int    `json:"asset_count"`
	BlobCount       int    `json:"blob_count"`
	CollectionCount int    `json:"collection_count"`
	ProjectCount    int    `json:"project_count"`
	SkippedPrivate  int    `json:"skipped_private"`
	BytesWritten    int64  `json:"bytes_written"`
}

type ImportOptions struct {
	InputPath string
	DryRun    bool
}

type Packer struct {
	cas   *cas.Store
	store *store.Store
}

func NewPacker(c *cas.Store, s *store.Store) (*Packer, error) {
	if c == nil || s == nil {
		return nil, domain.NewError(domain.ErrInvalidArgument, "cas and store are required")
	}
	return &Packer{cas: c, store: s}, nil
}

func NewPackerFromService(svc *ingest.Service) (*Packer, error) {
	if svc == nil {
		return nil, domain.NewError(domain.ErrInvalidArgument, "vault service is required")
	}
	return NewPacker(svc.CAS(), svc.Store())
}

func (p *Packer) Export(ctx context.Context, opts ExportOptions) (ExportResult, error) {
	if strings.TrimSpace(opts.OutputPath) == "" {
		return ExportResult{}, domain.NewError(domain.ErrInvalidArgument, "output path is required")
	}
	absOut, err := filepath.Abs(strings.TrimSpace(opts.OutputPath))
	if err != nil {
		return ExportResult{}, err
	}
	if err := os.MkdirAll(filepath.Dir(absOut), 0o755); err != nil {
		return ExportResult{}, err
	}
	tmp, err := os.CreateTemp(filepath.Dir(absOut), ".weftpack-*.tmp")
	if err != nil {
		return ExportResult{}, err
	}
	tmpPath, cleanup := tmp.Name(), true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()
	res, err := p.ExportToWriter(ctx, tmp, opts)
	if err != nil {
		_ = tmp.Close()
		return ExportResult{}, err
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		return ExportResult{}, err
	}
	if err := tmp.Close(); err != nil {
		return ExportResult{}, err
	}
	if err := os.Rename(tmpPath, absOut); err != nil {
		return ExportResult{}, err
	}
	cleanup = false
	return res, nil
}

func (p *Packer) ExportToWriter(ctx context.Context, w io.Writer, opts ExportOptions) (ExportResult, error) {
	if w == nil {
		return ExportResult{}, domain.NewError(domain.ErrInvalidArgument, "writer is required")
	}
	assets, collections, projects, skippedPrivate, err := p.collectEntities(ctx, opts)
	if err != nil {
		return ExportResult{}, err
	}
	blobMap := make(map[string]domain.BlobMeta, len(assets))
	for i := range assets {
		a := &assets[i]
		a.SourceLabel = store.SanitizeSourceLabel(a.SourceLabel)
		a.Title, a.Note, a.Summary, a.Excerpt = domain.RedactSensitiveText(a.Title), domain.RedactSensitiveText(a.Note), domain.RedactSensitiveText(a.Summary), domain.RedactSensitiveText(a.Excerpt)
		if a.Blob != nil {
			blobMap[a.BlobSHA256] = *a.Blob
		}
	}
	sort.Slice(assets, func(i, j int) bool { return assets[i].ID < assets[j].ID })
	shas := make([]string, 0, len(blobMap))
	for sha := range blobMap {
		shas = append(shas, sha)
	}
	sort.Strings(shas)
	blobs := make([]domain.BlobMeta, 0, len(shas))
	for _, sha := range shas {
		blobs = append(blobs, blobMap[sha])
	}
	assetIDSet := make(map[string]bool, len(assets))
	assetIDs := make([]string, 0, len(assets))
	for _, a := range assets {
		assetIDSet[a.ID] = true
		assetIDs = append(assetIDs, a.ID)
	}
	projectIDs := make([]string, 0, len(projects))
	for _, pr := range projects {
		projectIDs = append(projectIDs, pr.ID)
	}
	var translations []domain.ContentTranslation
	if atrs, err := p.store.ListTranslationsForEntities(ctx, "asset", assetIDs); err == nil {
		for _, tr := range atrs {
			tr.Title = domain.RedactSensitiveText(tr.Title)
			tr.Summary = domain.RedactSensitiveText(tr.Summary)
			tr.Note = domain.RedactSensitiveText(tr.Note)
			tr.MarkdownDoc = domain.RedactSensitiveText(tr.MarkdownDoc)
			translations = append(translations, tr)
		}
	}
	if ptrs, err := p.store.ListTranslationsForEntities(ctx, "project", projectIDs); err == nil {
		for _, tr := range ptrs {
			tr.Title = domain.RedactSensitiveText(tr.Title)
			tr.Summary = domain.RedactSensitiveText(tr.Summary)
			tr.Note = domain.RedactSensitiveText(tr.Note)
			tr.MarkdownDoc = domain.ReplaceAssetRefs(domain.RedactSensitiveText(tr.MarkdownDoc), func(id string) string {
				if assetIDSet[id] {
					return domain.AssetRefPrefix + id
				}
				return "Unavailable asset"
			})
			translations = append(translations, tr)
		}
	}
	sort.Slice(translations, func(i, j int) bool {
		if translations[i].EntityType != translations[j].EntityType {
			return translations[i].EntityType < translations[j].EntityType
		}
		if translations[i].EntityID != translations[j].EntityID {
			return translations[i].EntityID < translations[j].EntityID
		}
		return translations[i].Locale < translations[j].Locale
	})
	var regions []domain.AssetRegion
	if regMap, err := p.store.ListAssetRegionsBatch(ctx, assetIDs); err == nil {
		for _, aid := range assetIDs {
			for _, rg := range regMap[aid] {
				rg.Label = domain.RedactSensitiveText(rg.Label)
				rg.Note = domain.RedactSensitiveText(rg.Note)
				rg.LinkedRef = sanitizePackRegionLinkedRef(rg.LinkedRef, assetIDSet)
				regions = append(regions, rg)
			}
		}
	}
	sort.Slice(regions, func(i, j int) bool {
		if regions[i].AssetID != regions[j].AssetID {
			return regions[i].AssetID < regions[j].AssetID
		}
		if !regions[i].CreatedAt.Equal(regions[j].CreatedAt) {
			return regions[i].CreatedAt.Before(regions[j].CreatedAt)
		}
		return regions[i].ID < regions[j].ID
	})
	manifest := Manifest{Schema: SchemaVersion, ExportedAt: time.Now().UTC().Truncate(time.Second), Projects: projects, Collections: collections, Blobs: blobs, Assets: assets, Regions: regions, Translations: translations}
	if err := domain.ValidatePublicData(manifest); err != nil {
		return ExportResult{}, err
	}
	manifestBytes, err := json.MarshalIndent(manifest, "", "  ")
	if err != nil {
		return ExportResult{}, err
	}
	cw := &countingWriter{w: w}
	zw := zip.NewWriter(cw)
	fixedTime := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	if err := writeStoredZipEntry(zw, manifestFileName, bytes.NewReader(manifestBytes), fixedTime); err != nil {
		_ = zw.Close()
		return ExportResult{}, err
	}
	writtenBlobs := 0
	for _, sha := range shas {
		f, err := p.cas.OpenObject(sha)
		if err != nil {
			_ = zw.Close()
			return ExportResult{}, err
		}
		wErr := writeStoredZipEntry(zw, fmt.Sprintf("%s%s/%s/%s", objectDirPrefix, sha[:2], sha[2:4], sha), f, fixedTime)
		_ = f.Close()
		if wErr != nil {
			_ = zw.Close()
			return ExportResult{}, wErr
		}
		writtenBlobs++
	}
	if err := zw.Close(); err != nil {
		return ExportResult{}, err
	}
	return ExportResult{Schema: SchemaVersion, AssetCount: len(assets), BlobCount: writtenBlobs, CollectionCount: len(collections), ProjectCount: len(projects), SkippedPrivate: skippedPrivate, BytesWritten: cw.n}, nil
}

func (p *Packer) Import(ctx context.Context, opts ImportOptions) (apitypes.ImportPackResponse, error) {
	f, err := os.Open(strings.TrimSpace(opts.InputPath))
	if err != nil {
		return apitypes.ImportPackResponse{}, domain.WrapError(domain.ErrNotFound, "open weftpack file", err)
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		return apitypes.ImportPackResponse{}, err
	}
	return p.ImportFromReaderAt(ctx, f, info.Size(), opts.DryRun)
}

func (p *Packer) ImportFromReaderAt(ctx context.Context, r io.ReaderAt, size int64, dryRun bool) (apitypes.ImportPackResponse, error) {
	zr, err := zip.NewReader(r, size)
	if err != nil {
		return apitypes.ImportPackResponse{}, domain.NewError(domain.ErrInvalidArgument, "invalid weftpack zip archive")
	}
	var manifestFile *zip.File
	var nestedPackFile *zip.File
	blobFiles := make(map[string]*zip.File)
	for _, f := range zr.File {
		name := filepath.ToSlash(f.Name)
		if strings.Contains(name, "..") || strings.HasPrefix(name, "/") {
			return apitypes.ImportPackResponse{}, domain.NewError(domain.ErrPathDenied, "archive contains unsafe path")
		}
		if name == manifestFileName {
			manifestFile = f
		} else if name == "weft/content.weftpack" {
			nestedPackFile = f
		} else if strings.HasPrefix(name, objectDirPrefix) {
			if parts := strings.Split(strings.TrimPrefix(name, objectDirPrefix), "/"); len(parts) == 3 && cas.IsValidSHA256(parts[2]) {
				blobFiles[parts[2]] = f
			}
		}
	}
	if manifestFile == nil {
		if nestedPackFile != nil {
			rc, openErr := nestedPackFile.Open()
			if openErr != nil {
				return apitypes.ImportPackResponse{}, openErr
			}
			nested, readErr := io.ReadAll(io.LimitReader(rc, p.cas.MaxBytes()+1))
			_ = rc.Close()
			if readErr != nil {
				return apitypes.ImportPackResponse{}, readErr
			}
			if int64(len(nested)) > p.cas.MaxBytes() {
				return apitypes.ImportPackResponse{}, domain.NewError(domain.ErrPayloadTooLarge, "nested weftpack exceeds size limit")
			}
			return p.ImportFromReaderAt(ctx, bytes.NewReader(nested), int64(len(nested)), dryRun)
		}
		return apitypes.ImportPackResponse{}, domain.NewError(domain.ErrInvalidArgument, "manifest.json missing from weftpack")
	}
	rc, err := manifestFile.Open()
	if err != nil {
		return apitypes.ImportPackResponse{}, err
	}
	rawManifest, err := io.ReadAll(io.LimitReader(rc, maxManifestBytes+1))
	_ = rc.Close()
	if err != nil || len(rawManifest) > maxManifestBytes {
		return apitypes.ImportPackResponse{}, domain.NewError(domain.ErrPayloadTooLarge, "manifest exceeds size limit")
	}
	var manifest Manifest
	if err := json.Unmarshal(rawManifest, &manifest); err != nil {
		return apitypes.ImportPackResponse{}, domain.NewError(domain.ErrInvalidArgument, "invalid manifest.json")
	}
	if manifest.Schema != SchemaVersion && manifest.Schema != "weft.pack.v1" {
		return apitypes.ImportPackResponse{}, domain.NewError(domain.ErrInvalidArgument, "unsupported weftpack schema")
	}
	if err := domain.ValidatePublicData(manifest); err != nil {
		return apitypes.ImportPackResponse{}, err
	}

	res := apitypes.ImportPackResponse{Schema: manifest.Schema, DryRun: dryRun, AssetIDMap: make(map[string]string)}
	blobMetaMap := make(map[string]domain.BlobMeta, len(manifest.Blobs))
	for _, b := range manifest.Blobs {
		blobMetaMap[b.SHA256] = b
	}
	names := map[string]string{}
	// Older manifests can carry the only MIME hint on the asset itself.
	for _, a := range manifest.Assets {
		names[a.BlobSHA256] = a.OriginalName
		if a.Blob != nil && blobMetaMap[a.BlobSHA256].MIME == "" {
			blobMetaMap[a.BlobSHA256] = *a.Blob
		}
	}
	verified := make(map[string]cas.BlobInfo)
	for sha, zf := range blobFiles {
		rc, err := zf.Open()
		if err != nil {
			return res, err
		}
		h, buf := sha256.New(), bytes.Buffer{}
		n, copyErr := io.Copy(io.MultiWriter(h, &buf), io.LimitReader(rc, p.cas.MaxBytes()+1))
		_ = rc.Close()
		if copyErr != nil {
			return res, copyErr
		}
		if n > p.cas.MaxBytes() {
			return res, domain.NewError(domain.ErrPayloadTooLarge, "pack object exceeds blob size limit")
		}
		if hex.EncodeToString(h.Sum(nil)) != sha {
			return res, domain.NewError(domain.ErrValidationFailed, "blob sha256 checksum mismatch in weftpack")
		}
		res.BlobsVerified++
		if p.cas.Exists(sha) {
			res.BlobsDeduplicated++
			continue
		}
		if !dryRun {
			hint := names[sha]
			if hint == "" {
				hint = hintForMIME(blobMetaMap[sha].MIME)
			}
			info, err := p.cas.PutMedia(&buf, hint)
			if err != nil {
				return res, err
			}
			verified[sha] = info
			if info.DedupeHit {
				res.BlobsDeduplicated++
			} else {
				res.BlobsImported++
			}
		}
	}
	for _, a := range manifest.Assets {
		if blobFiles[a.BlobSHA256] == nil && !p.cas.Exists(a.BlobSHA256) {
			return res, domain.NewError(domain.ErrValidationFailed, "asset blob missing from weftpack")
		}
		existing, found, err := p.store.FindActiveAssetByBlobSHA(ctx, a.BlobSHA256)
		if err != nil {
			return res, err
		}
		if found {
			res.Deduplicated++
			res.AssetIDMap[a.ID] = existing.ID
			continue
		}
		if dryRun {
			res.Imported++
			res.AssetIDMap[a.ID] = a.ID
			continue
		}
		bm := blobMetaMap[a.BlobSHA256]
		if a.Blob != nil {
			bm = *a.Blob
		}
		bm.SHA256 = a.BlobSHA256
		if info, ok := verified[a.BlobSHA256]; ok {
			bm.MediaKind, bm.Format, bm.Family, bm.Width, bm.Height = info.MediaKind, info.Format, info.Family, info.Width, info.Height
			bm.MIME, bm.Size, bm.DurationMS = info.MIME, info.Size, info.DurationMS
		} else if existingMeta, err := p.store.GetBlob(ctx, a.BlobSHA256); err == nil {
			bm = existingMeta
		}
		if p.store.OnCreate == nil && cas.IsRaster(bm.MIME) && bm.Height > 0 && int64(bm.Width) <= p.cas.MaxPixels()/int64(bm.Height) {
			analysis, err := analyze.AnalyzeAndPersist(p.cas, cas.BlobInfo{SHA256: bm.SHA256, MIME: bm.MIME})
			if err == nil {
				derived := analysis.BlobAnalysis()
				derived.Format, derived.Family, derived.MediaKind = bm.Format, bm.Family, bm.MediaKind
				derived.MIME, derived.Size, derived.CreatedAt, derived.PHash = bm.MIME, bm.Size, bm.CreatedAt, bm.PHash
				bm = derived
			}
		}
		origID := a.ID
		a.ID, a.SourceLabel = store.NewAssetID(), store.SanitizeSourceLabel(a.SourceLabel)
		created, err := p.store.CreateAsset(ctx, a, bm)
		if err != nil {
			res.Issues = append(res.Issues, fmt.Sprintf("skip asset %s: %v", a.Title, err))
			continue
		}
		res.Imported++
		res.AssetIDMap[origID] = created.ID
	}
	if dryRun {
		res.CollectionsImported, res.ProjectsImported, res.TranslationsImported = len(manifest.Collections), len(manifest.Projects), len(manifest.Translations)
		return res, nil
	}
	if len(manifest.Regions) > 0 {
		existingByAsset := make(map[string][]domain.AssetRegion)
		for _, rg := range manifest.Regions {
			mappedAssetID := res.AssetIDMap[rg.AssetID]
			if mappedAssetID == "" {
				continue
			}
			existing, loaded := existingByAsset[mappedAssetID]
			if !loaded {
				existing, _ = p.store.ListAssetRegions(ctx, mappedAssetID)
				existingByAsset[mappedAssetID] = existing
			}
			rg.AssetID = mappedAssetID
			rg.LinkedRef = rewritePackRegionLinkedRef(rg.LinkedRef, res.AssetIDMap)
			if hasEquivalentRegion(existing, rg) {
				continue
			}
			rg.ID = store.NewAssetRegionID()
			if created, err := p.store.CreateAssetRegion(ctx, rg); err == nil {
				existingByAsset[mappedAssetID] = append(existingByAsset[mappedAssetID], created)
			}
		}
	}
	for _, col := range manifest.Collections {
		col.ID = store.NewCollectionID()
		if created, err := p.store.CreateCollection(ctx, col); err == nil {
			res.CollectionsImported++
			for _, it := range col.Items {
				if mapped, ok := res.AssetIDMap[it.AssetID]; ok {
					_ = p.store.UpsertCollectionItem(ctx, domain.CollectionItem{CollectionID: created.ID, AssetID: mapped, Position: it.Position})
				}
			}
		}
	}
	projectIDMap := make(map[string]string, len(manifest.Projects))
	for _, proj := range manifest.Projects {
		origProjID := proj.ID
		proj.MarkdownDoc = domain.ReplaceAssetRefs(proj.MarkdownDoc, func(id string) string {
			mapped := res.AssetIDMap[id]
			if mapped == "" {
				return "Unavailable asset"
			}
			if mapped != id {
				res.RewrittenRefs++
			}
			return domain.AssetRefPrefix + mapped
		})
		proj.CoverAssetID, proj.ID = res.AssetIDMap[proj.CoverAssetID], store.NewProjectID()
		created, err := p.store.CreateProject(ctx, proj, nil)
		if err != nil {
			return res, err
		}
		projectIDMap[origProjID] = created.ID
		for _, pa := range proj.Assets {
			if mapped := res.AssetIDMap[pa.AssetID]; mapped != "" {
				if _, err := p.store.LinkProjectAsset(ctx, created.ID, mapped, pa.Role, pa.Position); err != nil {
					_ = p.store.DeleteProject(context.WithoutCancel(ctx), created.ID)
					return res, err
				}
			}
		}
		res.ProjectsImported++
	}
	for _, tr := range manifest.Translations {
		switch tr.EntityType {
		case "asset":
			mappedID := res.AssetIDMap[tr.EntityID]
			if mappedID == "" {
				continue
			}
			tr.EntityID = mappedID
			if _, err := p.store.UpsertTranslation(ctx, tr); err == nil {
				res.TranslationsImported++
			}
		case "project":
			mappedID := projectIDMap[tr.EntityID]
			if mappedID == "" {
				continue
			}
			tr.EntityID = mappedID
			tr.MarkdownDoc = domain.ReplaceAssetRefs(tr.MarkdownDoc, func(id string) string {
				if mapped := res.AssetIDMap[id]; mapped != "" {
					return domain.AssetRefPrefix + mapped
				}
				return "Unavailable asset"
			})
			if _, err := p.store.UpsertTranslation(ctx, tr); err == nil {
				res.TranslationsImported++
			}
		}
	}
	return res, nil
}

func (p *Packer) collectEntities(ctx context.Context, opts ExportOptions) ([]domain.Asset, []domain.Collection, []domain.CreatorProject, int, error) {
	snap, err := p.store.HydrateAllForIndex(ctx)
	if err != nil {
		return nil, nil, nil, 0, err
	}
	assetByID := make(map[string]domain.Asset, len(snap.Assets))
	for _, a := range snap.Assets {
		assetByID[a.ID] = a
	}
	var projects []domain.CreatorProject
	var collections []domain.Collection
	wanted := make(map[string]bool)
	switch {
	case opts.ProjectID != "":
		proj, err := p.store.GetProject(ctx, opts.ProjectID)
		if err != nil {
			return nil, nil, nil, 0, err
		}
		projects = append(projects, proj)
		for _, pa := range proj.Assets {
			wanted[pa.AssetID] = true
		}
		if proj.CoverAssetID != "" {
			wanted[proj.CoverAssetID] = true
		}
	case opts.CollectionID != "":
		col, err := p.store.GetCollection(ctx, opts.CollectionID)
		if err != nil {
			return nil, nil, nil, 0, err
		}
		collections = append(collections, col)
		for _, it := range col.Items {
			wanted[it.AssetID] = true
		}
	default:
		projects, collections = snap.Projects, snap.Collections
		for _, a := range snap.Assets {
			wanted[a.ID] = true
		}
	}
	var eligible []domain.Asset
	skipped := 0
	for id := range wanted {
		a, ok := assetByID[id]
		if !ok {
			delete(wanted, id)
			continue
		}
		if !opts.IncludePrivate && a.PackExclusionReason() != "" {
			delete(wanted, id)
			skipped++
			continue
		}
		eligible = append(eligible, a)
	}
	for i := range projects {
		proj := &projects[i]
		proj.Assets = slices.DeleteFunc(proj.Assets, func(pa domain.ProjectAsset) bool { return !wanted[pa.AssetID] })
		if !wanted[proj.CoverAssetID] {
			proj.CoverAssetID = ""
		}
		proj.MarkdownDoc = domain.ReplaceAssetRefs(proj.MarkdownDoc, func(id string) string {
			if wanted[id] {
				return domain.AssetRefPrefix + id
			}
			return "Unavailable asset"
		})
		for j := range proj.Assets {
			proj.Assets[j].Asset = nil
		}
		if !opts.IncludePrivate { // what a work has earned is between its maker and Weft
			proj.SalesCount, proj.RevenueCents, proj.ExportCount = 0, 0, 0
		}
	}
	for i := range collections {
		col := &collections[i]
		before := len(col.Items)
		col.Items = slices.DeleteFunc(col.Items, func(it domain.CollectionItem) bool { return !wanted[it.AssetID] })
		col.ItemCount -= before - len(col.Items)
	}
	return eligible, collections, projects, skipped, nil
}

func sanitizePackRegionLinkedRef(raw string, includedAssets map[string]bool) string {
	s := strings.TrimSpace(domain.RedactSensitiveText(raw))
	if s == "" || !strings.HasPrefix(s, "weft://") {
		return ""
	}
	if strings.HasPrefix(s, domain.AssetRefPrefix) {
		rest := strings.TrimPrefix(s, domain.AssetRefPrefix)
		assetID, _, _ := strings.Cut(rest, "#")
		if !includedAssets[assetID] {
			return ""
		}
	}
	return s
}

func rewritePackRegionLinkedRef(raw string, assetIDMap map[string]string) string {
	s := strings.TrimSpace(raw)
	if s == "" || !strings.HasPrefix(s, "weft://") {
		return ""
	}
	if strings.HasPrefix(s, domain.AssetRefPrefix) {
		rest := strings.TrimPrefix(s, domain.AssetRefPrefix)
		assetID, _, _ := strings.Cut(rest, "#")
		mapped := assetIDMap[assetID]
		if mapped == "" {
			return ""
		}
		return domain.AssetRefPrefix + mapped
	}
	return s
}

func hasEquivalentRegion(existing []domain.AssetRegion, cand domain.AssetRegion) bool {
	for _, e := range existing {
		if e.Kind == cand.Kind && e.X == cand.X && e.Y == cand.Y && e.W == cand.W && e.H == cand.H && e.Label == cand.Label && e.Note == cand.Note && e.ColorHex == cand.ColorHex {
			return true
		}
	}
	return false
}

var packHints = map[string]string{"text/markdown": "asset.md", "text/html": "asset.html", "application/json": "asset.json", "text/plain": "asset.txt", "image/svg+xml": "asset.svg"}

func hintForMIME(m string) string {
	if h, ok := packHints[m]; ok {
		return h
	}
	return "asset.bin"
}

func writeStoredZipEntry(zw *zip.Writer, name string, r io.Reader, modTime time.Time) error {
	w, err := zw.CreateHeader(&zip.FileHeader{Name: name, Method: zip.Store, Modified: modTime})
	if err != nil {
		return err
	}
	_, err = io.Copy(w, r)
	return err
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
