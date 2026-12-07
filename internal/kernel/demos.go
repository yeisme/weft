package kernel

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"os"
	"path"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

type RepoDemo struct {
	domain.TemplateDemo
	Name      string `json:"name"`
	File      string `json:"file"`
	MediaFile string `json:"media_file"`
}

func (s *CoreService) demoRoot(key domain.SolutionKey) (*os.Root, error) {
	for _, p := range []string{key.Repo, key.Package, key.ID} {
		if !safeSolIdentRe.MatchString(p) || p == ".." {
			return nil, domain.NewError(domain.ErrInvalidArgument, "invalid template identifier")
		}
	}
	rec, e := s.store.Get(key.Repo)
	if e != nil {
		return nil, e
	}
	root, e := os.OpenRoot(rec.RootPath)
	if e != nil {
		return nil, e
	}
	defer root.Close()
	for _, rel := range []string{"solutions", path.Join("solutions", key.Package), path.Join("solutions", key.Package, key.ID)} {
		info, e := root.Lstat(rel)
		if e != nil {
			return nil, e
		}
		if !info.IsDir() {
			return nil, domain.NewError(domain.ErrPathDenied, "invalid solution directory")
		}
	}
	return root.OpenRoot(path.Join("solutions", key.Package, key.ID))
}

// Each manifest names its media file relative to the manifest directory. An opened
// directory root confines symlink resolution and remains valid across renames.
func (s *CoreService) RepoDemos(ctx context.Context, key domain.SolutionKey) ([]RepoDemo, error) {
	root, e := s.demoRoot(key)
	if errors.Is(e, fs.ErrNotExist) {
		return nil, nil
	}
	if e != nil {
		return nil, e
	}
	defer root.Close()
	var out []RepoDemo
	for _, dir := range []string{"demos", "examples"} {
		info, err := root.Lstat(dir)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil {
			return nil, err
		}
		if !info.IsDir() {
			continue
		}
		sub, e := root.OpenRoot(dir)
		if errors.Is(e, fs.ErrNotExist) {
			continue
		}
		if e != nil {
			return nil, e
		}
		e = fs.WalkDir(sub.FS(), ".", func(p string, entry fs.DirEntry, e error) error {
			if e != nil {
				return e
			}
			if err := ctx.Err(); err != nil {
				return err
			}
			if !entry.Type().IsRegular() || path.Base(p) != "demo.json" {
				return nil
			}
			f, e := sub.Open(p)
			if e != nil {
				return e
			}
			defer f.Close()
			b, e := io.ReadAll(io.LimitReader(f, 1<<20))
			if e != nil {
				return e
			}
			var items []RepoDemo
			if json.Unmarshal(b, &items) != nil {
				var item RepoDemo
				if e = json.Unmarshal(b, &item); e != nil {
					return domain.NewError(domain.ErrInvalidArgument, "invalid demo manifest")
				}
				items = []RepoDemo{item}
			}
			for _, it := range items {
				if it.File == "" {
					it.File = it.MediaFile
				}
				if it.File == "" {
					it.File = it.Name
				}
				if !fs.ValidPath(it.File) || strings.ContainsAny(it.File, "\\:") || it.File == "." {
					continue
				}
				if it.Name == "" {
					it.Name = path.Base(it.File)
				}
				if strings.ContainsAny(it.Name, "/\\:") || it.Name == ".." || it.Name == "." {
					continue
				}
				it.File = path.Join(dir, path.Dir(p), it.File)
				it.RepoID = key.Repo
				it.Package = key.Package
				it.SolutionID = key.ID
				it.ID = "repo:" + key.Repo + "/" + key.Package + "/" + key.ID + "/" + it.Name
				if it.Title == "" {
					it.Title = it.Name
				}
				if it.Role == "" {
					it.Role = "main"
				}
				if it.VariablesJSON == nil {
					it.VariablesJSON = map[string]any{}
				}
				if domain.ValidatePublicData(it) == nil {
					out = append(out, it)
				}
			}
			return nil
		})
		sub.Close()
		if e != nil {
			return nil, e
		}
	}
	return out, nil
}

func (s *CoreService) OpenDemo(key domain.SolutionKey, d RepoDemo) (*os.File, error) {
	root, e := s.demoRoot(key)
	if e != nil {
		return nil, e
	}
	defer root.Close()
	folder, file, _ := strings.Cut(d.File, "/")
	if folder != "demos" && folder != "examples" {
		return nil, fs.ErrPermission
	}
	sub, e := root.OpenRoot(folder)
	if e != nil {
		return nil, e
	}
	defer sub.Close()
	info, e := sub.Stat(file)
	if e != nil {
		return nil, e
	}
	if !info.Mode().IsRegular() {
		return nil, fs.ErrPermission
	}
	return sub.Open(file)
}
