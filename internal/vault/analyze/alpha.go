package analyze

import "image"

// AlphaStats holds pixel-level transparency metrics and fake-alpha detection.
type AlphaStats struct {
	HasAlpha         bool
	AlphaCoverage    float64 // fraction of pixels with alpha > 0
	EdgeFringeRatio  float64 // fraction of pixels with 0 < alpha < 255
	FakeAlphaSuspect bool    // opaque image exhibiting an 8-32px 2-color checkerboard background
}

// AnalyzeAlpha computes alpha coverage, edge fringe ratio, and checkerboard
// fake-transparency detection for any image.Image.
func AnalyzeAlpha(img image.Image) AlphaStats {
	return AnalyzeAlphaNRGBA(toNRGBA(img))
}

// AnalyzeAlphaNRGBA computes AlphaStats directly on a zero-origin *image.NRGBA.
func AnalyzeAlphaNRGBA(img *image.NRGBA) AlphaStats {
	b := img.Bounds()
	w, h := b.Dx(), b.Dy()
	total := w * h
	if total == 0 {
		return AlphaStats{}
	}

	var nonZero, fullOpaque, fringe int
	for y := 0; y < h; y++ {
		row := img.Pix[y*img.Stride : y*img.Stride+w*4]
		for x := 0; x < w; x++ {
			a := row[x*4+3]
			if a > 0 {
				nonZero++
				if a == 255 {
					fullOpaque++
				} else {
					fringe++
				}
			}
		}
	}

	hasAlpha := fullOpaque < total
	stats := AlphaStats{
		HasAlpha:        hasAlpha,
		AlphaCoverage:   float64(nonZero) / float64(total),
		EdgeFringeRatio: float64(fringe) / float64(total),
	}
	if !hasAlpha {
		stats.FakeAlphaSuspect = detectFakeAlphaCheckerboard(img)
	}
	return stats
}

type rgb struct {
	r, g, b uint8
}

func pixelRGB(img *image.NRGBA, x, y int) rgb {
	off := y*img.Stride + x*4
	return rgb{r: img.Pix[off], g: img.Pix[off+1], b: img.Pix[off+2]}
}

func maxChannelDiff(a, b rgb) int {
	dr := int(a.r) - int(b.r)
	if dr < 0 {
		dr = -dr
	}
	dg := int(a.g) - int(b.g)
	if dg < 0 {
		dg = -dg
	}
	db := int(a.b) - int(b.b)
	if db < 0 {
		db = -db
	}
	return max(dr, max(dg, db))
}

func luma(c rgb) int {
	return 299*int(c.r) + 587*int(c.g) + 114*int(c.b)
}

func canonicalPair(a, b rgb) (rgb, rgb) {
	if luma(a) <= luma(b) {
		return a, b
	}
	return b, a
}

type pairBucketKey struct {
	r0, g0, b0 uint8
	r1, g1, b1 uint8
}

func quantizePair(lo, hi rgb) pairBucketKey {
	return pairBucketKey{
		r0: lo.r >> 4, g0: lo.g >> 4, b0: lo.b >> 4,
		r1: hi.r >> 4, g1: hi.g >> 4, b1: hi.b >> 4,
	}
}

type matchedSample struct {
	x, y   int
	lo, hi rgb
}

