package kernel

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"github.com/yeisme/promptrepo"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/fsx"
	"github.com/yeisme/weft/pkg/apitypes"
)

// ForkSolution copies a registered template, rebases its package-relative metadata,
// then publishes the new solution and rebuilds the destination catalog.
func (s *CoreService) ForkSolution(ctx context.Context, src domain.SolutionKey, req apitypes.ForkSolutionRequest) (apitypes.ForkSolutionResponse, error) {
	var out apitypes.ForkSolutionResponse
	if e := s.requireWritable(); e != nil {
		return out, e
	}
	dst := domain.SolutionKey{Repo: req.TargetRepoID, Package: req.NewPackage, ID: req.NewID}
	if dst.Repo == "" {
		dst.Repo = src.Repo
	}
	if dst.Package == "" {
		dst.Package = src.Package
	}
	for _, id := range []string{src.Repo, src.Package, src.ID, dst.Repo, dst.Package, dst.ID} {
		if !safeSolIdentRe.MatchString(id) || strings.Contains(id, "..") || len(id) > 128 {
			return out, domain.NewError(domain.ErrInvalidArgument, "invalid solution or repository identifier")
		}
	}
	if err := domain.ValidatePublicData(req.Title); err != nil {
		return out, err
	}
	// Acquire both locks in a stable order for simultaneous cross-repo forks.
	first, second := src.Repo, dst.Repo
	if first > second {
		first, second = second, first
	}
	unlock := s.lockRepoOp(first)
	defer unlock()
	if second != first {
		release := s.lockRepoOp(second)
		defer release()
	}
	from, e := s.store.Get(src.Repo)
	if e != nil {
		return out, e
	}
	to, e := s.store.Get(dst.Repo)
	if e != nil {
		return out, e
	}
	srcRel := "solutions/" + src.Package + "/" + src.ID
	dstRel := "solutions/" + dst.Package + "/" + dst.ID
	srcPath, e := fsx.ResolveInRoot(from.RootPath, srcRel)
	if e != nil {
		return out, e
	}
	if srcPath != filepath.Join(from.RootPath, filepath.FromSlash(srcRel)) {
		return out, domain.NewError(domain.ErrPathDenied, "source solution directory is a symlink")
	}
	source, e := os.OpenRoot(srcPath)
	if e != nil {
		return out, domain.NewError(domain.ErrNotFound, "source solution not found")
	}
	defer source.Close()
	dest, e := fsx.ResolveInRoot(to.RootPath, dstRel)
	if e != nil {
		return out, e
	}
	if dest != filepath.Join(to.RootPath, filepath.FromSlash(dstRel)) {
		return out, domain.NewError(domain.ErrPathDenied, "destination solution directory is a symlink")
	}
	if _, e = os.Lstat(dest); e == nil {
		return out, domain.NewError(domain.ErrSolutionExists, "destination solution exists")
	} else if !errors.Is(e, fs.ErrNotExist) {
		return out, e
	}
	if _, e = fsx.ResolveInRoot(to.RootPath, "catalog.json"); e != nil {
		return out, e
	}
	tmp, e := os.MkdirTemp(to.RootPath, ".weft-fork-")
	if e != nil {
		return out, e
	}
	defer os.RemoveAll(tmp)
	var version string
	e = fs.WalkDir(source.FS(), ".", func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if path == "." {
			return nil
		}
		top, _, _ := strings.Cut(path, "/")
		switch top {
		case "solution.json", "prompts", "docs", "contracts", "fixtures", "tutorials":
		default:
			if d.IsDir() {
				return fs.SkipDir
			}
			return nil
		}
		if d.Type()&os.ModeSymlink != 0 {
			return domain.NewError(domain.ErrPathDenied, "symlink inside a solution is not portable")
		}
		target := filepath.Join(tmp, filepath.FromSlash(path))
		if d.IsDir() {
			return os.Mkdir(target, 0755)
		}
		if !d.Type().IsRegular() {
			return domain.NewError(domain.ErrPathDenied, "unsupported solution entry")
		}
		f, e := source.Open(path)
		if e != nil {
			return e
		}
		defer f.Close()
		if filepath.Ext(path) != ".json" || top == "docs" || top == "prompts" {
			out, e := os.OpenFile(target, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0644)
			if e != nil {
				return e
			}
			_, e = io.Copy(out, f)
			ce := out.Close()
			if e != nil {
				return e
			}
			return ce
		}
		var metadata any
		dec := json.NewDecoder(f)
		dec.UseNumber()
		if e = dec.Decode(&metadata); e != nil {
			return domain.NewError(domain.ErrInvalidArgument, "invalid solution metadata")
		}
		metadata = rebaseMetadata(metadata, src, dst)
		if m, ok := metadata.(map[string]any); ok && top == "contracts" {
			raw, err := json.Marshal(m)
			if err != nil {
				return err
			}
			switch m["schema_version"] {
			case promptrepo.TemplateContractSchemaVersion:
				var doc promptrepo.TemplateContractDocument
				if err = json.Unmarshal(raw, &doc); err != nil {
					return err
				}
				m["digest"], err = promptrepo.CanonicalTemplateContractDigest(doc)
			case promptrepo.TemplateDocumentSchemaVersion:
				var doc promptrepo.TemplateDocumentDescriptor
				if err = json.Unmarshal(raw, &doc); err != nil {
					return err
				}
				m["digest"], err = promptrepo.CanonicalTemplateDocumentDescriptorDigest(doc)
			}
			if err != nil {
				return err
			}
		}
		if path == "solution.json" {
			m, ok := metadata.(map[string]any)
			if !ok {
				return domain.NewError(domain.ErrInvalidArgument, "invalid source solution")
			}
			templates, ok := m["templates"].([]any)
			if !ok || len(templates) == 0 {
				return domain.NewError(domain.ErrInvalidArgument, "source solution has no templates")
			}
			for _, entry := range templates {
				variant, _ := entry.(map[string]any)
				path, _ := variant["path"].(string)
				rel, ok := strings.CutPrefix(path, dstRel+"/")
				if !ok || !fs.ValidPath(rel) || strings.Contains(rel, "\\") {
					return domain.NewError(domain.ErrPathDenied, "template path outside fork")
				}
				info, err := source.Stat(rel)
				if err != nil || !info.Mode().IsRegular() {
					return domain.NewError(domain.ErrInvalidArgument, "source template is missing")
				}
			}
			m["id"] = dst.ID
			m["package_id"] = dst.Package
			version, _ = m["version"].(string)
			if req.Title != "" {
				locales, _ := m["locales"].(map[string]any)
				if locales == nil {
					locales = map[string]any{}
					m["locales"] = locales
				}
				locale, _ := locales["en"].(map[string]any)
				if locale == nil {
					locale = map[string]any{}
					locales["en"] = locale
				}
				locale["title"] = req.Title
			}
		}
		var b bytes.Buffer
		enc := json.NewEncoder(&b)
		enc.SetEscapeHTML(false)
		enc.SetIndent("", "  ")
		if e = enc.Encode(metadata); e != nil {
			return e
		}
		return os.WriteFile(target, b.Bytes(), 0644)
	})
	if e != nil {
		return out, e
	}
	if !safeSolIdentRe.MatchString(version) {
		return out, domain.NewError(domain.ErrInvalidArgument, "source solution version unavailable")
	}
	if e = os.MkdirAll(filepath.Dir(dest), 0755); e != nil {
		return out, e
	}
	if e = os.Rename(tmp, dest); e != nil {
		return out, e
	}
	if _, e = s.reg.BuildCatalog(ctx, to.RootPath); e != nil {
		if cleanup := os.RemoveAll(dest); cleanup != nil {
			return out, domain.WrapError(domain.ErrInternal, "failed to roll back incomplete solution fork", cleanup)
		}
		return out, e
	}
	return apitypes.ForkSolutionResponse{RepoID: dst.Repo, Package: dst.Package, ID: dst.ID, SolutionRef: dst.Ref(version), Message: "Solution forked"}, nil
}

func rebaseMetadata(v any, src, dst domain.SolutionKey) any {
	switch x := v.(type) {
	case map[string]any:
		for k, child := range x {
			switch {
			case k == "solution_id" && child == src.ID:
				x[k] = dst.ID
			case k == "package_id" && child == src.Package:
				x[k] = dst.Package
			default:
				x[k] = rebaseMetadata(child, src, dst)
			}
		}
	case []any:
		for i := range x {
			x[i] = rebaseMetadata(x[i], src, dst)
		}
	case string:
		old := "solutions/" + src.Package + "/" + src.ID + "/"
		if suffix, ok := strings.CutPrefix(x, old); ok {
			return "solutions/" + dst.Package + "/" + dst.ID + "/" + suffix
		}
		if suffix, ok := strings.CutPrefix(x, src.Ref("")+"@"); ok {
			return dst.Ref(suffix)
		}
	}
	return v
}
