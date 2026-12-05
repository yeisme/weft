package analyze

import (
	"fmt"
	"image"
	"sort"

	xdraw "golang.org/x/image/draw"
)

const paletteSampleDim = 64

type rgbSample struct {
	r, g, b uint8
}

type colorBox struct {
	samples []rgbSample
}

func (cb colorBox) channelRange() (channel int, span int) {
	if len(cb.samples) <= 1 {
		return 0, 0
	}
	minR, maxR := cb.samples[0].r, cb.samples[0].r
	minG, maxG := cb.samples[0].g, cb.samples[0].g
	minB, maxB := cb.samples[0].b, cb.samples[0].b
	for _, s := range cb.samples[1:] {
		if s.r < minR {
			minR = s.r
		}
		if s.r > maxR {
			maxR = s.r
		}
		if s.g < minG {
			minG = s.g
		}
		if s.g > maxG {
			maxG = s.g
		}
		if s.b < minB {
			minB = s.b
		}
		if s.b > maxB {
			maxB = s.b
		}
	}
	rr := int(maxR) - int(minR)
	rg := int(maxG) - int(minG)
	rb := int(maxB) - int(minB)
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
		sumR += uint64(s.r)
		sumG += uint64(s.g)
		sumB += uint64(s.b)
	}
	n := uint64(len(cb.samples))
	r := uint8((sumR + n/2) / n)
	g := uint8((sumG + n/2) / n)
	b := uint8((sumB + n/2) / n)
	return fmt.Sprintf("#%02X%02X%02X", r, g, b)
}

// ExtractPalette downsamples img to <=64x64 and applies median-cut quantization
// to return up to maxColors (typically 5) dominant uppercase "#RRGGBB" HEX colors.
// Transparent pixels (alpha < 16) are ignored unless the entire image is transparent.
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

	visible := make([]rgbSample, 0, dw*dh)
	fallback := make([]rgbSample, 0, dw*dh)
	for y := 0; y < dh; y++ {
		row := sampleImg.Pix[y*sampleImg.Stride : y*sampleImg.Stride+dw*4]
		for x := 0; x < dw; x++ {
			off := x * 4
			s := rgbSample{r: row[off], g: row[off+1], b: row[off+2]}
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
		bestIdx := -1
		bestSpan := 0
		bestChannel := 0
		for i, bx := range boxes {
			ch, span := bx.channelRange()
			if span > bestSpan && len(bx.samples) >= 2 {
				bestSpan = span
				bestChannel = ch
				bestIdx = i
			}
		}
		if bestIdx < 0 || bestSpan == 0 {
			break
		}

		target := boxes[bestIdx]
		sort.Slice(target.samples, func(i, j int) bool {
			switch bestChannel {
			case 0:
				return target.samples[i].r < target.samples[j].r
			case 1:
				return target.samples[i].g < target.samples[j].g
			default:
				return target.samples[i].b < target.samples[j].b
			}
		})
		mid := len(target.samples) / 2
		left := colorBox{samples: target.samples[:mid]}
		right := colorBox{samples: target.samples[mid:]}
		boxes[bestIdx] = left
		boxes = append(boxes, right)
	}

	// Order dominant buckets first (most pixels first, tie-break by HEX for determinism).
	sort.Slice(boxes, func(i, j int) bool {
		if len(boxes[i].samples) != len(boxes[j].samples) {
			return len(boxes[i].samples) > len(boxes[j].samples)
		}
		return boxes[i].averageHex() < boxes[j].averageHex()
	})

	out := make([]string, 0, len(boxes))
	seen := make(map[string]struct{}, len(boxes))
	for _, bx := range boxes {
		hexColor := bx.averageHex()
		if _, dup := seen[hexColor]; dup {
			continue
		}
		seen[hexColor] = struct{}{}
		out = append(out, hexColor)
	}
	return out
}
