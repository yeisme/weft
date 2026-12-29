package httpapi

import (
	"context"
	"math"
	"math/bits"
	"net/http"
	"sort"
	"strconv"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	similarDefaultLimit = 8
	similarMaxLimit     = 20
	similarWeightPHash  = 0.60
	similarWeightTags   = 0.30
	similarWeightKind   = 0.10
)

func (s *Server) handleSimilarAssets(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimSpace(r.PathValue("id"))
	if id == "" {
		writeErrorCode(w, domain.ErrInvalidArgument, "asset id is required", nil)
		return
	}
	limit, _ := strconv.Atoi(strings.TrimSpace(r.URL.Query().Get("limit")))
	if limit <= 0 {
		limit = similarDefaultLimit
	}
	if limit > similarMaxLimit {
		limit = similarMaxLimit
	}

	ctx := r.Context()
	var (
		target domain.Asset
		found  bool
	)
	if s.index != nil {
		target, found = s.index.GetAsset(id)
	}
	if !found {
		if s.vaultSvc == nil {
			writeErrorCode(w, domain.ErrDaemonRequired, "vault unavailable", nil)
			return
		}
		a, err := s.vaultSvc.GetAsset(ctx, id)
		if err != nil {
			WriteError(w, err)
			return
		}
		target = a
	}

	candidates, hashes := s.similarityCandidates(ctx)
	items := s.rankSimilarAssets(target, candidates, hashes, limit)
	WriteJSON(w, http.StatusOK, apitypes.SimilarAssetsResponse{
		AssetID: target.ID,
		Items:   items,
	})
}

func (s *Server) similarityCandidates(ctx context.Context) ([]domain.Asset, map[string]uint64) {
	var candidates []domain.Asset
	if s.index != nil {
		candidates = s.index.Search(index.SearchRequest{
			Limit:              10000,
			IncludeRestricted:  true,
			IncludeUserPrivate: true,
		}).Items
	} else if st, err := s.metadataStore(); err == nil {
		if snap, sErr := st.HydrateAllForIndex(ctx); sErr == nil {
			candidates = snap.Assets
		}
	}

	var phashBySHA map[string]uint64
	if st, err := s.metadataStore(); err == nil {
		phashBySHA = loadBlobPHashMap(ctx, st)
	}

	return candidates, phashBySHA
}

func (s *Server) rankSimilarAssets(target domain.Asset, candidates []domain.Asset, phashBySHA map[string]uint64, limit int) []apitypes.SimilarAssetItemDTO {
	targetPHash, targetHasPHash := resolveAssetPHash(target, phashBySHA)
	targetTags := normalizedAssetTagSet(target.Tags)
	targetKind, targetPalette := assetVisualMeta(target)

	type ranked struct {
		item   apitypes.SimilarAssetItemDTO
		rating int
	}
	scored := make([]ranked, 0, min(len(candidates), 64))
	for _, cand := range candidates {
		if cand.ID == target.ID {
			continue
		}
		var phashScore float64
		if targetHasPHash {
			if candPHash, ok := resolveAssetPHash(cand, phashBySHA); ok {
				dist := bits.OnesCount64(targetPHash ^ candPHash)
				phashSim := math.Max(0.0, 1.0-float64(dist)/32.0)
				phashScore = similarWeightPHash * phashSim
			}
		}

		candTags := normalizedAssetTagSet(cand.Tags)
		tagScore := similarWeightTags * jaccardSetOverlap(targetTags, candTags)

		candKind, candPalette := assetVisualMeta(cand)
		kindPaletteScore := computeKindPaletteAffinity(targetKind, candKind, targetPalette, candPalette)

		total := phashScore + tagScore + kindPaletteScore
		if total > 1.0 {
			total = 1.0
		}
		total = math.Round(total*1000) / 1000
		if total <= 0 {
			continue
		}

		reason := "same_kind_palette"
		if phashScore > 0 && phashScore >= tagScore && phashScore >= kindPaletteScore {
			reason = "visual_phash"
		} else if tagScore > 0 && tagScore >= kindPaletteScore {
			reason = "shared_tags"
		}

		scored = append(scored, ranked{
			item: apitypes.SimilarAssetItemDTO{
				Asset:           s.assetDTO(cand),
				SimilarityScore: total,
				Reason:          reason,
			},
			rating: cand.Rating,
		})
	}

	sort.SliceStable(scored, func(i, j int) bool {
		if scored[i].item.SimilarityScore != scored[j].item.SimilarityScore {
			return scored[i].item.SimilarityScore > scored[j].item.SimilarityScore
		}
		if scored[i].rating != scored[j].rating {
			return scored[i].rating > scored[j].rating
		}
		return scored[i].item.Asset.ID < scored[j].item.Asset.ID
	})

	if len(scored) > limit {
		scored = scored[:limit]
	}
	items := make([]apitypes.SimilarAssetItemDTO, len(scored))
	for i, s := range scored {
		items[i] = s.item
	}
	return items
}

