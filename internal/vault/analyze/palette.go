package analyze

import (
	"fmt"
	"image"
	"sort"

	xdraw "golang.org/x/image/draw"
)

const paletteSampleDim = 64

type rgbSample struct{ r, g, b uint8 }
type colorBox struct{ samples []rgbSample }

func (cb colorBox) channelRange() (int, int) {
	if len(cb.samples) <= 1 {
		return 0, 0
	}
	s0 := cb.samples[0]
	minR, maxR, minG, maxG, minB, maxB := s0.r, s0.r, s0.g, s0.g, s0.b, s0.b
	for _, s := range cb.samples[1:] {
		minR, maxR = min(minR, s.r), max(maxR, s.r)
		minG, maxG = min(minG, s.g), max(maxG, s.g)
		minB, maxB = min(minB, s.b), max(maxB, s.b)
	}
	rr, rg, rb := int(maxR)-int(minR), int(maxG)-int(minG), int(maxB)-int(minB)
	if rr >= rg && rr >= rb {
		return 0, rr
	}
	if rg >= rr && rg >= rb {
		return 1, rg
	}
	return 2, rb
}

func (cb colorBox) averageHex() string {
	if len(cb.samples) == 0 {
		return "#000000"
	}
	var sumR, sumG, sumB uint64
	for _, s := range cb.samples {
		sumR, sumG, sumB = sumR+uint64(s.r), sumG+uint64(s.g), sumB+uint64(s.b)
	}
	n := uint64(len(cb.samples))
	return fmt.Sprintf("#%02X%02X%02X", uint8((sumR+n/2)/n), uint8((sumG+n/2)/n), uint8((sumB+n/2)/n))
}

func ExtractPalette(img image.Image, maxColors int) []string {
	if maxColors <= 0 {
		maxColors = paletteSize
	}
	nrgba := toNRGBA(img)
	sb := nrgba.Bounds()
	if sb.Dx() == 0 || sb.Dy() == 0 {
		return nil
	}
	dw, dh := fitDimensions(sb.Dx(), sb.Dy(), paletteSampleDim)
	sampleImg := nrgba
	if dw != sb.Dx() || dh != sb.Dy() {
		dst := image.NewNRGBA(image.Rect(0, 0, dw, dh))
		xdraw.BiLinear.Scale(dst, dst.Bounds(), nrgba, sb, xdraw.Over, nil)
		sampleImg = dst
	}
	visible, fallback := make([]rgbSample, 0, dw*dh), make([]rgbSample, 0, dw*dh)
	for y := 0; y < dh; y++ {
		row := sampleImg.Pix[y*sampleImg.Stride : y*sampleImg.Stride+dw*4]
		for x := 0; x < dw; x++ {
			off := x * 4
			s := rgbSample{row[off], row[off+1], row[off+2]}
			fallback = append(fallback, s)
			if row[off+3] >= 16 {
				visible = append(visible, s)
			}
		}
	}
	samples := visible
	if len(samples) == 0 {
		samples = fallback
	}
	if len(samples) == 0 {
		return nil
	}
	boxes := []colorBox{{samples: samples}}
	for len(boxes) < maxColors {
		bestIdx, bestSpan, bestCh := -1, 0, 0
		for i, bx := range boxes {
			if ch, span := bx.channelRange(); span > bestSpan && len(bx.samples) >= 2 {
				bestIdx, bestSpan, bestCh = i, span, ch
			}
		}
		if bestIdx < 0 || bestSpan == 0 {
			break
		}
		target := boxes[bestIdx]
		sort.Slice(target.samples, func(i, j int) bool {
			if bestCh == 0 {
				return target.samples[i].r < target.samples[j].r
			}
			if bestCh == 1 {
				return target.samples[i].g < target.samples[j].g
			}
			return target.samples[i].b < target.samples[j].b
		})
		mid := len(target.samples) / 2
		boxes[bestIdx] = colorBox{samples: target.samples[:mid]}
		boxes = append(boxes, colorBox{samples: target.samples[mid:]})
	}
	sort.Slice(boxes, func(i, j int) bool {
		if len(boxes[i].samples) != len(boxes[j].samples) {
			return len(boxes[i].samples) > len(boxes[j].samples)
		}
		return boxes[i].averageHex() < boxes[j].averageHex()
	})
	out, seen := make([]string, 0, len(boxes)), map[string]struct{}{}
	for _, bx := range boxes {
		if h := bx.averageHex(); true {
			if _, dup := seen[h]; !dup {
				seen[h] = struct{}{}
				out = append(out, h)
			}
		}
	}
	return out
}
