package pack

import (
	"context"
	"reflect"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
)

// A drama pack includes demos of the exact templates used by its cards. All
// dependencies of a preset must pass the same privacy filter as ordinary assets.
func (p *Packer) exportDemos(ctx context.Context, opts ExportOptions, assets []domain.Asset) ([]domain.TemplateDemo, []domain.Asset, error) {
	refs := map[string]bool{}
	if opts.Project != nil {
		for _, it := range opts.Project.Items {
			ref, _, _ := strings.Cut(it.SolutionRef, "@")
			refs[ref] = true
		}
	}
	ds, e := p.store.ListDemos(ctx, "", "", "")
	if e != nil {
		return nil, nil, e
	}
	have := map[string]bool{}
	for _, a := range assets {
		have[a.ID] = true
	}
	var out []domain.TemplateDemo
	for _, d := range ds {
		if opts.Project != nil && !refs[(domain.SolutionKey{Repo: d.RepoID, Package: d.Package, ID: d.SolutionID}).Ref("")] {
			continue
		}
		var deps []domain.Asset
		eligible := true
		for _, id := range []string{d.MediaAssetID, d.CompareAssetID, d.PosterAssetID} {
			if id == "" || have[id] {
				continue
			}
			if opts.Project == nil {
				eligible = false
				break
			}
			a, e := p.store.GetAsset(ctx, id)
			if e != nil || !isExportEligible(a, opts.IncludePrivate) {
				eligible = false
				break
			}
			deps = append(deps, a)
		}
		if eligible {
			out = append(out, d)
			for _, a := range deps {
				if !have[a.ID] {
					assets = append(assets, a)
					have[a.ID] = true
				}
			}
		}
	}
	return out, assets, nil
}

func (p *Packer) planDemos(ctx context.Context, ds []domain.TemplateDemo, idMap map[string]string) ([]domain.TemplateDemo, error) {
	if len(ds) == 0 {
		return nil, nil
	}
	existing, e := p.store.ListDemos(ctx, "", "", "")
	if e != nil {
		return nil, e
	}
	ids := map[string]bool{}
	for _, d := range existing {
		ids[d.ID] = true
	}
	seen := map[string]bool{}
	out := make([]domain.TemplateDemo, 0, len(ds))
	for _, d := range ds {
		if e := store.ValidateDemo(d); e != nil {
			return nil, e
		}
		if d.ID == "" || seen[d.ID] {
			return nil, domain.NewError(domain.ErrInvalidArgument, "duplicate or missing pack demo ID")
		}
		seen[d.ID] = true
		for _, id := range []*string{&d.MediaAssetID, &d.PosterAssetID, &d.CompareAssetID} {
			if *id != "" {
				v, ok := idMap[*id]
				if !ok {
					return nil, domain.NewError(domain.ErrInvalidArgument, "unknown demo asset reference")
				}
				*id = v
			}
		}
		duplicate := false
		for _, x := range existing {
			candidate := d
			candidate.ID = x.ID
			candidate.CreatedAt = x.CreatedAt
			candidate.UpdatedAt = x.UpdatedAt
			if reflect.DeepEqual(candidate, x) {
				duplicate = true
				break
			}
		}
		if duplicate {
			continue
		}
		if ids[d.ID] {
			d.ID = "demo_" + store.NewULID()
		}
		ids[d.ID] = true
		out = append(out, d)
	}
	return out, nil
}

func mediaHint(m string) string {
	switch m {
	case "audio/mp4":
		return "media.m4a"
	case "audio/webm":
		return "media.weba"
	case "image/svg+xml":
		return "media.svg"
	case "text/markdown":
		return "media.md"
	case "text/html":
		return "media.html"
	case "text/plain":
		return "media.txt"
	case "application/json":
		return "media.json"
	}
	return ""
}
