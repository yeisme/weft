package httpapi

import (
	"net/url"
	"strconv"
	"strings"

	"github.com/yeisme/weft/internal/domain"
)

type visualFilters struct {
	color         *[3]int
	distance      int
	aspect, alpha string
	members       map[string]bool
}

func parseRGB(raw string) ([3]int, bool) {
	s := strings.TrimPrefix(raw, "#")
	var rgb [3]int
	if len(s) != 6 {
		return rgb, false
	}
	for i := range rgb {
		v, err := strconv.ParseUint(s[2*i:2*i+2], 16, 8)
		if err != nil {
			return rgb, false
		}
		rgb[i] = int(v)
	}
	return rgb, true
}

func parseVisualFilters(q url.Values) (visualFilters, error) {
	f := visualFilters{distance: 72, aspect: q.Get("aspect"), alpha: q.Get("alpha")}
	if q.Has("color") {
		c, ok := parseRGB(q.Get("color"))
		if !ok {
			return f, domain.NewError(domain.ErrInvalidArgument, "color must be a six-digit RGB hex value")
		}
		f.color = &c
	}
	if q.Has("color_dist") {
		n, err := strconv.Atoi(q.Get("color_dist"))
		if err != nil || n < 1 || n > 442 {
			return f, domain.NewError(domain.ErrInvalidArgument, "color_dist must be an integer from 1 to 442")
		}
		f.distance = n
	}
	if q.Has("aspect") {
		switch f.aspect {
		case "square", "landscape", "wide", "portrait":
		default:
			return f, domain.NewError(domain.ErrInvalidArgument, "invalid aspect filter")
		}
	}
	if q.Has("alpha") {
		switch f.alpha {
		case "true", "false", "fake":
		default:
			return f, domain.NewError(domain.ErrInvalidArgument, "invalid alpha filter")
		}
	}
	return f, nil
}

func (f visualFilters) active() bool {
	return f.color != nil || f.aspect != "" || f.alpha != "" || f.members != nil
}

func (f visualFilters) matches(a domain.Asset) bool {
	if f.members != nil && !f.members[a.ID] {
		return false
	}
	b := a.Blob
	if b == nil {
		return f.color == nil && f.aspect == "" && f.alpha == ""
	}
	if f.aspect != "" && f.aspect != blobAspect(b) {
		return false
	}
	fake := b.FakeAlphaSuspect != nil && *b.FakeAlphaSuspect
	switch f.alpha {
	case "true":
		if b.HasAlpha == nil || !*b.HasAlpha || fake {
			return false
		}
	case "false":
		if b.HasAlpha == nil || *b.HasAlpha {
			return false
		}
	case "fake":
		if !fake {
			return false
		}
	}
	if f.color != nil {
		for _, raw := range b.Palette {
			c, ok := parseRGB(raw)
			if !ok {
				continue
			}
			if rgbDistanceSquared(c, *f.color) <= f.distance*f.distance {
				return true
			}
		}
		return false
	}
	return true
}

func blobAspect(b *domain.BlobMeta) string {
	if b.Width <= 0 || b.Height <= 0 {
		return ""
	}
	ratio := float64(b.Width) / float64(b.Height)
	switch {
	case ratio < 0.9:
		return "portrait"
	case ratio <= 1.1:
		return "square"
	case ratio < 1.75:
		return "landscape"
	default:
		return "wide"
	}
}

func rgbDistanceSquared(a, b [3]int) int {
	r, g, blue := a[0]-b[0], a[1]-b[1], a[2]-b[2]
	return r*r + g*g + blue*blue
}
