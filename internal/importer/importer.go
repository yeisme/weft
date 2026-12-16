// Package importer implements lossless local migration importers for Eagle
// (.library), Obsidian Markdown vaults, Netscape/Chrome/Raindrop HTML
// bookmarks, and recursive local directories with dry-run previews and SHA-256
// deduplication.
package importer

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"html"
	"io/fs"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/ingest"
)

// Options controls importer behavior across all supported sources.
type Options struct {
	DryRun    bool
	Recursive bool
	ExtraTags []string
	Stage     domain.AssetStage
	MaxFiles  int
}

// Report summarizes an import run without exposing host-absolute secrets.
type Report struct {
	Source       string   `json:"source"`
	DryRun       bool     `json:"dry_run"`
	Scanned      int      `json:"scanned"`
	Imported     int      `json:"imported"`
	Deduplicated int      `json:"deduplicated"`
	Skipped      int      `json:"skipped"`
	Errors       []string `json:"errors,omitempty"`
}

var supportedMediaExts = map[string]bool{
	".png": true, ".jpg": true, ".jpeg": true, ".webp": true, ".gif": true, ".svg": true,
	".md": true, ".txt": true, ".pdf": true,
	".mp3": true, ".wav": true, ".flac": true, ".m4a": true, ".ogg": true,
	".mp4": true, ".webm": true, ".mov": true,
	".html": true, ".htm": true, ".json": true, ".css": true, ".js": true, ".ts": true, ".tsx": true, ".go": true,
}

func defaultStage(s domain.AssetStage) domain.AssetStage {
	if s.Valid() {
		return s
	}
	return domain.StageSpark
}

func parseTags(raw ...string) []domain.AssetTag {
	seen := map[string]bool{}
	var out []domain.AssetTag
	for _, r := range raw {
		if t, err := domain.ParseTag(r); err == nil {
			k := t.Key()
			if !seen[k] {
				seen[k] = true
				out = append(out, t)
			}
		}
	}
	return out
}

// ImportEagle imports an Eagle `.library` directory, preserving item titles,
// tags, folder names, star ratings, source URLs, and annotations.
func ImportEagle(ctx context.Context, svc *ingest.Service, libraryDir string, opts Options) (Report, error) {
	rep := Report{Source: "eagle", DryRun: opts.DryRun}
	imagesRoot := filepath.Join(libraryDir, "images")
	if info, err := os.Stat(imagesRoot); err != nil || !info.IsDir() {
		return rep, fmt.Errorf("eagle library images directory not found: %s", imagesRoot)
	}

	// Build folder ID -> name map from library metadata.json if present.
	folderNames := map[string]string{}
	if rawLib, err := os.ReadFile(filepath.Join(libraryDir, "metadata.json")); err == nil {
		var libMeta struct {
			Folders []eagleFolder `json:"folders"`
		}
		if json.Unmarshal(rawLib, &libMeta) == nil {
			collectEagleFolders(libMeta.Folders, folderNames)
		}
	}

	entries, err := os.ReadDir(imagesRoot)
	if err != nil {
		return rep, err
	}
	stage := defaultStage(opts.Stage)

	for _, ent := range entries {
		if ctx.Err() != nil {
			return rep, ctx.Err()
		}
		if !ent.IsDir() || !strings.HasSuffix(strings.ToLower(ent.Name()), ".info") {
			continue
		}
		if opts.MaxFiles > 0 && rep.Scanned >= opts.MaxFiles {
			break
		}
		infoDir := filepath.Join(imagesRoot, ent.Name())
		metaRaw, err := os.ReadFile(filepath.Join(infoDir, "metadata.json"))
		if err != nil {
			rep.Skipped++
			continue
		}
		var meta struct {
			ID         string   `json:"id"`
			Name       string   `json:"name"`
			Ext        string   `json:"ext"`
			Tags       []string `json:"tags"`
			Folders    []string `json:"folders"`
			URL        string   `json:"url"`
			Annotation string   `json:"annotation"`
			Star       int      `json:"star"`
			IsDeleted  bool     `json:"isDeleted"`
		}
		if err := json.Unmarshal(metaRaw, &meta); err != nil || meta.IsDeleted {
			rep.Skipped++
			continue
		}
		mediaPath := findEagleMediaFile(infoDir, meta.Name, meta.Ext)
		if mediaPath == "" {
			rep.Skipped++
			continue
		}
		rep.Scanned++
		if opts.DryRun {
			rep.Imported++
			continue
		}

		rawTags := append([]string{"import:eagle"}, opts.ExtraTags...)
		rawTags = append(rawTags, meta.Tags...)
		for _, fid := range meta.Folders {
			if fname := strings.TrimSpace(folderNames[fid]); fname != "" {
				rawTags = append(rawTags, "folder:"+sanitizeTagValue(fname))
			}
		}

		f, err := os.Open(mediaPath)
		if err != nil {
			rep.Errors = append(rep.Errors, fmt.Sprintf("%s: %v", filepath.Base(mediaPath), err))
			continue
		}
		rating := meta.Star
		if rating < 0 {
			rating = 0
		}
		if rating > 5 {
			rating = 5
		}
		_, dedupe, ingErr := svc.IngestAsset(ctx, kernel.IngestAssetInput{
			FilenameHint: filepath.Base(mediaPath),
			Reader:       f,
			Title:        strings.TrimSpace(meta.Name),
			Note:         strings.TrimSpace(meta.Annotation),
			Stage:        stage,
			Rating:       rating,
			SourceType:   domain.SourceLocal,
			SourceURL:    sanitizePublicURL(meta.URL),
			SourceLabel:  "eagle",
			Tags:         parseTags(rawTags...),
		})
		f.Close()
		if ingErr != nil {
			rep.Errors = append(rep.Errors, fmt.Sprintf("%s: %v", meta.Name, ingErr))
			continue
		}
		if dedupe {
			rep.Deduplicated++
		} else {
			rep.Imported++
		}
	}
	return rep, nil
}

