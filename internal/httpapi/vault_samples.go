package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"image"
	"image/png"
	"net/http"
	"slices"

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

// SHA-256 of the four M4 PNGs bound by the original demo kit. Match the
// original bindings and content so a reseed preserves custom members and assets.
var previousDemoBlobs = map[string]string{
	"identity_source":    "de4c937b8717b57cdda944c3bc2822eb97b0f77dd32f7202fec2fc830b727203",
	"body_source":        "3c0961ffbd80ca97d04c36f464a50fdcb5a48503653f80c436257be81e0e79e9",
	"wardrobe_source":    "8b44a3d2d021f83bfad62e1c5a560b3623d2fa33aec418f6036ff531dc7461d6",
	"environment_source": "d013420b8260a1f722970090e3bda867a2f607348031156b306e6895007ce176",
}

var demoSamples = []demoSample{
	{
		"头模参考 · 暖陶光影 (Head Core)", domain.SlotHeadCore, domain.ViewDetailFront,
		domain.AssetTag{NS: "style", Value: "studio"}, "identity_source",
		`["face","head_geometry","scalp_interface"]`,
		`["hairline","hairstyle","expression","makeup","body_identity","body_proportion","wardrobe","accessories","silhouette","material","color_regions","lighting","background","style_constraints"]`,
		paintHead,
	},
	{
		"体态核心 · 暗调中性人台 (Body Core)", domain.SlotBodyCore, domain.ViewFrontLeftThreeQuarter,
		domain.AssetTag{NS: "style", Value: "studio"}, "body_source",
		`["body_identity","body_proportion","silhouette"]`,
		`["face","head_geometry","scalp_interface","hairline","hairstyle","expression","makeup","wardrobe","accessories","material","color_regions","lighting","background","style_constraints"]`,
		paintBody,
	},
	{
		"祖母绿羊毛风衣 (Wearable)", domain.SlotWearable, domain.ViewFrontLeftThreeQuarter,
		domain.AssetTag{NS: "style", Value: "editorial"}, "wardrobe_source",
		`["wardrobe","silhouette","material","color_regions"]`,
		`["face","head_geometry","scalp_interface","hairline","hairstyle","expression","makeup","body_identity","body_proportion","accessories","lighting","background","style_constraints"]`,
		paintCoat,
	},
	{
		"紫丝发流表层质感 (Surface Coat)", domain.SlotSurfaceCoat, domain.ViewLeftProfile,
		domain.AssetTag{NS: "style", Value: "editorial"}, "", "", "", paintSilk,
	},
	{
		"雨夜霓虹街景 · 氛围基壳 (16:9)", domain.SlotEnvironmentRef, domain.ViewDetailFront,
		domain.AssetTag{NS: "mood", Value: "neon"}, "environment_source",
		`["background","lighting"]`,
		`["face","head_geometry","scalp_interface","hairline","hairstyle","expression","makeup","body_identity","body_proportion","wardrobe","accessories","silhouette","material","color_regions","style_constraints"]`,
		paintStreet,
	},
	{
		"古铜提灯 · 暖光核心道具 (Accessory)", domain.SlotAccessory, domain.ViewBack,
		domain.AssetTag{NS: "prop", Value: "hero"}, "", "", "", paintLantern,
	},
	{"水墨雨巷庭院 · 广角场景 (16:9)", domain.SlotEnvironmentShell, domain.ViewDetailFront, domain.AssetTag{NS: "mood", Value: "inkwash"}, "", "", "", paintCourtyard},
	{"冷暖双色影棚光效研究 (3:4)", domain.SlotPreview, domain.ViewFrontRightThreeQuarter, domain.AssetTag{NS: "style", Value: "chiaroscuro"}, "", "", "", paintStudio},
}

func (s *Server) handleSeedSamples(w http.ResponseWriter, r *http.Request) {
	v, ok := s.ensureVault(w)
	if !ok {
		return
	}
	s.seedMu.Lock()
	defer s.seedMu.Unlock()
	res, err := seedSamples(r.Context(), v)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, res)
}

func seedSamples(ctx context.Context, v kernel.VaultStore) (apitypes.SeedSamplesResponse, error) {

	res := apitypes.SeedSamplesResponse{CreatedAssets: []apitypes.AssetDTO{}}
	var kit []domain.CollectionItem
	for _, sample := range demoSamples {
		if err := ctx.Err(); err != nil {
			return res, err
		}
		var buf bytes.Buffer
		if err := png.Encode(&buf, sample.paint()); err != nil {
			return res, err
		}
		asset, hit, err := v.IngestAsset(ctx, kernel.IngestAssetInput{
			Reader: &buf, Kind: domain.AssetKindSlot, Slot: sample.slot, ViewID: sample.view,
			Title: sample.title, Rights: domain.RightsInternal, SourceLabel: "demo",
			Tags: []domain.AssetTag{{NS: "sample", Value: "demo"}, sample.tag},
		})
		if err != nil {
			return res, err
		}
		if sample.slot != domain.SlotSurfaceCoat && asset.QAStatus != domain.QAApproved {
			qa := domain.QAApproved
			asset, err = v.UpdateAsset(ctx, asset.ID, asset.Revision, kernel.UpdateAssetPatch{QAStatus: &qa})
			if err != nil {
				return res, err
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
		return res, err
	}
	for _, it := range kit {
		it.CollectionID = col.ID
		if slices.ContainsFunc(col.Items, func(existing domain.CollectionItem) bool {
			return existing.AssetID == it.AssetID && existing.Position == it.Position && existing.BindingRole == it.BindingRole && bytes.Equal(existing.InheritJSON, it.InheritJSON) && bytes.Equal(existing.ForbidJSON, it.ForbidJSON)
		}) {
			continue
		}
		if err := v.UpsertCollectionItem(ctx, it); err != nil {
			return res, err
		}
	}
	if err := removeReplacedDemoBindings(ctx, v, col, kit); err != nil {
		return res, err
	}
	col, err = v.GetCollection(ctx, col.ID)
	if err != nil {
		return res, err
	}
	dto := toCollectionDTO(col)
	res.Collection = &dto
	return res, nil
}

func removeReplacedDemoBindings(ctx context.Context, v kernel.VaultStore, previous domain.Collection, current []domain.CollectionItem) error {
	for _, old := range previous.Items {
		matches := slices.ContainsFunc(current, func(it domain.CollectionItem) bool {
			return it.AssetID != old.AssetID && it.BindingRole == old.BindingRole && it.Position == old.Position && bytes.Equal(it.InheritJSON, old.InheritJSON) && bytes.Equal(it.ForbidJSON, old.ForbidJSON)
		})
		if !matches {
			continue
		}
		asset, err := v.GetAsset(ctx, old.AssetID)
		if e, ok := domain.AsAPIError(err); ok && e.Code == domain.ErrNotFound {
			continue
		}
		if err != nil {
			return err
		}
		if asset.SourceLabel == "demo" && asset.BlobSHA256 == previousDemoBlobs[old.BindingRole] {
			if err := v.RemoveCollectionItem(ctx, previous.ID, old.AssetID); err != nil {
				return err
			}
		}
	}
	return nil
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
