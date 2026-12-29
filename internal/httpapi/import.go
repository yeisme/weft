package httpapi

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"html"
	"io"
	"io/fs"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/importer"
	"github.com/yeisme/weft/internal/vault/format"
	"github.com/yeisme/weft/internal/vault/phash"
	"github.com/yeisme/weft/internal/vault/store"
)

const (
	defaultMaxImportFiles = 5000
	hardMaxImportFiles    = 10000
	maxBookmarkFileBytes  = 50 << 20
	maxImportSampleItems  = 12
	maxImportSampleMeta   = 12
)

type vaultImportRequest struct {
	Source       string   `json:"source"`
	Path         string   `json:"path"`
	DryRun       bool     `json:"dry_run"`
	CollectionID string   `json:"collection_id,omitempty"`
	Recursive    *bool    `json:"recursive,omitempty"`
	ExtraTags    []string `json:"extra_tags,omitempty"`
	Stage        string   `json:"stage,omitempty"`
	MaxFiles     int      `json:"max_files,omitempty"`
}

type vaultImportSampleItem struct {
	Title     string   `json:"title"`
	Kind      string   `json:"kind,omitempty"`
	Folder    string   `json:"folder,omitempty"`
	Tags      []string `json:"tags,omitempty"`
	Duplicate bool     `json:"duplicate,omitempty"`
}

type vaultImportResponse struct {
	SkippedTypes format.Skipped `json:"skipped_types,omitempty"`

	Source         string                  `json:"source"`
	DryRun         bool                    `json:"dry_run"`
	Scanned        int                     `json:"scanned"`
	Imported       int                     `json:"imported"`
	Deduplicated   int                     `json:"deduplicated"`
	Skipped        int                     `json:"skipped"`
	FoldersCount   int                     `json:"folders_count"`
	TagsCount      int                     `json:"tags_count"`
	SampleFolders  []string                `json:"sample_folders"`
	SampleTags     []string                `json:"sample_tags"`
	SampleTitles   []string                `json:"sample_titles"`
	Samples        []vaultImportSampleItem `json:"samples"`
	CollectionID   string                  `json:"collection_id,omitempty"`
	CollectionName string                  `json:"collection_name,omitempty"`
	AssignedCount  int                     `json:"assigned_count,omitempty"`
	Errors         []string                `json:"errors,omitempty"`
}

type importScanSummary struct {
	SkippedTypes format.Skipped `json:"skipped_types,omitempty"`

	Scanned       int
	EstimatedNew  int
	Deduplicated  int
	Skipped       int
	Folders       map[string]struct{}
	Tags          map[string]struct{}
	Samples       []vaultImportSampleItem
	SampleTitles  []string
	CandidateSHAs []string
	seenSHAs      map[string]struct{}
}

func newImportScanSummary() *importScanSummary {
	return &importScanSummary{
		Folders:      map[string]struct{}{},
		Tags:         map[string]struct{}{},
		Samples:      []vaultImportSampleItem{},
		SampleTitles: []string{},
		seenSHAs:     map[string]struct{}{},
	}
}

