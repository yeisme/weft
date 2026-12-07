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
	"sort"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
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
	Schema      string                  `json:"schema"`
	ExportedAt  time.Time               `json:"exported_at"`
	Projects    []domain.CreatorProject `json:"projects,omitempty"`
	Collections []domain.Collection     `json:"collections,omitempty"`
	Blobs       []domain.BlobMeta       `json:"blobs,omitempty"`
	Assets      []domain.Asset          `json:"assets"`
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
	manifest := Manifest{Schema: SchemaVersion, ExportedAt: time.Now().UTC().Truncate(time.Second), Projects: projects, Collections: collections, Blobs: blobs, Assets: assets}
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
		if !p.cas.Exists(sha) {
			continue
		}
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
	blobFiles := make(map[string]*zip.File)
	for _, f := range zr.File {
		name := filepath.ToSlash(f.Name)
		if strings.Contains(name, "..") || strings.HasPrefix(name, "/") {
			return apitypes.ImportPackResponse{}, domain.NewError(domain.ErrPathDenied, "archive contains unsafe path")
		}
		if name == manifestFileName {
			manifestFile = f
		} else if strings.HasPrefix(name, objectDirPrefix) {
			if parts := strings.Split(strings.TrimPrefix(name, objectDirPrefix), "/"); len(parts) == 3 && cas.IsValidSHA256(parts[2]) {
				blobFiles[parts[2]] = f
			}
		}
	}
	if manifestFile == nil {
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
	for sha, zf := range blobFiles {
		rc, err := zf.Open()
		if err != nil {
			return res, err
		}
		h, buf := sha256.New(), bytes.Buffer{}
		_, copyErr := io.Copy(io.MultiWriter(h, &buf), io.LimitReader(rc, cas.DefaultMaxBlobBytes+1))
		_ = rc.Close()
		if copyErr != nil {
			return res, copyErr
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
			if _, err := p.cas.PutMedia(bytes.NewReader(buf.Bytes()), hintForMIME(blobMetaMap[sha].MIME)); err != nil {
				return res, err
			}
			res.BlobsImported++
		}
	}
	for _, a := range manifest.Assets {
		if existing, found, err := p.store.FindActiveAssetByBlobSHA(ctx, a.BlobSHA256); err == nil && found {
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
		if bm.SHA256 == "" {
			bm.SHA256 = a.BlobSHA256
		}
		if bm.MIME == "" {
			bm.MIME = "text/plain"
		}
		if bm.Size <= 0 {
			bm.Size = 1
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
		res.CollectionsImported, res.ProjectsImported = len(manifest.Collections), len(manifest.Projects)
		return res, nil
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
	for _, proj := range manifest.Projects {
		var mappedIDs []string
		for _, pa := range proj.Assets {
			if mapped, ok := res.AssetIDMap[pa.AssetID]; ok {
				mappedIDs = append(mappedIDs, mapped)
			}
		}
		proj.CoverAssetID, proj.ID = res.AssetIDMap[proj.CoverAssetID], store.NewProjectID()
		if _, err := p.store.CreateProject(ctx, proj, mappedIDs); err == nil {
			res.ProjectsImported++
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
		if a, ok := assetByID[id]; ok {
			if !opts.IncludePrivate && (a.Rights == domain.RightsUserPrivate || a.Sensitivity != domain.SensitivityNormal) {
				skipped++
				continue
			}
			eligible = append(eligible, a)
		}
	}
	for i := range projects {
		for j := range projects[i].Assets {
			projects[i].Assets[j].Asset = nil
		}
	}
	return eligible, collections, projects, skipped, nil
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
