package httpapi

import (
	"encoding/json"
	"fmt"
	"net/url"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/format"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func nonNilStrs(s []string) []string {
	if s == nil {
		return []string{}
	}
	return s
}

func toAssetDTO(a domain.Asset) apitypes.AssetDTO {
	tags := make([]apitypes.AssetTagDTO, len(a.Tags))
	for i, t := range a.Tags {
		tags[i] = apitypes.AssetTagDTO{NS: t.NS, Value: t.Value}
	}
	var blobDTO *apitypes.BlobMetaDTO
	if b := a.Blob; b != nil {
		blobDTO = &apitypes.BlobMetaDTO{
			Format: b.Format, Family: b.Family, Preview: string(b.Preview), PreviewWidth: b.PreviewWidth, PreviewHeight: b.PreviewHeight, PreviewNote: b.PreviewNote, HasText: b.HasText, SHA256: b.SHA256, Size: b.Size, MIME: b.MIME, MediaKind: b.MediaKind, Width: b.Width, Height: b.Height,
			DurationMS: b.DurationMS, HasAlpha: b.HasAlpha, AlphaCoverage: b.AlphaCoverage, EdgeFringeRatio: b.EdgeFringeRatio,
			FakeAlphaSuspect: b.FakeAlphaSuspect, Palette: nonNilStrs(b.Palette), AnalysisVersion: b.AnalysisVersion, CreatedAt: b.CreatedAt,
		}
		if b.Facts != nil {
			blobDTO.Facts, _ = json.Marshal(b.Facts)
		}
	}
	base := fmt.Sprintf("/api/v1/vault/assets/%s/content", url.PathEscape(a.ID))
	display := ""
	if b := a.Blob; b != nil {
		f, ok := format.ByID(b.Format)
		switch {
		case ok && f.Kind == "video":
			if f.Browser != format.No {
				display = base
			}
		case !ok, format.ShowsOriginal(f, b.Width, b.Height):
			display = base
		case b.Preview == domain.PreviewReady && f.Family != format.Audio:
			display = base + store.DerivedQuery("display")
		case f.Browser == format.Some && (f.Kind != "image" || b.Height <= 0 || int64(b.Width) <= 50000000/int64(b.Height)):
			display = base
		}
	}
	return apitypes.AssetDTO{OriginalName: a.OriginalName, DisplayURL: display,
		ID: a.ID, BlobSHA256: a.BlobSHA256, Title: SanitizeString(a.Title), Note: SanitizeString(a.Note),
		Summary: SanitizeString(a.Summary), Excerpt: SanitizeString(a.Excerpt), Language: a.Language,
		Stage: string(a.Stage), Rating: a.Rating, SourceType: string(a.SourceType), SourceURL: a.SourceURL,
		SourceLabel: SanitizeString(a.SourceLabel), Rights: string(a.Rights), Sensitivity: string(a.Sensitivity),
		QAStatus: string(a.QAStatus), Tags: tags, CollectionIDs: nonNilStrs(a.CollectionIDs), ProjectIDs: nonNilStrs(a.ProjectIDs),
		Blob: blobDTO, ContentURL: base, ThumbURL: base + store.DerivedQuery("thumb256"), PreviewURL: base + store.DerivedQuery("preview1024"),
		Revision: a.Revision, ETag: fmt.Sprintf(`W/"%d"`, a.Revision), CreatedAt: a.CreatedAt, UpdatedAt: a.UpdatedAt, LastUsedAt: a.LastUsedAt,
	}
}

func toCollectionDTO(c domain.Collection, liveCount int) apitypes.CollectionDTO {
	items := make([]apitypes.CollectionItemDTO, len(c.Items))
	for i, it := range c.Items {
		items[i] = apitypes.CollectionItemDTO{AssetID: it.AssetID, Position: it.Position}
	}
	cnt := c.ItemCount
	if c.Kind == domain.CollectionSmart {
		cnt = liveCount
	}
	return apitypes.CollectionDTO{
		ID: c.ID, Kind: string(c.Kind), Name: SanitizeString(c.Name), ParentID: c.ParentID, QueryExpr: c.QueryExpr,
		Icon: c.Icon, Color: c.Color, Note: SanitizeString(c.Note), Position: c.Position, Pinned: c.PinPosition > 0, PinPosition: c.PinPosition,
		ItemCount: cnt, Items: items, Revision: c.Revision, CreatedAt: c.CreatedAt, UpdatedAt: c.UpdatedAt,
	}
}