func (s *Server) handleVaultImport(w http.ResponseWriter, r *http.Request) {
	if s.vaultSvc == nil {
		writeErrorCode(w, domain.ErrDaemonRequired, "vault unavailable", nil)
		return
	}
	st, ok := s.storeOrErr(w)
	if !ok {
		return
	}
	var req vaultImportRequest
	if !decodeOrErr(w, r, &req) {
		return
	}
	plan, err := prepareVaultImport(r.Context(), st, req)
	if err != nil {
		WriteError(w, err)
		return
	}
	source, colID, colName := plan.source, plan.colID, plan.colName
	started := time.Now()
	preview, scanErr := scanImportSource(r.Context(), st, source, plan.realPath, plan.opts)
	if scanErr != nil {
		WriteError(w, mapImportError(scanErr))
		return
	}

	if req.DryRun {
		resp := buildVaultImportResponse(source, true, preview, importer.Report{
			Source:       source,
			DryRun:       true,
			Scanned:      preview.Scanned,
			Imported:     preview.EstimatedNew,
			Deduplicated: preview.Deduplicated,
			Skipped:      preview.Skipped, SkippedTypes: preview.SkippedTypes,
		}, colID, colName, 0)
		WriteJSON(w, http.StatusOK, resp)
		return
	}

	if s.vaultSvc.ReadOnly() {
		WriteError(w, domain.NewError(domain.ErrDaemonRequired, "vault is running in read-only mode"))
		return
	}

	rep, impErr := s.runVaultImport(r.Context(), plan)
	if impErr != nil {
		WriteError(w, mapImportError(impErr))
		return
	}

	assignedCount := 0
	if colID != "" {
		assignedCount = assignImportedAssetsToCollection(r.Context(), st, colID, preview.CandidateSHAs)
	}

	if s.index != nil {
		if err := s.index.Hydrate(r.Context(), st); err != nil {
			s.index.SyncCollections(r.Context(), st)
		}
	}
	s.invalidateCacheDomains(assetMutationDomains...)
	s.publishEvent(r.Context(), domain.EventVaultAsset, map[string]any{
		"op":            "imported",
		"source":        source,
		"imported":      rep.Imported,
		"deduplicated":  rep.Deduplicated,
		"collection_id": colID,
	})
	if colID != "" && assignedCount > 0 {
		s.publishEvent(r.Context(), domain.EventVaultCollection, map[string]any{
			"op":    "imported",
			"id":    colID,
			"count": assignedCount,
		})
	}
	s.recordTelemetry(r.Context(), "import", source, "ok", time.Since(started))

	resp := buildVaultImportResponse(source, false, preview, rep, colID, colName, assignedCount)
	WriteJSON(w, http.StatusOK, resp)
}

// Preview and import must agree on the resolved path, stage and file budget.
type vaultImportPlan struct {
	source, realPath string
	colID, colName   string
	opts             importer.Options
}

func prepareVaultImport(ctx context.Context, st *store.Store, req vaultImportRequest) (vaultImportPlan, error) {
	source := strings.ToLower(strings.TrimSpace(req.Source))
	switch source {
	case "eagle", "obsidian", "bookmarks", "dir":
	default:
		return vaultImportPlan{}, domain.NewError(domain.ErrInvalidArgument, "source must be one of eagle, obsidian, bookmarks, or dir")
	}

	realPath, err := validateImportLocalPath(req.Path, source)
	if err != nil {
		return vaultImportPlan{}, err
	}

	colID := strings.TrimSpace(req.CollectionID)
	colName := ""
	if colID != "" {
		col, cErr := st.GetCollection(ctx, colID)
		if cErr != nil {
			return vaultImportPlan{}, cErr
		}
		if col.Kind == domain.CollectionSmart {
			return vaultImportPlan{}, domain.NewError(domain.ErrInvalidArgument, "cannot import directly into a smart folder")
		}
		colName = col.Name
	}

	stage := domain.StageSpark
	if rawStage := strings.TrimSpace(req.Stage); rawStage != "" {
		cand := domain.AssetStage(rawStage)
		if !cand.Valid() {
			return vaultImportPlan{}, domain.NewError(domain.ErrInvalidArgument, "invalid asset stage")
		}
		stage = cand
	}

	recursive := true
	if req.Recursive != nil {
		recursive = *req.Recursive
	}
	maxFiles := req.MaxFiles
	if maxFiles <= 0 {
		maxFiles = defaultMaxImportFiles
	} else if maxFiles > hardMaxImportFiles {
		maxFiles = hardMaxImportFiles
	}

	extraTags := sanitizeExtraImportTags(req.ExtraTags)
	opts := importer.Options{
		DryRun:    req.DryRun,
		Recursive: recursive,
		ExtraTags: extraTags,
		Stage:     stage,
		MaxFiles:  maxFiles,
	}

	return vaultImportPlan{source: source, realPath: realPath, colID: colID, colName: colName, opts: opts}, nil
}

