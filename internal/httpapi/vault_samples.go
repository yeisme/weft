package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"image"
	"image/png"
	"net/http"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/pkg/apitypes"
)

type demoSample struct {
	title   string
	slot    domain.AssetSlot
	view    domain.AssetViewID
	tag     domain.AssetTag
	role    string
	inherit string
	forbid  string
	paint   func() *image.RGBA
}

var demoSamples = []demoSample{
	{
		"Demo Head Core (Warm Terracotta)", domain.SlotHeadCore, domain.ViewDetailFront,
		domain.AssetTag{NS: "style", Value: "studio"}, "identity_source",
		`["face","head_geometry","scalp_interface"]`,
		`["hairline","hairstyle","expression","makeup","body_identity","body_proportion","wardrobe","accessories","silhouette","material","color_regions","lighting","background","style_constraints"]`,
		paintHead,
	},
	{
		"Demo Body Core (Slate Neutral)", domain.SlotBodyCore, domain.ViewFrontLeftThreeQuarter,
		domain.AssetTag{NS: "style", Value: "studio"}, "body_source",
		`["body_identity","body_proportion","silhouette"]`,
		`["face","head_geometry","scalp_interface","hairline","hairstyle","expression","makeup","wardrobe","accessories","material","color_regions","lighting","background","style_constraints"]`,
		paintBody,
	},
	{
		"Demo Trench Coat (Emerald Gold)", domain.SlotWearable, domain.ViewFrontLeftThreeQuarter,
		domain.AssetTag{NS: "style", Value: "editorial"}, "wardrobe_source",
		`["wardrobe","silhouette","material","color_regions"]`,
		`["face","head_geometry","scalp_interface","hairline","hairstyle","expression","makeup","body_identity","body_proportion","accessories","lighting","background","style_constraints"]`,
		paintCoat,
	},
	{
		"Demo Hair & Surface (Violet Silk)", domain.SlotSurfaceCoat, domain.ViewLeftProfile,
		domain.AssetTag{NS: "style", Value: "editorial"}, "", "", "", paintSilk,
	},
	{
		"Demo Rainy Neon Street (16:9 Mood)", domain.SlotEnvironmentRef, domain.ViewDetailFront,
		domain.AssetTag{NS: "mood", Value: "neon"}, "environment_source",
		`["background","lighting"]`,
		`["face","head_geometry","scalp_interface","hairline","hairstyle","expression","makeup","body_identity","body_proportion","wardrobe","accessories","silhouette","material","color_regions","style_constraints"]`,
		paintStreet,
	},
	{
		"Demo Brass Lantern (Amber Prop)", domain.SlotAccessory, domain.ViewBack,
		domain.AssetTag{NS: "prop", Value: "hero"}, "", "", "", paintLantern,
	},
}

func (s *Server) handleSeedSamples(w http.ResponseWriter, r *http.Request) {
	v, ok := s.ensureVault(w)
	if !ok {
		return
	}
	s.seedMu.Lock()
	defer s.seedMu.Unlock()
	ctx := r.Context()
	res := apitypes.SeedSamplesResponse{CreatedAssets: []apitypes.AssetDTO{}}
	var kit []domain.CollectionItem
	for _, sample := range demoSamples {
		if err := ctx.Err(); err != nil {
			WriteError(w, err)
			return
		}
		var buf bytes.Buffer
		if err := png.Encode(&buf, sample.paint()); err != nil {
			WriteError(w, err)
			return
		}
		asset, hit, err := v.IngestAsset(ctx, kernel.IngestAssetInput{
			Reader: &buf, Kind: domain.AssetKindSlot, Slot: sample.slot, ViewID: sample.view,
			Title: sample.title, Rights: domain.RightsInternal, SourceLabel: "demo",
			Tags: []domain.AssetTag{{NS: "sample", Value: "demo"}, sample.tag},
		})
		if err != nil {
			WriteError(w, err)
			return
		}
		if sample.slot != domain.SlotSurfaceCoat && asset.QAStatus != domain.QAApproved {
			qa := domain.QAApproved
			asset, err = v.UpdateAsset(ctx, asset.ID, asset.Revision, kernel.UpdateAssetPatch{QAStatus: &qa})
			if err != nil {
				WriteError(w, err)
				return
			}
		}
		if hit {
			res.ReusedCount++
		} else {
			res.CreatedAssets = append(res.CreatedAssets, toAssetDTO(asset))
		}
		if sample.role != "" {
			kit = append(kit, domain.CollectionItem{
				AssetID:     asset.ID,
				Position:    float64(len(kit) + 1),
				BindingRole: sample.role,
				InheritJSON: json.RawMessage(sample.inherit),
				ForbidJSON:  json.RawMessage(sample.forbid),
			})
		}
	}
	col, err := sampleCollection(ctx, v)
	if err != nil {
		WriteError(w, err)
		return
	}
	for _, it := range kit {
		it.CollectionID = col.ID
		if err := v.UpsertCollectionItem(ctx, it); err != nil {
			WriteError(w, err)
			return
		}
	}
	col, err = v.GetCollection(ctx, col.ID)
	if err != nil {
		WriteError(w, err)
		return
	}
	dto := toCollectionDTO(col)
	res.Collection = &dto
	WriteJSON(w, http.StatusOK, res)
}

func sampleCollection(ctx context.Context, v kernel.VaultStore) (domain.Collection, error) {
	const name = "demo-hero-kit-v1"
	cols, err := v.ListCollections(ctx, domain.CollectionSubjectKit)
	if err != nil {
		return domain.Collection{}, err
	}
	for _, col := range cols {
		if col.Name == name {
			return col, nil
		}
	}
	return v.CreateCollection(ctx, domain.Collection{Kind: domain.CollectionSubjectKit, Name: name, DefaultsJSON: json.RawMessage(`{"undeclared_policy":"forbid"}`)})
}