// detectFakeAlphaCheckerboard detects opaque images whose background contains
// an alternating 2-color checkerboard with tile size in [8, 32] pixels
// (including JPEG-compressed checkerboards and character cutouts centered over
// a checkerboard background).
func detectFakeAlphaCheckerboard(img *image.NRGBA) bool {
	b := img.Bounds()
	w, h := b.Dx(), b.Dy()
	if w < 16 || h < 16 {
		return false
	}

	const (
		minCell = 8
		maxCell = 32
		sameTol = 18
		diffMin = 18
		pairTol = 24
	)

	// Subsample step keeps 4K images fast while sampling every >=8px tile densely.
	stride := 1
	if max(w, h) > 384 {
		stride = 2
	}
	if max(w, h) > 1536 {
		stride = 4
	}

	for s := minCell; s <= maxCell; s++ {
		if w < 2*s || h < 2*s {
			continue
		}

		// Focus on the outer perimeter band where fake-alpha backgrounds appear
		// even when a foreground subject occupies the center.
		marginX := max(min(w/4, 128), 2*s)
		marginY := max(min(h/4, 128), 2*s)

		var totalSamples int
		matches := make([]matchedSample, 0, 256)
		bucketCounts := make(map[pairBucketKey]int, 16)
		bucketRep := make(map[pairBucketKey][2]rgb, 16)

		for y := 0; y+s < h; y += stride {
			yBorder := y < marginY || y+s >= h-marginY
			for x := 0; x+s < w; x += stride {
				if !yBorder && x >= marginX && x+s < w-marginX {
					continue
				}
				totalSamples++

				p00 := pixelRGB(img, x, y)
				p10 := pixelRGB(img, x+s, y)
				if maxChannelDiff(p00, p10) < diffMin {
					continue
				}
				p01 := pixelRGB(img, x, y+s)
				if maxChannelDiff(p00, p01) < diffMin {
					continue
				}
				if maxChannelDiff(p10, p01) > sameTol {
					continue
				}
				p11 := pixelRGB(img, x+s, y+s)
				if maxChannelDiff(p00, p11) > sameTol {
					continue
				}
				if x+2*s < w && maxChannelDiff(p00, pixelRGB(img, x+2*s, y)) > sameTol {
					continue
				}
				if y+2*s < h && maxChannelDiff(p00, pixelRGB(img, x, y+2*s)) > sameTol {
					continue
				}

				lo, hi := canonicalPair(p00, p10)
				matches = append(matches, matchedSample{x: x, y: y, lo: lo, hi: hi})
				key := quantizePair(lo, hi)
				bucketCounts[key]++
				if _, ok := bucketRep[key]; !ok {
					bucketRep[key] = [2]rgb{lo, hi}
				}
			}
		}

		if totalSamples == 0 || len(matches) < 16 {
			continue
		}

		// Find the dominant 2-color pair across matching samples.
		var bestKey pairBucketKey
		bestCount := 0
		for k, cnt := range bucketCounts {
			if cnt > bestCount {
				bestCount = cnt
				bestKey = k
			}
		}
		rep := bucketRep[bestKey]
		repLo, repHi := rep[0], rep[1]

		var dominantMatches, flat1, flat2, flat3 int
		for _, m := range matches {
			if maxChannelDiff(m.lo, repLo) > pairTol || maxChannelDiff(m.hi, repHi) > pairTol {
				continue
			}
			dominantMatches++

			// Measure intra-tile flatness at offsets 1, 2, 3 to mathematically
			// exclude sub-8px micro-checkerboards (e.g., 4px tile matching at s=12).
			c0 := pixelRGB(img, m.x, m.y)
			if m.x+1 < w && m.y+1 < h &&
				maxChannelDiff(c0, pixelRGB(img, m.x+1, m.y)) <= sameTol &&
				maxChannelDiff(c0, pixelRGB(img, m.x, m.y+1)) <= sameTol {
				flat1++
			}
			if m.x+2 < w && m.y+2 < h &&
				maxChannelDiff(c0, pixelRGB(img, m.x+2, m.y)) <= sameTol &&
				maxChannelDiff(c0, pixelRGB(img, m.x, m.y+2)) <= sameTol {
				flat2++
			}
			if m.x+3 < w && m.y+3 < h &&
				maxChannelDiff(c0, pixelRGB(img, m.x+3, m.y)) <= sameTol &&
				maxChannelDiff(c0, pixelRGB(img, m.x, m.y+3)) <= sameTol {
				flat3++
			}
		}

		if dominantMatches < 16 {
			continue
		}
		borderRatio := float64(dominantMatches) / float64(totalSamples)
		pairPurity := float64(dominantMatches) / float64(len(matches))
		r1 := float64(flat1) / float64(dominantMatches)
		r2 := float64(flat2) / float64(dominantMatches)
		r3 := float64(flat3) / float64(dominantMatches)

		if borderRatio >= 0.30 && pairPurity >= 0.65 && r1 >= 0.65 && r2 >= 0.48 && r3 >= 0.34 {
			return true
		}
	}

	return false
}