func (s *Server) runVaultImport(ctx context.Context, plan vaultImportPlan) (importer.Report, error) {
	switch plan.source {
	case "eagle":
		return importer.ImportEagle(ctx, s.vaultSvc, plan.realPath, plan.opts)
	case "obsidian":
		return importer.ImportObsidian(ctx, s.vaultSvc, plan.realPath, plan.opts)
	case "bookmarks":
		return importer.ImportBookmarks(ctx, s.vaultSvc, plan.realPath, plan.opts)
	case "dir":
		return importer.ImportDir(ctx, s.vaultSvc, plan.realPath, plan.opts)
	default:
		return importer.Report{}, domain.NewError(domain.ErrInvalidArgument, "unknown import source")
	}
}

func buildVaultImportResponse(
	source string,
	dryRun bool,
	preview *importScanSummary,
	rep importer.Report,
	colID, colName string,
	assignedCount int,
) vaultImportResponse {
	sampleFolders := sortedMapKeys(preview.Folders, maxImportSampleMeta)
	sampleTags := sortedMapKeys(preview.Tags, maxImportSampleMeta)
	sanitizedErrors := make([]string, 0, len(rep.Errors))
	for _, e := range rep.Errors {
		if clean := strings.TrimSpace(SanitizeString(e)); clean != "" {
			sanitizedErrors = append(sanitizedErrors, clean)
		}
	}
	return vaultImportResponse{
		Source:       source,
		DryRun:       dryRun,
		Scanned:      rep.Scanned,
		Imported:     rep.Imported,
		Deduplicated: rep.Deduplicated,
		Skipped:      rep.Skipped, SkippedTypes: rep.SkippedTypes,
		FoldersCount:   len(preview.Folders),
		TagsCount:      len(preview.Tags),
		SampleFolders:  sampleFolders,
		SampleTags:     sampleTags,
		SampleTitles:   preview.SampleTitles,
		Samples:        preview.Samples,
		CollectionID:   colID,
		CollectionName: colName,
		AssignedCount:  assignedCount,
		Errors:         sanitizedErrors,
	}
}

func assignImportedAssetsToCollection(ctx context.Context, st *store.Store, colID string, shas []string) int {
	assigned := 0
	seenAssets := make(map[string]struct{}, len(shas))
	for _, sha := range shas {
		if ctx.Err() != nil {
			break
		}
		asset, found, err := st.FindActiveAssetByBlobSHA(ctx, sha)
		if err != nil || !found {
			continue
		}
		if _, dup := seenAssets[asset.ID]; dup {
			continue
		}
		seenAssets[asset.ID] = struct{}{}
		if err := st.UpsertCollectionItem(ctx, domain.CollectionItem{CollectionID: colID, AssetID: asset.ID}); err == nil {
			assigned++
		}
	}
	return assigned
}

func mapImportError(err error) error {
	if err == nil {
		return nil
	}
	if _, ok := domain.AsAPIError(err); ok {
		return err
	}
	if os.IsNotExist(err) {
		return domain.NewError(domain.ErrNotFound, "import path not found")
	}
	if os.IsPermission(err) {
		return domain.NewError(domain.ErrPathDenied, "import path is not accessible")
	}
	return domain.NewError(domain.ErrInvalidArgument, SanitizeString(err.Error()))
}

func sanitizeExtraImportTags(raw []string) []string {
	out := make([]string, 0, len(raw))
	for _, t := range raw {
		if trimmed := strings.TrimSpace(t); trimmed != "" {
			out = append(out, trimmed)
		}
	}
	return out
}

func sortedMapKeys(m map[string]struct{}, limit int) []string {
	if len(m) == 0 {
		return []string{}
	}
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	if limit > 0 && len(keys) > limit {
		keys = keys[:limit]
	}
	return keys
}

