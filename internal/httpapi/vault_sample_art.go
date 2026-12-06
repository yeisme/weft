package httpapi

import (
	"image"
	"image/color"
	"image/draw"
	"math"
	"sort"
)

// Flat planes and curved silhouettes share a small, deterministic scanline renderer.
type canvas struct{ *image.RGBA }

func sheet(w, h int) canvas { return canvas{image.NewRGBA(image.Rect(0, 0, w, h))} }
func ink(rgb uint32) color.RGBA {
	return color.RGBA{uint8(rgb >> 16), uint8(rgb >> 8), uint8(rgb), 255}
}

func (c canvas) rect(rgb uint32, x0, y0, x1, y1 int) {
	draw.Draw(c, image.Rect(x0, y0, x1, y1), image.NewUniform(ink(rgb)), image.Point{}, draw.Src)
}

func (c canvas) oval(rgb uint32, x, y, rx, ry int) {
	for dy := -ry; dy <= ry; dy++ {
		v := float64(dy) / float64(ry)
		dx := int(float64(rx) * math.Sqrt(1-v*v))
		c.rect(rgb, x-dx, y+dy, x+dx+1, y+dy+1)
	}
}

func (c canvas) plane(rgb uint32, xy ...int) {
	minY, maxY := xy[1], xy[1]
	for i := 1; i < len(xy); i += 2 {
		minY = min(minY, xy[i])
		maxY = max(maxY, xy[i])
	}
	xs := make([]float64, 0, len(xy)/2)
	for y := minY; y < maxY; y++ {
		xs = xs[:0]
		yy := float64(y) + 0.5
		for i := 0; i < len(xy); i += 2 {
			j := (i + 2) % len(xy)
			a, b := xy[i+1], xy[j+1]
			if y < min(a, b) || y >= max(a, b) {
				continue
			}
			xs = append(xs, float64(xy[i])+(yy-float64(a))*float64(xy[j]-xy[i])/float64(b-a))
		}
		sort.Float64s(xs)
		for i := 0; i+1 < len(xs); i += 2 {
			c.rect(rgb, int(math.Ceil(xs[i])), y, int(math.Ceil(xs[i+1])), y+1)
		}
	}
}

func paintHead() *image.RGBA {
	c := sheet(512, 512)
	const (
		clay  = 0xC96B4B
		cream = 0xF2DFCE
		coal  = 0x24272E
	)
	c.plane(coal, 48, 462, 75, 390, 183, 335, 214, 312, 306, 315, 339, 347, 427, 386, 470, 462)
	c.plane(clay, 180, 342, 212, 315, 214, 246, 303, 252, 299, 325, 333, 350, 268, 389)
	c.plane(0x994D3C, 214, 253, 301, 247, 299, 300, 249, 331, 215, 311)
	c.oval(coal, 249, 172, 98, 111)
	c.oval(clay, 163, 215, 18, 29)
	c.oval(clay, 340, 213, 16, 29)
	c.plane(clay, 165, 165, 207, 115, 286, 113, 334, 154, 329, 231, 304, 275, 267, 300, 227, 293, 190, 258)
	c.plane(cream, 255, 131, 315, 140, 332, 164, 321, 226, 301, 261, 266, 281, 247, 266, 269, 239)
	c.plane(coal, 155, 176, 160, 107, 202, 72, 262, 53, 316, 79, 341, 118, 335, 164, 296, 137, 263, 147, 237, 131, 195, 158)
	c.plane(coal, 182, 187, 216, 181, 235, 191, 211, 192)
	c.plane(coal, 269, 185, 302, 177, 317, 185, 293, 189)
	c.plane(0x994D3C, 250, 187, 264, 225, 243, 226)
	c.plane(coal, 228, 249, 270, 245, 256, 253, 238, 253)
	c.plane(cream, 175, 342, 259, 387, 213, 411, 148, 357)
	c.plane(cream, 332, 344, 359, 357, 289, 407, 266, 387)
	return c.RGBA
}