type eagleFolder struct {
	ID       string        `json:"id"`
	Name     string        `json:"name"`
	Children []eagleFolder `json:"children"`
}

func collectEagleFolders(folders []eagleFolder, out map[string]string) {
	for _, f := range folders {
		if f.ID != "" && f.Name != "" {
			out[f.ID] = f.Name
		}
		if len(f.Children) > 0 {
			collectEagleFolders(f.Children, out)
		}
	}
}

func findEagleMediaFile(infoDir, name, ext string) string {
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

var (
	inlineTagRe = regexp.MustCompile(`(?:^|\s)#([\p{L}\p{N}_/-]{1,48})`)
	bmFolderRe  = regexp.MustCompile(`(?i)<h3[^>]*>(.*?)</h3>`)
	bmLinkRe    = regexp.MustCompile(`(?i)<a\s+[^>]*href=["']([^"']+)["'][^>]*>(.*?)</a>`)
)

// ImportObsidian imports Markdown notes (with YAML frontmatter & inline tags)
// and supported visual attachments from an Obsidian vault directory.
func ImportObsidian(ctx context.Context, svc *ingest.Service, vaultDir string, opts Options) (Report, error) {
	rep := Report{Source: "obsidian", DryRun: opts.DryRun}
	if info, err := os.Stat(vaultDir); err != nil || !info.IsDir() {
		return rep, fmt.Errorf("obsidian vault directory not found: %s", vaultDir)
	}
	stage := defaultStage(opts.Stage)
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
		if !supportedMediaExts[ext] {
			rep.Skipped++
			return nil
		}
		if opts.MaxFiles > 0 && rep.Scanned >= opts.MaxFiles {
			return fs.SkipAll
		}
		rep.Scanned++
		if opts.DryRun {
			rep.Imported++
			return nil
		}
		raw, err := os.ReadFile(path)
		if err != nil {
			rep.Errors = append(rep.Errors, fmt.Sprintf("%s: %v", d.Name(), err))
			return nil
		}
		tags := append([]string{"import:obsidian"}, opts.ExtraTags...)
		relDir := filepath.Dir(path)
		if rel, rErr := filepath.Rel(vaultDir, relDir); rErr == nil && rel != "." && rel != "" {
			tags = append(tags, "folder:"+sanitizeTagValue(filepath.Base(rel)))
		}
		if ext == ".md" {
			tags = append(tags, extractMarkdownTags(string(raw))...)
		}
		title := strings.TrimSuffix(d.Name(), filepath.Ext(d.Name()))
		_, dedupe, ingErr := svc.IngestAsset(ctx, kernel.IngestAssetInput{
			FilenameHint: d.Name(),
			Reader:       bytes.NewReader(raw),
			Title:        title,
			Stage:        stage,
			SourceType:   domain.SourceLocal,
			SourceLabel:  "obsidian",
			Tags:         parseTags(tags...),
		})
		if ingErr != nil {
			rep.Errors = append(rep.Errors, fmt.Sprintf("%s: %v", d.Name(), ingErr))
			return nil
		}
		if dedupe {
			rep.Deduplicated++
		} else {
			rep.Imported++
		}
		return nil
	})
	return rep, err
}