var protectedSystemPrefixes = []string{
	"/etc",
	"/private/etc",
	"/system",
	"/proc",
	"/sys",
	"/dev",
	"/root",
	"/sbin",
	"/bin",
	"/usr/sbin",
	"/var/root",
	"/private/var/root",
	"/var/db",
	"/private/var/db",
	"/library/keychains",
	"c:/windows",
	"c:/program files",
	"c:/programdata",
}

func isSensitiveImportPath(raw string) bool {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return false
	}
	if phash.IsSensitivePath(trimmed) {
		return true
	}
	norm := strings.ToLower(strings.ReplaceAll(trimmed, "\\", "/"))
	if norm == "/" {
		return true
	}
	cleanNorm := strings.TrimRight(norm, "/")
	if cleanNorm == "" {
		return true
	}
	for _, prefix := range protectedSystemPrefixes {
		if cleanNorm == prefix || strings.HasPrefix(cleanNorm, prefix+"/") {
			return true
		}
	}
	for _, seg := range strings.Split(cleanNorm, "/") {
		if seg == "" {
			continue
		}
		switch seg {
		case ".ssh", ".aws", ".gnupg", ".kube", ".docker", ".netrc", ".npmrc", ".pypirc", "keychains", ".env":
			return true
		}
		if strings.HasPrefix(seg, ".env.") {
			return true
		}
	}
	return false
}

func hasTraversalSegment(raw string) bool {
	norm := strings.ReplaceAll(strings.TrimSpace(raw), "\\", "/")
	for _, seg := range strings.Split(norm, "/") {
		if seg == ".." {
			return true
		}
	}
	return false
}

