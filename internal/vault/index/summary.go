package index

import (
	"fmt"
	"net/url"
	"sort"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/pkg/apitypes"
)

// Summarize answers what lies in the place a request describes, from the same reading of the request as Search. It
// walks the whole result once, so it does not page.
func (e *Engine) Summarize(req SearchRequest) apitypes.PlaceSummaryResponse {
	start := time.Now()
	e.ensureOrders()
	e.mu.RLock()
	defer e.mu.RUnlock()
	words := len(e.allActive.words)
	res := e.filterLocked(req, words)
	out := apitypes.PlaceSummaryResponse{Kinds: []apitypes.PlaceShareDTO{}, Formats: []apitypes.PlaceShareDTO{}, Tags: []apitypes.FacetBucketDTO{}, Sites: []apitypes.FacetBucketDTO{}, Colors: []string{}, PreviewAssetIDs: []string{}}
	kindCount, kindSize, formatCount, formatSize := map[string]int{}, map[string]int64{}, map[string]int{}, map[string]int64{}
	tagCount, siteCount, colors := map[string]int{}, map[string]int{}, colorTally{}
	var previews []uint32
	setIf := func(dst **time.Time, unix int64, keepOlder bool) {
		if unix == 0 {
			return
		}
		if *dst == nil || (keepOlder && unix < (*dst).Unix()) || (!keepOlder && unix > (*dst).Unix()) {
			t := time.Unix(unix, 0).UTC()
			*dst = &t
		}
	}
	res.forEach(func(ord uint32) {
		d := &e.docs[ord]
		out.Total++
		out.SizeBytes += d.size
		kind := d.mediaKind
		if kind == "" {
			kind = "document"
		}
		kindCount[kind], kindSize[kind] = kindCount[kind]+1, kindSize[kind]+d.size
		if d.ext != "" {
			formatCount[d.ext], formatSize[d.ext] = formatCount[d.ext]+1, formatSize[d.ext]+d.size
		}
		for _, k := range d.tagKeys {
			// A plain tag is found under two keys, "blue" and "tag:blue". It is one tag.
			if !strings.HasPrefix(k, "tag:") && !domain.IsSelfWrittenTagKey(k) {
				tagCount[k]++
			}
		}
		if len(d.tagKeys) == 0 {
			out.Untagged++
		}
		if d.host != "" {
			siteCount[d.host]++
		}
		colors.add(d.paletteRGB)
		setIf(&out.OldestAt, d.createdUnix, true)
		setIf(&out.NewestAt, d.createdUnix, false)
		setIf(&out.ChangedAt, d.updatedUnix, false)
		if d.asset.Blob != nil && cas.HasPicture(d.asset.Blob) {
			previews = append(previews, ord)
		}
	})
	out.Colors = colors.top(8)
	out.Kinds = topShares(kindCount, kindSize, 0)
	out.Formats = topShares(formatCount, formatSize, 8)
	out.Tags = topBuckets(tagCount, 12)
	out.Sites = topBuckets(siteCount, 6)
	// Up to six that have a picture, newest first.
	sort.Slice(previews, func(i, j int) bool {
		a, b := &e.docs[previews[i]], &e.docs[previews[j]]
		if a.createdUnix != b.createdUnix {
			return a.createdUnix > b.createdUnix
		}
		return a.asset.ID > b.asset.ID
	})
	for _, ord := range previews {
		if len(out.PreviewAssetIDs) == 6 {
			break
		}
		out.PreviewAssetIDs = append(out.PreviewAssetIDs, e.docs[ord].asset.ID)
	}
	elapsed := time.Since(start)
	e.lastQueryNS.Store(elapsed.Nanoseconds())
	return out
}

// siteOf names the site a link leads to: "www.are.na:443/x" is are.na. Anything that is not a web address has none.
func siteOf(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ""
	}
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") {
		return ""
	}
	return strings.TrimPrefix(strings.ToLower(u.Hostname()), "www.")
}

// colorTally collects palettes by coarse shade, sixteen steps to a channel, so that ten thousand pictures leave a list
// that is quick to sort.
type colorTally map[uint16]shade

type shade struct {
	weight, best int // of the shade, and of the heaviest colour in it
	color        rgb
}

// add counts one palette. Its colours come ordered by how much of the picture they cover, so the first weigh more.
func (t colorTally) add(palette []rgb) {
	for i, c := range palette {
		weight := max(1, 5-i)
		key := uint16(c[0]>>4)<<8 | uint16(c[1]>>4)<<4 | uint16(c[2]>>4)
		s := t[key]
		s.weight += weight
		if weight > s.best || (weight == s.best && lessRGB(c, s.color)) {
			s.best, s.color = weight, c
		}
		t[key] = s
	}
}

// Colours closer than this look the same as small dots.
const colorApartDistSq = 44 * 44

// top names the heaviest colours that can be told apart. The answer is the same for the same pictures.
func (t colorTally) top(limit int) []string {
	list := make([]shade, 0, len(t))
	for _, s := range t {
		list = append(list, s)
	}
	sort.Slice(list, func(i, j int) bool {
		if list[i].weight != list[j].weight {
			return list[i].weight > list[j].weight
		}
		return lessRGB(list[i].color, list[j].color)
	})
	picked := make([]rgb, 0, limit)
	out := make([]string, 0, limit)
next:
	for _, s := range list {
		for _, p := range picked {
			if rgbDistSq(s.color, p) < colorApartDistSq {
				continue next
			}
		}
		picked = append(picked, s.color)
		out = append(out, fmt.Sprintf("#%02X%02X%02X", s.color[0], s.color[1], s.color[2]))
		if len(out) == limit {
			break
		}
	}
	return out
}

func lessRGB(a, b rgb) bool {
	for i := range a {
		if a[i] != b[i] {
			return a[i] < b[i]
		}
	}
	return false
}

// topShares sorts by count, largest first, and cuts at limit (all when limit is 0).
func topShares(count map[string]int, size map[string]int64, limit int) []apitypes.PlaceShareDTO {
	out := make([]apitypes.PlaceShareDTO, 0, len(count))
	for k, n := range count {
		out = append(out, apitypes.PlaceShareDTO{Value: k, Count: n, SizeBytes: size[k]})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Count != out[j].Count {
			return out[i].Count > out[j].Count
		}
		return out[i].Value < out[j].Value
	})
	if limit > 0 && len(out) > limit {
		out = out[:limit]
	}
	return out
}

func topBuckets(count map[string]int, limit int) []apitypes.FacetBucketDTO {
	out := make([]apitypes.FacetBucketDTO, 0, len(count))
	for k, n := range count {
		out = append(out, apitypes.FacetBucketDTO{Value: k, Count: n})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Count != out[j].Count {
			return out[i].Count > out[j].Count
		}
		return out[i].Value < out[j].Value
	})
	if len(out) > limit {
		out = out[:limit]
	}
	return out
}
