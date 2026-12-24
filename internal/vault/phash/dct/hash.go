package dct

import (
	"image"
	"image/color"
	"math"
	"sort"

	xdraw "golang.org/x/image/draw"
)

const (
	dctSize = 32
	lowFreq = 8
)

var (
	dctCos   [dctSize][dctSize]float64
	dctScale [dctSize]float64
)

func init() {
	for u := 0; u < dctSize; u++ {
		if u == 0 {
			dctScale[u] = math.Sqrt(1.0 / float64(dctSize))
		} else {
			dctScale[u] = math.Sqrt(2.0 / float64(dctSize))
		}
		for x := 0; x < dctSize; x++ {
			dctCos[u][x] = math.Cos(math.Pi * float64(2*x+1) * float64(u) / float64(2*dctSize))
		}
	}
}

func ComputeDCT64(img image.Image) uint64 {
	if img == nil || img.Bounds().Dx() <= 0 || img.Bounds().Dy() <= 0 {
		return 0
	}
	b := img.Bounds()
	var gray [dctSize][dctSize]float64
	if b.Dx() >= dctSize && b.Dy() >= dctSize {
		sw, sh := b.Dx(), b.Dy()
		for dy := 0; dy < dctSize; dy++ {
			y0, y1 := b.Min.Y+(dy*sh)/dctSize, max(b.Min.Y+(dy*sh)/dctSize+1, b.Min.Y+((dy+1)*sh)/dctSize)
			for dx := 0; dx < dctSize; dx++ {
				x0, x1 := b.Min.X+(dx*sw)/dctSize, max(b.Min.X+(dx*sw)/dctSize+1, b.Min.X+((dx+1)*sw)/dctSize)
				var sum, cnt float64
				for y := y0; y < y1; y++ {
					for x := x0; x < x1; x++ {
						c := color.NRGBAModel.Convert(img.At(x, y)).(color.NRGBA)
						sum += (0.299*float64(c.R) + 0.587*float64(c.G) + 0.114*float64(c.B)) * (float64(c.A) / 255.0)
						cnt++
					}
				}
				if cnt > 0 {
					gray[dy][dx] = sum / cnt
				}
			}
		}
	} else {
		small := image.NewNRGBA(image.Rect(0, 0, dctSize, dctSize))
		xdraw.BiLinear.Scale(small, small.Bounds(), img, b, xdraw.Src, nil)
		for y := 0; y < dctSize; y++ {
			for x := 0; x < dctSize; x++ {
				c := color.NRGBAModel.Convert(small.At(x, y)).(color.NRGBA)
				gray[y][x] = (0.299*float64(c.R) + 0.587*float64(c.G) + 0.114*float64(c.B)) * (float64(c.A) / 255.0)
			}
		}
	}
	var rowDCT [dctSize][lowFreq]float64
	for y := 0; y < dctSize; y++ {
		for u := 0; u < lowFreq; u++ {
			var sum float64
			for x := 0; x < dctSize; x++ {
				sum += gray[y][x] * dctCos[u][x]
			}
			rowDCT[y][u] = dctScale[u] * sum
		}
	}
	var low [lowFreq][lowFreq]float64
	ac := make([]float64, 0, lowFreq*lowFreq-1)
	for v := 0; v < lowFreq; v++ {
		for u := 0; u < lowFreq; u++ {
			var sum float64
			for y := 0; y < dctSize; y++ {
				sum += rowDCT[y][u] * dctCos[v][y]
			}
			low[v][u] = dctScale[v] * sum
			if v != 0 || u != 0 {
				ac = append(ac, low[v][u])
			}
		}
	}
	sort.Float64s(ac)
	median := ac[len(ac)/2]
	var hash uint64
	for v := 0; v < lowFreq; v++ {
		for u := 0; u < lowFreq; u++ {
			if (v != 0 || u != 0) && low[v][u] > median {
				hash |= uint64(1) << uint(v*lowFreq+u)
			}
		}
	}
	return hash
}