func validateImportLocalPath(rawPath, source string) (string, error) {
	trimmed := strings.TrimSpace(rawPath)
	if trimmed == "" {
		return "", domain.NewError(domain.ErrInvalidArgument, "import path is required")
	}
	if strings.ContainsRune(trimmed, '\x00') {
		return "", domain.NewError(domain.ErrPathDenied, "invalid import path")
	}
	if hasTraversalSegment(trimmed) {
		return "", domain.NewError(domain.ErrPathDenied, "path traversal ('..') is not allowed")
	}
	if isSensitiveImportPath(trimmed) {
		return "", domain.NewError(domain.ErrPathDenied, "sensitive or protected system path is denied")
	}

	expanded := trimmed
	if expanded == "~" || strings.HasPrefix(expanded, "~/") || strings.HasPrefix(expanded, `~\`) {
		home, err := os.UserHomeDir()
		if err != nil || strings.TrimSpace(home) == "" {
			return "", domain.NewError(domain.ErrPathDenied, "home directory cannot be resolved")
		}
		if expanded == "~" {
			expanded = home
		} else {
			expanded = filepath.Join(home, expanded[2:])
		}
	}

	absPath, err := filepath.Abs(expanded)
	if err != nil {
		return "", domain.NewError(domain.ErrPathDenied, "import path cannot be resolved")
	}
	absPath = filepath.Clean(absPath)
	if absPath == filepath.Dir(absPath) || isSensitiveImportPath(absPath) {
		return "", domain.NewError(domain.ErrPathDenied, "sensitive or protected system path is denied")
	}

	if _, err := os.Stat(absPath); err != nil {
		if os.IsNotExist(err) {
			return "", domain.NewError(domain.ErrNotFound, "import path not found")
		}
		if os.IsPermission(err) {
			return "", domain.NewError(domain.ErrPathDenied, "import path is not accessible")
		}
		return "", domain.NewError(domain.ErrPathDenied, "import path cannot be accessed")
	}

	realPath, err := filepath.EvalSymlinks(absPath)
	if err != nil {
		return "", domain.NewError(domain.ErrPathDenied, "import path symlink cannot be resolved")
	}
	realPath = filepath.Clean(realPath)
	if realPath == filepath.Dir(realPath) || isSensitiveImportPath(realPath) {
		return "", domain.NewError(domain.ErrPathDenied, "resolved sensitive or protected system path is denied")
	}

	realInfo, err := os.Stat(realPath)
	if err != nil {
		return "", domain.NewError(domain.ErrPathDenied, "import path cannot be inspected")
	}

	switch source {
	case "bookmarks":
		if realInfo.IsDir() {
			return "", domain.NewError(domain.ErrInvalidArgument, "bookmarks import requires an HTML file path")
		}
		if realInfo.Size() > maxBookmarkFileBytes {
			return "", domain.NewError(domain.ErrPayloadTooLarge, "bookmarks file exceeds maximum supported size")
		}
	case "eagle":
		if !realInfo.IsDir() {
			return "", domain.NewError(domain.ErrInvalidArgument, "eagle import requires a .library directory")
		}
		imagesDir := filepath.Join(realPath, "images")
		imgInfo, err := os.Stat(imagesDir)
		if err != nil || !imgInfo.IsDir() {
			return "", domain.NewError(domain.ErrInvalidArgument, "eagle library must contain an images/ directory")
		}
		if realImages, sErr := filepath.EvalSymlinks(imagesDir); sErr != nil || isSensitiveImportPath(realImages) {
			return "", domain.NewError(domain.ErrPathDenied, "eagle images directory is denied")
		}
	default:
		if !realInfo.IsDir() {
			return "", domain.NewError(domain.ErrInvalidArgument, "import path must be an existing directory")
		}
	}

	return realPath, nil
}

// --- Read-only dry-run & metadata scanner (mirrors internal/importer rules) ---

var (
	importInlineTagRe = regexp.MustCompile(`(?:^|\s)#([\p{L}\p{N}_/-]{1,48})`)
	importBmFolderRe  = regexp.MustCompile(`(?i)<h3[^>]*>(.*?)</h3>`)
	importBmLinkRe    = regexp.MustCompile(`(?i)<a\s+[^>]*href=["']([^"']+)["'][^>]*>(.*?)</a>`)
)

func (s *importScanSummary) recordCandidate(
	ctx context.Context,
	st *store.Store,
	shaHex string,
	title, kind, folder string,
	rawTags []string,
) {
	s.Scanned++
	isDup := false
	if shaHex != "" {
		if _, seen := s.seenSHAs[shaHex]; seen {
			isDup = true
		} else {
			s.seenSHAs[shaHex] = struct{}{}
			s.CandidateSHAs = append(s.CandidateSHAs, shaHex)
			if st != nil {
				if _, found, err := st.FindActiveAssetByBlobSHA(ctx, shaHex); err == nil && found {
					isDup = true
				}
			}
		}
	}
	if isDup {
		s.Deduplicated++
	} else {
		s.EstimatedNew++
	}
	if folder != "" {
		s.Folders[folder] = struct{}{}
	}
	normalizedTags := make([]string, 0, len(rawTags))
	seenItemTag := map[string]struct{}{}
	for _, rt := range rawTags {
		if t, err := domain.ParseTag(rt); err == nil {
			k := t.Key()
			s.Tags[k] = struct{}{}
			if _, ok := seenItemTag[k]; !ok && len(normalizedTags) < 6 {
				seenItemTag[k] = struct{}{}
				normalizedTags = append(normalizedTags, k)
			}
		}
	}
	cleanTitle := strings.TrimSpace(title)
	if cleanTitle == "" {
		cleanTitle = "Untitled"
	}
	if len(s.Samples) < maxImportSampleItems {
		s.Samples = append(s.Samples, vaultImportSampleItem{
			Title:     cleanTitle,
			Kind:      kind,
			Folder:    folder,
			Tags:      normalizedTags,
			Duplicate: isDup,
		})
		s.SampleTitles = append(s.SampleTitles, cleanTitle)
	}
}

func scanImportSource(ctx context.Context, st *store.Store, source, realPath string, opts importer.Options) (*importScanSummary, error) {
	switch source {
	case "eagle":
		return scanEaglePreview(ctx, st, realPath, opts)
	case "obsidian":
		return scanObsidianPreview(ctx, st, realPath, opts)
	case "bookmarks":
		return scanBookmarksPreview(ctx, st, realPath, opts)
	case "dir":
		return scanDirPreview(ctx, st, realPath, opts)
	default:
		return nil, domain.NewError(domain.ErrInvalidArgument, "unsupported import source")
	}
}

type previewEagleFolder struct {
	ID       string               `json:"id"`
	Name     string               `json:"name"`
	Children []previewEagleFolder `json:"children"`
}

func collectPreviewEagleFolders(folders []previewEagleFolder, out map[string]string) {
	for _, f := range folders {
		if f.ID != "" && f.Name != "" {
			out[f.ID] = f.Name
		}
		if len(f.Children) > 0 {
			collectPreviewEagleFolders(f.Children, out)
		}
	}
}

func findPreviewEagleMediaFile(infoDir, name, ext string) string {
	ext = strings.TrimPrefix(strings.ToLower(strings.TrimSpace(ext)), ".")
	if name != "" && ext != "" {
		candidate := filepath.Join(infoDir, name+"."+ext)
		if st, err := os.Stat(candidate); err == nil && !st.IsDir() {
			return candidate
		}
	}
	entries, err := os.ReadDir(infoDir)
	if err != nil {
		return ""
	}
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		n := e.Name()
		low := strings.ToLower(n)
		if low == "metadata.json" || strings.HasSuffix(low, "_thumbnail.png") || strings.HasSuffix(low, "_thumbnail.jpg") || strings.HasPrefix(low, ".") {
			continue
		}
		return filepath.Join(infoDir, n)
	}
	return ""
}

