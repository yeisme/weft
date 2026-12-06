package httpapi

import (
	"context"
	"net/http"
	"sort"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/pkg/apitypes"
)

func facetBuckets(counts map[string]int) []apitypes.FacetBucketDTO {
	buckets := make([]apitypes.FacetBucketDTO, 0, len(counts))
	for key, count := range counts {
		buckets = append(buckets, apitypes.FacetBucketDTO{Value: key, Count: count})
	}
	sort.Slice(buckets, func(i, j int) bool {
		if buckets[i].Count != buckets[j].Count {
			return buckets[i].Count > buckets[j].Count
		}
		return buckets[i].Value < buckets[j].Value
	})
	return buckets
}

func distinctPalette(counts map[string]int) []string {
	colors := make([]string, 0, 8)
	var selected [][3]int
	for _, bucket := range facetBuckets(counts) {
		rgb, _ := parseRGB(bucket.Value)
		distinct := true
		for _, prev := range selected {
			if rgbDistanceSquared(rgb, prev) < 48*48 {
				distinct = false
				break
			}
		}
		if distinct {
			colors = append(colors, bucket.Value)
			selected = append(selected, rgb)
			if len(colors) == 8 {
				break
			}
		}
	}
	return colors
}

func (s *Server) handleVaultFacets(w http.ResponseWriter, r *http.Request) {
	vault, ok := s.ensureVault(w)
	if !ok {
		return
	}
	res, err := vaultFacets(r.Context(), vault)
	if err != nil {
		WriteError(w, err)
		return
	}
	WriteJSON(w, http.StatusOK, res)
}
func vaultFacets(ctx context.Context, vault kernel.VaultStore) (apitypes.VaultFacetsResponse, error) {
	var res apitypes.VaultFacetsResponse
	slots, tags, colors := map[string]int{}, map[string]int{}, map[string]int{}
	q := kernel.ListAssetsQuery{IncludeRestricted: true, IncludeUserPrivate: true, Limit: 200}
	for {
		page, err := vault.ListAssets(ctx, q)
		if err != nil {
			return res, err
		}
		for _, a := range page.Items {
			res.Total++
			if a.Slot != "" {
				slots[string(a.Slot)]++
			}
			switch a.QAStatus {
			case domain.QAApproved:
				res.ByQA.Approved++
			case domain.QAPending:
				res.ByQA.Pending++
			case domain.QARejected:
				res.ByQA.Rejected++
			}
			for _, t := range a.Tags {
				tags[SanitizeString(t.NS+":"+t.Value)]++
			}
			b := a.Blob
			if b == nil {
				continue
			}
			switch blobAspect(b) {
			case "square":
				res.ByAspect.Square++
			case "wide":
				res.ByAspect.Wide++
			case "portrait":
				res.ByAspect.Portrait++
			case "landscape":
				res.ByAspect.Landscape++
			}
			if b.FakeAlphaSuspect != nil && *b.FakeAlphaSuspect {
				res.ByAlpha.Fake++
			}
			// Opaque and fake can overlap, just as in the alpha=false and alpha=fake filters.
			if b.HasAlpha != nil {
				if !*b.HasAlpha {
					res.ByAlpha.Opaque++
				} else if b.FakeAlphaSuspect == nil || !*b.FakeAlphaSuspect {
					res.ByAlpha.RGBA++
				}
			}
			for _, hex := range b.Palette {
				if _, valid := parseRGB(hex); valid {
					colors["#"+strings.ToUpper(strings.TrimPrefix(hex, "#"))]++
				}
			}
		}
		if page.NextCursor == "" || page.NextCursor == q.Cursor {
			break
		}
		q.Cursor = page.NextCursor
	}
	res.Tags = facetBuckets(tags)
	res.BySlot = facetBuckets(slots)
	res.TopColors = distinctPalette(colors)
	return res, nil
}