func paintBody() *image.RGBA {
	c := sheet(512, 768)
	const (
		slate  = 0x52647A
		silver = 0xC4CDD8
		indigo = 0x2E3A4E
	)
	c.oval(indigo, 254, 109, 47, 63)
	c.plane(silver, 221, 77, 260, 54, 289, 75, 293, 123, 269, 161, 246, 160, 217, 125)
	c.plane(slate, 222, 137, 262, 163, 281, 140, 287, 175, 311, 187, 259, 223, 202, 191, 220, 175)
	c.plane(indigo, 177, 185, 221, 174, 261, 205, 301, 174, 350, 193, 333, 310, 300, 372, 305, 412, 184, 410, 194, 358, 167, 277)
	c.plane(slate, 178, 198, 221, 182, 260, 210, 249, 307, 205, 332, 183, 290)
	c.plane(silver, 265, 213, 303, 182, 335, 195, 311, 273, 257, 300)
	c.plane(slate, 178, 187, 142, 211, 118, 338, 102, 426, 115, 459, 135, 450, 158, 363, 192, 276)
	c.plane(indigo, 337, 189, 365, 210, 389, 320, 410, 416, 404, 454, 383, 457, 366, 413, 338, 333, 313, 276)
	c.plane(silver, 153, 217, 174, 202, 147, 323, 129, 357)
	c.plane(slate, 190, 386, 302, 379, 323, 431, 293, 539, 284, 692, 249, 714, 237, 535, 225, 463, 206, 548, 186, 701, 148, 710, 153, 533, 163, 447)
	c.plane(indigo, 226, 461, 246, 436, 272, 514, 265, 683, 249, 710, 238, 537)
	c.plane(silver, 175, 442, 211, 430, 187, 538, 167, 561)
	c.plane(indigo, 148, 694, 185, 687, 189, 720, 167, 732, 118, 730, 123, 716)
	c.plane(indigo, 249, 695, 285, 681, 297, 714, 319, 725, 315, 735, 258, 734)
	return c.RGBA
}

func paintCoat() *image.RGBA {
	c := sheet(512, 768)
	const (
		green = 0x1E8A6A
		gold  = 0xD4A84B
		pine  = 0x123D31
	)
	c.plane(pine, 161, 124, 218, 102, 294, 103, 359, 130, 394, 226, 453, 450, 401, 472, 349, 335, 389, 667, 302, 694, 238, 670, 184, 692, 115, 668, 160, 327, 105, 470, 54, 445, 108, 226)
	c.plane(green, 160, 137, 211, 111, 249, 194, 216, 352, 177, 651, 127, 665, 165, 327, 178, 217, 109, 422, 74, 420)
	c.plane(green, 276, 127, 316, 112, 352, 143, 340, 316, 372, 647, 307, 674, 233, 654, 237, 381, 243, 247)
	c.plane(0x36A583, 205, 95, 237, 86, 260, 136, 247, 216, 211, 177, 222, 160, 191, 149)
	c.plane(gold, 260, 136, 290, 85, 316, 98, 302, 149, 276, 156, 290, 174, 246, 242)
	c.plane(pine, 291, 103, 305, 108, 291, 146, 267, 156, 279, 167, 253, 205)
	c.rect(pine, 156, 336, 345, 360)
	c.rect(gold, 230, 337, 266, 359)
	c.rect(pine, 236, 342, 260, 354)
	for _, y := range []int{273, 306, 399, 448, 497} {
		c.oval(gold, 268, y, 5, 5)
	}
	c.plane(pine, 175, 399, 209, 386, 203, 401, 167, 420)
	c.plane(gold, 292, 390, 328, 405, 328, 410, 291, 395)
	return c.RGBA
}

func paintSilk() *image.RGBA {
	c := sheet(512, 512)
	const (
		violet = 0x7C5CBF
		lilac  = 0xD5C3F5
		night  = 0x231A3D
	)
	for layer := 0; layer < 6; layer++ {
		top := 66 + layer*43
		for x := 43; x < 469; x++ {
			t := float64(x-43) / 426
			wave := math.Sin(math.Pi * t)
			y := float64(top) + 66*math.Sin(2*math.Pi*t+0.25*float64(layer)) + 40*t
			width := int((53 + 6*math.Sin(4*math.Pi*t)) * wave)
			if width < 1 {
				continue
			}
			start := int(y)
			c.rect(night, x, start, x+1, start+width+1)
			c.rect(violet, x, start, x+1, start+3*width/4)
			c.rect(lilac, x, start+width/5, x+1, start+width/3)
		}
	}
	return c.RGBA
}