func scanEaglePreview(ctx context.Context, st *store.Store, libraryDir string, opts importer.Options) (*importScanSummary, error) {
	sum := newImportScanSummary()
	imagesRoot := filepath.Join(libraryDir, "images")
	folderNames := map[string]string{}
	if rawLib, err := os.ReadFile(filepath.Join(libraryDir, "metadata.json")); err == nil {
		var libMeta struct {
			Folders []previewEagleFolder `json:"folders"`
		}
		if json.Unmarshal(rawLib, &libMeta) == nil {
			collectPreviewEagleFolders(libMeta.Folders, folderNames)
		}
	}

	entries, err := os.ReadDir(imagesRoot)
	if err != nil {
		return sum, err
	}
	for _, ent := range entries {
		if ctx.Err() != nil {
			return sum, ctx.Err()
		}
		if !ent.IsDir() || !strings.HasSuffix(strings.ToLower(ent.Name()), ".info") {
			continue
		}
		if opts.MaxFiles > 0 && sum.Scanned >= opts.MaxFiles {
			break
		}
		infoDir := filepath.Join(imagesRoot, ent.Name())
		metaRaw, err := os.ReadFile(filepath.Join(infoDir, "metadata.json"))
		if err != nil {
			sum.Skipped++
			continue
		}
		var meta struct {
			Name      string   `json:"name"`
			Ext       string   `json:"ext"`
			Tags      []string `json:"tags"`
			Folders   []string `json:"folders"`
			IsDeleted bool     `json:"isDeleted"`
		}
		if err := json.Unmarshal(metaRaw, &meta); err != nil || meta.IsDeleted {
			sum.Skipped++
			continue
		}
		mediaPath := findPreviewEagleMediaFile(infoDir, meta.Name, meta.Ext)
		if !format.Known(mediaPath) || isSensitiveFileTarget(mediaPath) {
			sum.SkippedTypes.Add(mediaPath)
			sum.Skipped++
			continue
		}
		shaHex, _ := hashFileSHA256(mediaPath)
		rawTags := append([]string{"import:eagle"}, opts.ExtraTags...)
		rawTags = append(rawTags, meta.Tags...)
		primaryFolder := ""
		for _, fid := range meta.Folders {
			if fname := strings.TrimSpace(folderNames[fid]); fname != "" {
				sum.Folders[fname] = struct{}{}
				if primaryFolder == "" {
					primaryFolder = fname
				}
				rawTags = append(rawTags, "folder:"+sanitizeImportTagValue(fname))
			}
		}
		title := strings.TrimSpace(meta.Name)
		if title == "" {
			title = strings.TrimSuffix(filepath.Base(mediaPath), filepath.Ext(mediaPath))
		}
		hint, _ := format.ForName(mediaPath)
		kind := hint.Kind
		sum.recordCandidate(ctx, st, shaHex, title, kind, primaryFolder, rawTags)
	}
	return sum, nil
}

