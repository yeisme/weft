package analyze

import "image"

type AlphaStats struct {
	HasAlpha         bool
	AlphaCoverage    float64
	EdgeFringeRatio  float64
	FakeAlphaSuspect bool
}

func AnalyzeAlpha(img image.Image) AlphaStats { return AnalyzeAlphaNRGBA(toNRGBA(img)) }

func AnalyzeAlphaNRGBA(img *image.NRGBA) AlphaStats {
	w, h := img.Bounds().Dx(), img.Bounds().Dy()
	total := w * h
	if total == 0 {
		return AlphaStats{}
	}
	var nonZero, fullOpaque, fringe int
	for y := 0; y < h; y++ {
		row := img.Pix[y*img.Stride : y*img.Stride+w*4]
		for x := 0; x < w; x++ {
			if a := row[x*4+3]; a > 0 {
				nonZero++
				if a == 255 {
					fullOpaque++
				} else {
					fringe++
				}
			}
		}
	}
	stats := AlphaStats{
		HasAlpha: fullOpaque < total, AlphaCoverage: float64(nonZero) / float64(total),
		EdgeFringeRatio: float64(fringe) / float64(total),
	}
	if !stats.HasAlpha {
		stats.FakeAlphaSuspect = detectFakeAlphaCheckerboard(img)
	}
	return stats
}

type rgb struct{ r, g, b uint8 }

func pixelRGB(img *image.NRGBA, x, y int) rgb {
	off := y*img.Stride + x*4
	return rgb{img.Pix[off], img.Pix[off+1], img.Pix[off+2]}
}

func absInt(v int) int {
	if v < 0 {
		return -v
	}
	return v
}

func maxChannelDiff(a, b rgb) int {
	return max(absInt(int(a.r)-int(b.r)), max(absInt(int(a.g)-int(b.g)), absInt(int(a.b)-int(b.b))))
}

func canonicalPair(a, b rgb) (rgb, rgb) {
	if 299*int(a.r)+587*int(a.g)+114*int(a.b) <= 299*int(b.r)+587*int(b.g)+114*int(b.b) {
		return a, b
	}
	return b, a
}

type pairBucketKey struct{ r0, g0, b0, r1, g1, b1 uint8 }
type matchedSample struct {
	x, y   int
	lo, hi rgb
}

func detectFakeAlphaCheckerboard(img *image.NRGBA) bool {
	w, h := img.Bounds().Dx(), img.Bounds().Dy()
	if w < 16 || h < 16 {
		return false
	}
	const minCell, maxCell, sameTol, diffMin, pairTol = 8, 32, 18, 18, 24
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
		marginX, marginY := max(min(w/4, 128), 2*s), max(min(h/4, 128), 2*s)
		var totalSamples int
		matches := make([]matchedSample, 0, 256)
		bucketCounts, bucketRep := make(map[pairBucketKey]int, 16), make(map[pairBucketKey][2]rgb, 16)
		for y := 0; y+s < h; y += stride {
			yBorder := y < marginY || y+s >= h-marginY
			for x := 0; x+s < w; x += stride {
				if !yBorder && x >= marginX && x+s < w-marginX {
					continue
				}
				totalSamples++
				p00, p10 := pixelRGB(img, x, y), pixelRGB(img, x+s, y)
				if maxChannelDiff(p00, p10) < diffMin {
					continue
				}
				p01 := pixelRGB(img, x, y+s)
				if maxChannelDiff(p00, p01) < diffMin || maxChannelDiff(p10, p01) > sameTol || maxChannelDiff(p00, pixelRGB(img, x+s, y+s)) > sameTol {
					continue
				}
				if (x+2*s < w && maxChannelDiff(p00, pixelRGB(img, x+2*s, y)) > sameTol) || (y+2*s < h && maxChannelDiff(p00, pixelRGB(img, x, y+2*s)) > sameTol) {
					continue
				}
				lo, hi := canonicalPair(p00, p10)
				matches = append(matches, matchedSample{x, y, lo, hi})
				key := pairBucketKey{lo.r >> 4, lo.g >> 4, lo.b >> 4, hi.r >> 4, hi.g >> 4, hi.b >> 4}
				bucketCounts[key]++
				if _, ok := bucketRep[key]; !ok {
					bucketRep[key] = [2]rgb{lo, hi}
				}
			}
		}
		if totalSamples == 0 || len(matches) < 16 {
			continue
		}
		var bestKey pairBucketKey
		bestCount := 0
		for k, cnt := range bucketCounts {
			if cnt > bestCount {
				bestCount, bestKey = cnt, k
			}
		}
		repLo, repHi := bucketRep[bestKey][0], bucketRep[bestKey][1]
		var dominantMatches, flat1, flat2, flat3 int
		for _, m := range matches {
			if maxChannelDiff(m.lo, repLo) > pairTol || maxChannelDiff(m.hi, repHi) > pairTol {
				continue
			}
			dominantMatches++
			c0 := pixelRGB(img, m.x, m.y)
			if m.x+1 < w && m.y+1 < h && maxChannelDiff(c0, pixelRGB(img, m.x+1, m.y)) <= sameTol && maxChannelDiff(c0, pixelRGB(img, m.x, m.y+1)) <= sameTol {
				flat1++
			}
			if m.x+2 < w && m.y+2 < h && maxChannelDiff(c0, pixelRGB(img, m.x+2, m.y)) <= sameTol && maxChannelDiff(c0, pixelRGB(img, m.x, m.y+2)) <= sameTol {
				flat2++
			}
			if m.x+3 < w && m.y+3 < h && maxChannelDiff(c0, pixelRGB(img, m.x+3, m.y)) <= sameTol && maxChannelDiff(c0, pixelRGB(img, m.x, m.y+3)) <= sameTol {
				flat3++
			}
		}
		if dominantMatches >= 16 &&
			float64(dominantMatches)/float64(totalSamples) >= 0.30 &&
			float64(dominantMatches)/float64(len(matches)) >= 0.65 &&
			float64(flat1)/float64(dominantMatches) >= 0.65 &&
			float64(flat2)/float64(dominantMatches) >= 0.48 &&
			float64(flat3)/float64(dominantMatches) >= 0.34 {
			return true
		}
	}
	return false
}