// ImportBookmarks parses Netscape / Chrome / Raindrop HTML bookmark exports
// offline into Vault reference assets preserving titles, URLs, and folders.
func ImportBookmarks(ctx context.Context, svc *ingest.Service, htmlPath string, opts Options) (Report, error) {
	rep := Report{Source: "bookmarks", DryRun: opts.DryRun}
	raw, err := os.ReadFile(htmlPath)
	if err != nil {
		return rep, err
	}
	stage := defaultStage(opts.Stage)
	currentFolder := ""
	for _, line := range strings.Split(string(raw), "\n") {
		if ctx.Err() != nil {
			return rep, ctx.Err()
		}
		if m := bmFolderRe.FindStringSubmatch(line); len(m) == 2 {
			currentFolder = strings.TrimSpace(html.UnescapeString(m[1]))
		}
		m := bmLinkRe.FindStringSubmatch(line)
		if len(m) != 3 {
			continue
		}
		href := sanitizePublicURL(html.UnescapeString(strings.TrimSpace(m[1])))
		if href == "" {
			rep.Skipped++
			continue
		}
		if opts.MaxFiles > 0 && rep.Scanned >= opts.MaxFiles {
			break
		}
		title := strings.TrimSpace(html.UnescapeString(m[2]))
		if title == "" {
			title = href
		}
		rep.Scanned++
		if opts.DryRun {
			rep.Imported++
			continue
		}
		tags := append([]string{"import:bookmarks"}, opts.ExtraTags...)
		if currentFolder != "" {
			tags = append(tags, "folder:"+sanitizeTagValue(currentFolder))
		}
		body := fmt.Sprintf("# %s\n\n- Source: %s\n", title, href)
		if currentFolder != "" {
			body += fmt.Sprintf("- Folder: %s\n", currentFolder)
		}
		_, dedupe, ingErr := svc.IngestAsset(ctx, kernel.IngestAssetInput{
			FilenameHint: "bookmark.md",
			Reader:       strings.NewReader(body),
			Title:        title,
			Summary:      href,
			Stage:        stage,
			SourceType:   domain.SourceWeb,
			SourceURL:    href,
			SourceLabel:  "bookmarks",
			Tags:         parseTags(tags...),
		})
		if ingErr != nil {
			rep.Errors = append(rep.Errors, fmt.Sprintf("%s: %v", title, ingErr))
			continue
		}
		if dedupe {
			rep.Deduplicated++
		} else {
			rep.Imported++
		}
	}
	return rep, nil
}

// ImportDir ingests supported local files from a directory (optionally recursive).
func ImportDir(ctx context.Context, svc *ingest.Service, dirPath string, opts Options) (Report, error) {
	rep := Report{Source: "dir", DryRun: opts.DryRun}
	if info, err := os.Stat(dirPath); err != nil || !info.IsDir() {
		return rep, fmt.Errorf("directory not found: %s", dirPath)
	}
	stage := defaultStage(opts.Stage)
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
		ext := strings.ToLower(filepath.Ext(d.Name()))
		if !supportedMediaExts[ext] {
			rep.Skipped++
			return nil
		}
		if opts.MaxFiles > 0 && rep.Scanned >= opts.MaxFiles {
			return fs.SkipAll
		}
		rep.Scanned++
		if opts.DryRun {
			rep.Imported++
			return nil
		}
		f, err := os.Open(path)
		if err != nil {
			rep.Errors = append(rep.Errors, fmt.Sprintf("%s: %v", d.Name(), err))
			return nil
		}
		tags := append([]string{"import:folder"}, opts.ExtraTags...)
		_, dedupe, ingErr := svc.IngestAsset(ctx, kernel.IngestAssetInput{
			FilenameHint: d.Name(),
			Reader:       f,
			Title:        strings.TrimSuffix(d.Name(), filepath.Ext(d.Name())),
			Stage:        stage,
			SourceType:   domain.SourceLocal,
			SourceLabel:  "folder",
			Tags:         parseTags(tags...),
		})
		f.Close()
		if ingErr != nil {
			rep.Errors = append(rep.Errors, fmt.Sprintf("%s: %v", d.Name(), ingErr))
			return nil
		}
		if dedupe {
			rep.Deduplicated++
		} else {
			rep.Imported++
		}
		return nil
	})
	return rep, err
}

func sanitizePublicURL(raw string) string {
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

func sanitizeTagValue(raw string) string {
	s := strings.TrimSpace(raw)
	s = strings.ReplaceAll(s, " ", "-")
	s = strings.ReplaceAll(s, ":", "-")
	return s
}

func extractMarkdownTags(md string) []string {
	var out []string
	text := strings.ReplaceAll(md, "\r\n", "\n")
	if strings.HasPrefix(text, "---\n") {
		if fm, rest, ok := strings.Cut(strings.TrimPrefix(text, "---\n"), "\n---"); ok {
			for _, ln := range strings.Split(fm, "\n") {
				t := strings.TrimSpace(ln)
				if strings.HasPrefix(t, "tags:") {
					val := strings.TrimSpace(strings.TrimPrefix(t, "tags:"))
					val = strings.Trim(val, "[]")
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
	for _, m := range inlineTagRe.FindAllStringSubmatch(text, 20) {
		if len(m) == 2 {
			out = append(out, m[1])
		}
	}
	return out
}