func scanObsidianPreview(ctx context.Context, st *store.Store, vaultDir string, opts importer.Options) (*importScanSummary, error) {
	sum := newImportScanSummary()
	err := filepath.WalkDir(vaultDir, func(path string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil || ctx.Err() != nil {
			return ctx.Err()
		}
		if d.IsDir() {
			name := d.Name()
			if strings.HasPrefix(name, ".") || name == "node_modules" {
				return filepath.SkipDir
			}
			return nil
		}
		ext := strings.ToLower(filepath.Ext(d.Name()))
		hint, _ := format.ForName(d.Name())
		kind := hint.Kind
		if !format.Known(d.Name()) || isSensitiveFileTarget(path) {
			sum.SkippedTypes.Add(d.Name())
			sum.Skipped++
			return nil
		}
		if opts.MaxFiles > 0 && sum.Scanned >= opts.MaxFiles {
			return fs.SkipAll
		}
		tags := append([]string{"import:obsidian"}, opts.ExtraTags...)
		folder := ""
		if rel, rErr := filepath.Rel(vaultDir, filepath.Dir(path)); rErr == nil && rel != "." && rel != "" {
			folder = filepath.Base(rel)
			tags = append(tags, "folder:"+sanitizeImportTagValue(folder))
		}
		var shaHex string
		if ext == ".md" {
			if raw, rErr := os.ReadFile(path); rErr == nil {
				tags = append(tags, extractPreviewMarkdownTags(string(raw))...)
				h := sha256.Sum256(raw)
				shaHex = hex.EncodeToString(h[:])
			}
		} else {
			shaHex, _ = hashFileSHA256(path)
		}
		title := strings.TrimSuffix(d.Name(), filepath.Ext(d.Name()))
		sum.recordCandidate(ctx, st, shaHex, title, kind, folder, tags)
		return nil
	})
	return sum, err
}

func scanBookmarksPreview(ctx context.Context, st *store.Store, htmlPath string, opts importer.Options) (*importScanSummary, error) {
	sum := newImportScanSummary()
	raw, err := os.ReadFile(htmlPath)
	if err != nil {
		return sum, err
	}
	currentFolder := ""
	for _, line := range strings.Split(string(raw), "\n") {
		if ctx.Err() != nil {
			return sum, ctx.Err()
		}
		if m := importBmFolderRe.FindStringSubmatch(line); len(m) == 2 {
			currentFolder = strings.TrimSpace(html.UnescapeString(m[1]))
		}
		m := importBmLinkRe.FindStringSubmatch(line)
		if len(m) != 3 {
			continue
		}
		href := sanitizeImportPublicURL(html.UnescapeString(strings.TrimSpace(m[1])))
		if href == "" {
			sum.Skipped++
			continue
		}
		if opts.MaxFiles > 0 && sum.Scanned >= opts.MaxFiles {
			break
		}
		title := strings.TrimSpace(html.UnescapeString(m[2]))
		if title == "" {
			title = href
		}
		tags := append([]string{"import:bookmarks"}, opts.ExtraTags...)
		if currentFolder != "" {
			tags = append(tags, "folder:"+sanitizeImportTagValue(currentFolder))
		}
		body := fmt.Sprintf("# %s\n\n- Source: %s\n", title, href)
		if currentFolder != "" {
			body += fmt.Sprintf("- Folder: %s\n", currentFolder)
		}
		h := sha256.Sum256([]byte(body))
		sum.recordCandidate(ctx, st, hex.EncodeToString(h[:]), title, "bookmark", currentFolder, tags)
	}
	return sum, nil
}