func (s *Server) projectDTO(p domain.CreatorProject) apitypes.CreatorProjectDTO {
	counts := map[string]int{"inspiration": 0, "prototype": 0, "deliverable": 0, "pack_item": 0}
	assets := make([]apitypes.ProjectAssetDTO, len(p.Assets))
	for i, pa := range p.Assets {
		counts[string(pa.Role)]++
		dto := apitypes.ProjectAssetDTO{AssetID: pa.AssetID, Role: string(pa.Role), Position: pa.Position}
		if pa.Asset != nil {
			a := s.assetDTO(*pa.Asset)
			dto.Asset = &a
		}
		assets[i] = dto
	}
	coverURL := ""
	if p.CoverAssetID != "" {
		coverURL = store.DerivedURL(p.CoverAssetID, "preview1024")
	}
	return apitypes.CreatorProjectDTO{
		ID: p.ID, Slug: p.Slug, Title: SanitizeString(p.Title), Summary: SanitizeString(p.Summary),
		Stage: string(p.Stage), MarkdownDoc: p.MarkdownDoc, CoverAssetID: p.CoverAssetID, CoverURL: coverURL,
		LicenseTier: string(p.LicenseTier), PriceCents: p.PriceCents, Currency: p.Currency, SalesCount: p.SalesCount,
		RevenueCents: p.RevenueCents, ExportCount: p.ExportCount, ShowcaseURL: p.ShowcaseURL, HideBranding: p.HideBranding, CustomFooter: p.CustomFooter, Tags: nonNilStrs(p.Tags),
		Assets: assets, AssetCounts: counts, Revision: p.Revision, CreatedAt: p.CreatedAt, UpdatedAt: p.UpdatedAt,
	}
}

func toSkillDTO(p domain.AgentProfile) apitypes.CreatorSkillDTO {
	return apitypes.CreatorSkillDTO{
		ID: p.ID, Slug: p.Slug, Name: p.Name, Description: p.Description, Icon: p.Icon, SystemPrompt: p.SystemPrompt,
		ProviderID: p.ProviderID, Model: p.Model, AllowedTools: nonNilStrs(p.AllowedTools), Builtin: p.Builtin,
		Enabled: p.Enabled, CreatedAt: p.CreatedAt, UpdatedAt: p.UpdatedAt,
	}
}

func toSkillRunDTO(r domain.AgentRun) apitypes.SkillRunDTO {
	calls := make([]apitypes.SkillToolCallDTO, len(r.ToolCalls))
	for i, c := range r.ToolCalls {
		calls[i] = apitypes.SkillToolCallDTO{Tool: c.Tool, ArgsSummary: c.ArgsSummary, Status: c.Status, DurationMS: c.DurationMS, ResultPreview: c.ResultPreview}
	}
	props := make([]apitypes.SkillProposalDTO, len(r.Proposals))
	for i, p := range r.Proposals {
		props[i] = apitypes.SkillProposalDTO{
			ID: p.ID, Kind: p.Kind, Title: p.Title, Summary: p.Summary, TargetRef: p.TargetRef,
			BeforeText: p.BeforeText, AfterText: p.AfterText, PatchPayload: p.PatchPayload, Applied: p.Applied,
		}
	}
	return apitypes.SkillRunDTO{
		ID: r.ID, SkillID: r.AgentID, Prompt: r.Prompt, Mode: r.Mode, Status: r.Status, ResponseMarkdown: r.ResponseMarkdown,
		ToolCalls: calls, Proposals: props, AppliedCount: r.AppliedCount, DurationMS: r.DurationMS, CreatedAt: r.CreatedAt,
	}
}

func toAssetRegionDTO(r domain.AssetRegion) apitypes.AssetRegionDTO {
	return apitypes.AssetRegionDTO{
		ID:        r.ID,
		AssetID:   r.AssetID,
		Kind:      string(r.Kind),
		X:         r.X,
		Y:         r.Y,
		W:         r.W,
		H:         r.H,
		Label:     SanitizeString(r.Label),
		Note:      SanitizeString(r.Note),
		ColorHex:  r.ColorHex,
		Tags:      nonNilStrs(r.Tags),
		LinkedRef: r.LinkedRef,
		Revision:  r.Revision,
		CreatedAt: r.CreatedAt,
		UpdatedAt: r.UpdatedAt,
	}
}

func toCompanionClientDTO(c domain.CompanionClient) apitypes.CompanionClientDTO {
	scopes := make([]string, len(c.Scopes))
	for i, s := range c.Scopes {
		scopes[i] = string(s)
	}
	return apitypes.CompanionClientDTO{
		ID:            c.ID,
		Name:          SanitizeString(c.Name),
		Kind:          string(c.Kind),
		AllowedOrigin: c.AllowedOrigin,
		Scopes:        scopes,
		CreatedAt:     c.CreatedAt,
		LastUsedAt:    c.LastUsedAt,
		RevokedAt:     c.RevokedAt,
	}
}