func paintLantern() *image.RGBA {
	c := sheet(512, 512)
	const (
		amber  = 0xF59E0B
		red    = 0xC83E3B
		bronze = 0x5C3B1E
	)
	for y := 44; y <= 174; y++ {
		for x := 183; x <= 329; x++ {
			v := math.Pow(float64(x-256)/67, 2) + math.Pow(float64(y-117)/72, 2)
			if v >= 0.81 && v <= 1 {
				c.SetRGBA(x, y, ink(bronze))
			}
		}
	}
	c.plane(bronze, 145, 186, 185, 162, 223, 127, 285, 127, 322, 162, 367, 186, 355, 202, 155, 202)
	c.plane(red, 165, 182, 214, 150, 246, 142, 218, 181)
	c.rect(amber, 156, 186, 356, 193)
	c.plane(bronze, 157, 196, 358, 196, 326, 388, 186, 388)
	c.plane(amber, 173, 204, 339, 204, 312, 374, 203, 374)
	c.plane(0xFFD67A, 220, 208, 267, 208, 262, 370, 232, 370)
	c.plane(0xFFF2CA, 237, 350, 244, 325, 258, 306, 260, 279, 282, 316, 289, 347, 275, 361, 249, 362)
	c.plane(bronze, 210, 197, 220, 196, 237, 377, 228, 377)
	c.plane(bronze, 291, 198, 302, 197, 288, 376, 278, 378)
	c.plane(red, 182, 385, 330, 385, 342, 410, 323, 423, 189, 423, 171, 410)
	c.rect(amber, 183, 394, 330, 400)
	c.plane(bronze, 198, 422, 309, 422, 331, 443, 325, 451, 188, 451, 181, 443)
	return c.RGBA
}

func paintStreet() *image.RGBA {
	c := sheet(768, 432)
	const (
		cyan  = 0x26C6DA
		pink  = 0xEC407A
		night = 0x111626
	)
	for y := 0; y < 432; y++ {
		for x := 0; x < 768; x++ {
			h := math.Exp(-math.Abs(float64(y-246)) / 85)
			left := math.Exp(-math.Abs(float64(x-202)) / 82)
			right := math.Exp(-math.Abs(float64(x-577)) / 75)
			c.SetRGBA(x, y, color.RGBA{uint8(17 + 26*h + 42*right*h), uint8(22 + 23*h + 49*left*h), uint8(38 + 35*h + 44*(right+left)*h), 255})
		}
	}
	for i := 0; i < 16; i++ {
		x := i * 49
		h := 40 + (i*73)%163
		c.rect(night, x, 245-h, x+43, 248)
		for y := 252 - h; y < 235; y += 18 {
			c.rect(0x4B4555, x+8, y, x+13, y+3)
		}
	}
	c.plane(0x161A29, 0, 55, 100, 85, 100, 269, 0, 318)
	c.plane(0x192232, 104, 115, 209, 144, 209, 253, 104, 272)
	c.plane(night, 768, 34, 625, 96, 625, 271, 768, 321)
	c.rect(cyan, 175, 119, 185, 228)
	c.rect(0xA8F3EB, 178, 122, 181, 216)
	c.rect(pink, 576, 133, 587, 239)
	c.rect(pink, 629, 119, 692, 125)
	for i := 0; i < 6; i++ {
		c.rect(cyan, 42, 146+i*15, 82, 149+i*15)
		c.rect(pink, 522, 174+i*9, 550, 177+i*9)
	}
	for i := 0; i < 125; i++ {
		y := 251 + (i*73)%181
		depth := float64(y-250) / 182
		spread := int(20 + 110*depth)
		offset := (i*103)%spread - spread/2
		x := 180 - int(85*depth) + offset
		tint := uint32(cyan)
		if i%2 == 1 {
			x = 581 + int(100*depth) + offset
			tint = pink
		}
		c.rect(tint, x, y, x+4+int(depth*float64(5+i%28)), y+1+i%2)
	}
	for i := 0; i < 65; i++ {
		x := (i * 137) % 768
		y := (i * 101) % 295
		c.plane(0x414354, x, y, x+1, y, x-4, y+12)
	}
	return c.RGBA
}