func loadBlobPHashMap(ctx context.Context, st *store.Store) map[string]uint64 {
	if st == nil || st.DB() == nil {
		return nil
	}
	rows, err := st.DB().QueryContext(ctx, `SELECT sha256, phash FROM blobs WHERE phash IS NOT NULL`)
	if err != nil {
		return nil
	}
	defer rows.Close()
	out := make(map[string]uint64)
	for rows.Next() {
		var sha string
		var raw int64
		if rows.Scan(&sha, &raw) == nil {
			out[sha] = uint64(raw)
		}
	}
	return out
}

func resolveAssetPHash(a domain.Asset, phashBySHA map[string]uint64) (uint64, bool) {
	if a.Blob != nil && a.Blob.PHash != nil {
		return *a.Blob.PHash, true
	}
	if phashBySHA != nil && a.BlobSHA256 != "" {
		if v, ok := phashBySHA[a.BlobSHA256]; ok {
			return v, true
		}
	}
	return 0, false
}

func normalizedAssetTagSet(tags []domain.AssetTag) map[string]struct{} {
	if len(tags) == 0 {
		return nil
	}
	set := make(map[string]struct{}, len(tags))
	for _, t := range tags {
		k := strings.ToLower(strings.TrimSpace(t.Key()))
		if k != "" {
			set[k] = struct{}{}
		}
	}
	return set
}

func jaccardSetOverlap(a, b map[string]struct{}) float64 {
	if len(a) == 0 || len(b) == 0 {
		return 0
	}
	inter := 0
	for k := range a {
		if _, ok := b[k]; ok {
			inter++
		}
	}
	if inter == 0 {
		return 0
	}
	union := len(a) + len(b) - inter
	if union <= 0 {
		return 0
	}
	return float64(inter) / float64(union)
}

func assetVisualMeta(a domain.Asset) (string, []string) {
	if a.Blob == nil {
		return "", nil
	}
	return strings.ToLower(strings.TrimSpace(a.Blob.MediaKind)), a.Blob.Palette
}

func computeKindPaletteAffinity(k1, k2 string, p1, p2 []string) float64 {
	sameKind := k1 != "" && k1 == k2
	hasPalettes := len(p1) > 0 && len(p2) > 0
	if hasPalettes {
		var score float64
		if sameKind {
			score += similarWeightKind * 0.5
		}
		score += similarWeightKind * 0.5 * bestPaletteSimilarity(p1, p2)
		return score
	}
	if sameKind {
		return similarWeightKind
	}
	return 0
}

func bestPaletteSimilarity(p1, p2 []string) float64 {
	const maxRGBDist = 441.6729559300637 // sqrt(3 * 255^2)
	best := 0.0
	for _, c1 := range p1 {
		r1, g1, b1, ok1 := parseHexRGB(c1)
		if !ok1 {
			continue
		}
		for _, c2 := range p2 {
			r2, g2, b2, ok2 := parseHexRGB(c2)
			if !ok2 {
				continue
			}
			dr, dg, db := float64(r1-r2), float64(g1-g2), float64(b1-b2)
			dist := math.Sqrt(dr*dr + dg*dg + db*db)
			sim := math.Max(0.0, 1.0-dist/maxRGBDist)
			if sim > best {
				best = sim
			}
		}
	}
	return best
}

func parseHexRGB(raw string) (int, int, int, bool) {
	s := strings.TrimPrefix(strings.TrimSpace(raw), "#")
	if len(s) == 3 {
		s = string([]byte{s[0], s[0], s[1], s[1], s[2], s[2]})
	}
	if len(s) != 6 {
		return 0, 0, 0, false
	}
	r, err1 := strconv.ParseInt(s[0:2], 16, 32)
	g, err2 := strconv.ParseInt(s[2:4], 16, 32)
	b, err3 := strconv.ParseInt(s[4:6], 16, 32)
	if err1 != nil || err2 != nil || err3 != nil {
		return 0, 0, 0, false
	}
	return int(r), int(g), int(b), true
}