func scanDirPreview(ctx context.Context, st *store.Store, dirPath string, opts importer.Options) (*importScanSummary, error) {
	sum := newImportScanSummary()
	err := filepath.WalkDir(dirPath, func(path string, d fs.DirEntry, walkErr error) error {
		if walkErr != nil || ctx.Err() != nil {
			return ctx.Err()
		}
		if d.IsDir() {
			if path != dirPath && (!opts.Recursive || strings.HasPrefix(d.Name(), ".") || d.Name() == "node_modules") {
				return filepath.SkipDir
			}
			return nil
		}

		hint, _ := format.ForName(d.Name())
		kind := hint.Kind
		if !format.Known(d.Name()) || isSensitiveFileTarget(path) {
			sum.SkippedTypes.Add(d.Name())
			sum.Skipped++
			return nil
		}
		if opts.MaxFiles > 0 && sum.Scanned >= opts.MaxFiles {
			return fs.SkipAll
		}
		folder := ""
		if rel, rErr := filepath.Rel(dirPath, filepath.Dir(path)); rErr == nil && rel != "." && rel != "" {
			folder = filepath.Base(rel)
		}
		shaHex, _ := hashFileSHA256(path)
		tags := append([]string{"import:folder"}, opts.ExtraTags...)
		title := strings.TrimSuffix(d.Name(), filepath.Ext(d.Name()))
		sum.recordCandidate(ctx, st, shaHex, title, kind, folder, tags)
		return nil
	})
	return sum, err
}

func isSensitiveFileTarget(path string) bool {
	if isSensitiveImportPath(path) {
		return true
	}
	if realTarget, err := filepath.EvalSymlinks(path); err == nil {
		return isSensitiveImportPath(realTarget)
	}
	return false
}

func hashFileSHA256(path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

func sanitizeImportPublicURL(raw string) string {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Host == "" {
		return ""
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return ""
	}
	return u.String()
}

func sanitizeImportTagValue(raw string) string {
	s := strings.TrimSpace(raw)
	s = strings.ReplaceAll(s, " ", "-")
	s = strings.ReplaceAll(s, ":", "-")
	return s
}

func extractPreviewMarkdownTags(md string) []string {
	var out []string
	text := strings.ReplaceAll(md, "\r\n", "\n")
	if strings.HasPrefix(text, "---\n") {
		if fm, rest, ok := strings.Cut(strings.TrimPrefix(text, "---\n"), "\n---"); ok {
			for _, ln := range strings.Split(fm, "\n") {
				t := strings.TrimSpace(ln)
				if strings.HasPrefix(t, "tags:") {
					val := strings.Trim(strings.TrimSpace(strings.TrimPrefix(t, "tags:")), "[]")
					for _, part := range strings.Split(val, ",") {
						if p := strings.Trim(strings.TrimSpace(part), `"'`); p != "" {
							out = append(out, p)
						}
					}
				} else if strings.HasPrefix(t, "- ") {
					if p := strings.Trim(strings.TrimSpace(strings.TrimPrefix(t, "- ")), `"'`); p != "" && !strings.Contains(p, " ") {
						out = append(out, p)
					}
				}
			}
			text = rest
		}
	}
	for _, m := range importInlineTagRe.FindAllStringSubmatch(text, 20) {
		if len(m) == 2 {
			out = append(out, m[1])
		}
	}
	return out
}
