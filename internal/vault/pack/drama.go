package pack

import (
	"context"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/store"
)

type PackMeta struct {
	Name    string `json:"name"`
	Author  string `json:"author"`
	License string `json:"license"`
	Tier    string `json:"tier"`
	Version string `json:"version"`
}

func (p *Packer) collectDramaEntities(ctx context.Context, project domain.DramaProject, private bool) ([]domain.Asset, []domain.Collection, int, string, error) {
	assets := []domain.Asset{}
	cols := []domain.Collection{}
	seenKit := map[string]bool{}
	ids := map[string]bool{}
	for _, it := range project.Items {
		for _, id := range it.LinkedAssetIDs {
			ids[id] = true
		}
		id := it.KitCollectionID
		if id == "" || seenKit[id] {
			continue
		}
		col, e := p.store.GetCollection(ctx, id)
		if e != nil {
			if apiErr, ok := domain.AsAPIError(e); ok && apiErr.Code == domain.ErrNotFound {
				continue
			}
			return nil, nil, 0, "", e
		}
		cols = append(cols, col)
		seenKit[id] = true
		for _, member := range col.Items {
			ids[member.AssetID] = true
		}
	}
	skipped := 0
	for id := range ids {
		a, e := p.store.GetAsset(ctx, id)
		if e != nil {
			if apiErr, ok := domain.AsAPIError(e); ok && apiErr.Code == domain.ErrNotFound {
				continue
			}
			return nil, nil, 0, "", e
		}
		if !isExportEligible(a, private) {
			skipped++
			continue
		}
		assets = append(assets, a)
	}
	return assets, cols, skipped, "", nil
}

func (p *Packer) planDramaImport(ctx context.Context, m Manifest, res *ImportResult) ([]domain.DramaProject, error) {
	projects := make([]domain.DramaProject, 0, len(m.DramaProjects))
	indices := map[string]int{}
	seen := map[string]bool{}
	invalid := func() error { return domain.NewError(domain.ErrInvalidArgument, "invalid drama references in pack") }
	for _, row := range m.DramaProjects {
		if _, exists := indices[row.ID]; exists || row.ID == "" || len(row.Items) > 0 {
			return nil, invalid()
		}
		if err := store.ValidateDramaProject(&row); err != nil {
			return nil, err
		}
		indices[row.ID] = len(projects)
		_, err := p.store.GetDramaProject(ctx, row.ID)
		if err == nil {
			row.ID = store.NewULID()
		} else if e, ok := domain.AsAPIError(err); !ok || e.Code != domain.ErrNotFound {
			return nil, err
		}
		projects = append(projects, row)
	}
	for _, it := range m.DramaStageItems {
		n, ok := indices[it.ProjectID]
		if !ok || it.ID == "" || seen[it.ID] {
			return nil, invalid()
		}
		seen[it.ID] = true
		if err := store.ValidateDramaItem(&it); err != nil {
			return nil, err
		}
		var exists bool
		err := p.store.DB().QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM drama_stage_items WHERE id=?)", it.ID).Scan(&exists)
		if err != nil {
			return nil, err
		}
		if exists {
			it.ID = store.NewULID()
		}
		it.ProjectID = projects[n].ID
		if it.KitCollectionID != "" {
			it.KitCollectionID = res.CollectionIDMap[it.KitCollectionID]
			if it.KitCollectionID == "" {
				return nil, invalid()
			}
		}
		for j, id := range it.LinkedAssetIDs {
			mapped, ok := res.AssetIDMap[id]
			if !ok {
				return nil, invalid()
			}
			it.LinkedAssetIDs[j] = mapped
		}
		projects[n].Items = append(projects[n].Items, it)
	}
	res.ProjectsImported = len(projects)
	res.ItemsImported = len(m.DramaStageItems)
	return projects, nil
}
