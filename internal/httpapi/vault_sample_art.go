package httpapi

import (
	"image"
	"image/color"
	"math"
)

// Plates are drawn in pixel coordinates. Distances determine edge coverage and
// surface normals determine the falloff from the virtual studio lights.
type pigment struct{ r, g, b float64 }

func tint(hex uint32) pigment {
	return pigment{float64(hex >> 16), float64(hex >> 8 & 255), float64(hex & 255)}
}
func (a pigment) mix(b pigment, t float64) pigment {
	t = clamp01(t)
	return pigment{a.r + (b.r-a.r)*t, a.g + (b.g-a.g)*t, a.b + (b.b-a.b)*t}
}
func (a pigment) gain(t float64) pigment { return pigment{a.r * t, a.g * t, a.b * t} }
func clamp01(v float64) float64          { return max(0, min(1, v)) }
func sq(v float64) float64               { return v * v }
func gauss(x, y float64) float64         { return math.Exp(-x*x - y*y) }

// The alpha channel stores subpixel coverage, including the outer silhouette.
type paintPixel struct {
	rgb   pigment
	alpha float64
}

func (p *paintPixel) layer(c pigment, coverage float64) {
	a := clamp01(coverage)
	if a == 0 {
		return
	}
	out := a + p.alpha*(1-a)
	p.rgb = p.rgb.mix(c, a/out)
	p.alpha = out
}
func (p *paintPixel) shape(c pigment, distance float64) { p.layer(c, .5-distance) }
func plate(w, h int, shade func(float64, float64, *paintPixel)) *image.RGBA {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			var p paintPixel
			shade(float64(x)+.5, float64(y)+.5, &p)
			// Fixed film grain, independent of draw order and stable across seed retries.
			v := uint32(x)*0x85ebca6b + uint32(y)*0xc2b2ae35
			v ^= v >> 16
			v *= 0x7feb352d
			v ^= v >> 15
			grain := float64(v&255)/85 - 1.5
			channel := func(c float64) uint8 { return uint8(min(255, max(0, c+grain))*p.alpha + .5) }
			img.SetRGBA(x, y, color.RGBA{channel(p.rgb.r), channel(p.rgb.g), channel(p.rgb.b), uint8(255*p.alpha + .5)})
		}
	}
	return img
}

// A gently roughened ellipsoid under an overhead strip light, with a rim on its shadow side.
func relief(p *paintPixel, x, y, cx, cy, rx, ry, angle float64, base pigment) {
	sn, cs := math.Sincos(angle)
	dx, dy := x-cx, y-cy
	u, v := (dx*cs+dy*sn)/rx, (dy*cs-dx*sn)/ry
	radius := math.Hypot(u, v)
	dist := (radius - 1) * min(rx, ry)
	if dist > .5 {
		return
	}
	z := math.Sqrt(max(0, 1-radius*radius))
	key := max(0, -.68*u-.4*v+.6*z)
	lit := base.gain(.25+.94*key+.25*math.Pow(max(0, u), 4)).mix(tint(0xffe4bd), .2*math.Pow(key, 9))
	p.shape(lit, dist)
}

// Height field for a clay life study. Paired hollows around the bridge and a
// softer break below the lower lip shape the cast shadow of the face.
func faceHeight(u, v float64) float64 {
	z := math.Sqrt(max(0, 1-u*u-v*v))
	eyes := gauss((u+.38)/.27, (v+.12)/.12) + gauss((u-.34)/.24, (v+.12)/.13)
	return z - .17*eyes + .15*gauss((u+.04)/.13, (v+.03)/.36) + .15*gauss((u+.10)/.18, (v-.18)/.095) + .065*gauss(u/.35, (v-.43)/.06) + .08*gauss(u/.42, (v-.78)/.17)
}
func paintHead() *image.RGBA {
	clay := tint(0xc17b58)
	return plate(512, 512, func(x, y float64, p *paintPixel) {
		if y < 452 {
			relief(p, x, y, 257, 445, 174, 88, -.04, clay)
			relief(p, x, y, 259, 332, 50, 91, .09, clay)
		}
		if y >= 451 && y < 469 {
			half := 134. - (y-451)*.2
			p.shape(tint(0x834929).gain(.7+.35*math.Cos((x-186)/83)), math.Abs(x-255)-half)
		}
		relief(p, x, y, 339, 218, 17, 32, .18, clay)
		v := (y - 205) / 135
		u := (x - 250 - 5*v) / (99 * (1 - .23*clamp01(v)))
		distance := (math.Hypot(u, v) - 1) * 94
		if distance > .5 {
			return
		}
		nx := (faceHeight(u-.004, v) - faceHeight(u+.004, v)) / .008
		ny := (faceHeight(u, v-.004) - faceHeight(u, v+.004)) / .011
		light := max(0, (-.84*nx-.42*ny+.43)/math.Sqrt(1+nx*nx+ny*ny))
		c := tint(0x492e2b).mix(tint(0xf3b382), light)
		// Brow, eyelids, nostrils and mouth follow the rounded surface.
		for _, eye := range []float64{-.38, .34} {
			d := (u - eye) / .21
			c = c.mix(tint(0x5c3932), .62*gauss(d, (v+.10+.037*(1-d*d))/.020))
		}
		c = c.mix(tint(0x472b25), .87*gauss((u+.17)/.048, (v-.214)/.022)+.64*gauss((u-.014)/.043, (v-.21)/.022))
		c = c.mix(tint(0x65413a), .85*gauss(u/.25, (v-.465+.017*math.Cos(u*17))/.013))
		p.shape(c, distance)
	})
}

func paintBody() *image.RGBA {
	pewter := tint(0x80959c)
	joint := tint(0x414b52)
	return plate(512, 768, func(x, y float64, p *paintPixel) {
		// A standing atelier figure with one leg bearing the weight, in three-quarter view.
		relief(p, x, y, 281, 499, 34, 104, .09, pewter)
		relief(p, x, y, 273, 594, 25, 25, 0, joint)
		relief(p, x, y, 263, 656, 22, 74, .16, pewter)
		relief(p, x, y, 217, 498, 41, 106, -.12, pewter)
		relief(p, x, y, 228, 595, 25, 28, 0, joint)
		relief(p, x, y, 223, 660, 25, 76, .07, pewter)
		relief(p, x, y, 207, 727, 33, 13, -.18, pewter)
		relief(p, x, y, 260, 721, 25, 12, -.06, pewter)
		relief(p, x, y, 254, 400, 65, 60, -.08, pewter)
		relief(p, x, y, 254, 321, 55, 70, .12, joint)
		relief(p, x, y, 254, 263, 80, 95, -.07, pewter)
		relief(p, x, y, 255, 171, 24, 42, -.1, pewter)
		relief(p, x, y, 249, 114, 41, 57, -.13, pewter)
		relief(p, x, y, 191, 216, 26, 29, 0, joint)
		relief(p, x, y, 173, 267, 22, 61, .23, pewter)
		relief(p, x, y, 160, 323, 18, 20, 0, joint)
		relief(p, x, y, 157, 369, 16, 50, .11, pewter)
		relief(p, x, y, 151, 426, 13, 22, .1, pewter)
		relief(p, x, y, 315, 209, 23, 26, 0, joint)
		relief(p, x, y, 330, 256, 20, 57, -.25, pewter)
		relief(p, x, y, 342, 307, 15, 19, 0, joint)
		relief(p, x, y, 342, 354, 15, 47, .03, pewter)
		relief(p, x, y, 339, 410, 12, 22, 0, pewter)
	})
}

func paintCoat() *image.RGBA {
	pine, emerald := tint(0x082e29), tint(0x51aa82)
	return plate(512, 768, func(x, y float64, p *paintPixel) {
		dy := y - 120
		u := x - 256
		if dy < -27 || dy > 565 {
			return
		}
		for _, side := range []float64{-1, 1} {
			relief(p, x, y, 256+side*113, 291, 31, 170, -side*.28, tint(0x28765c))
		}
		half := 72 + 23*gauss(0, (dy-32)/42) - 7*gauss(0, (dy-197)/59) + .105*max(0, dy-195)
		hem := 551 + 9*math.Cos(u/19) + 4*math.Sin(u/10)
		edge := max(math.Abs(u)-half, max(dy-hem, (-20+math.Abs(u)*.31)-dy))
		if edge > .5 {
			return
		}
		fold := .48 + .25*math.Cos(u/16+dy/132) + .12*math.Cos(u/8-dy/178) - .19*u/half
		weave := .021 * math.Sin(x*1.8) * math.Cos(y*2.1)
		c := pine.mix(emerald, fold+weave)
		// Crossed lapels, belt, welt pockets and paired brass buttons.
		seam := math.Abs(u + 18 - .045*dy)
		c = c.gain(1 - .38*gauss(seam/1.8, 0))
		lapel := math.Abs(u+.17*dy) - max(0, 49-.29*dy)
		if dy < 170 && lapel < 0 {
			c = pine.mix(emerald, .37+.36*math.Cos((u+dy*.36)/19))
			c = c.mix(tint(0x97b596), .42*gauss(lapel/2, 0))
		}
		if dy < 132 {
			collar := math.Abs(u) - max(0, 19-.14*dy)
			c = c.mix(tint(0x0c2422), clamp01(-collar))
			fold := math.Abs(math.Abs(u) - 44 + .22*dy)
			c = c.mix(tint(0xb0b29b), .52*gauss(fold/1.6, 0))
		}
		if dy > 190 && dy < 211 {
			c = c.gain(.68 + .26*gauss((dy-193)/3, 0))
			buckle := max(math.Abs(u+9)-16, math.Abs(dy-200)-9)
			c = c.mix(tint(0xb59658), clamp01(2-math.Abs(buckle)))
		}
		c = c.gain(1 - .5*gauss((math.Abs(u)-49)/16, (dy-252-.45*math.Abs(u))/2))
		for _, row := range []float64{132, 174, 242, 291} {
			d := math.Hypot(math.Abs(u+3)-23, dy-row)
			c = c.mix(tint(0xb79355).gain(.65+.5*gauss((math.Abs(u+3)-22)/2, (dy-row+1)/2)), clamp01(4-d))
		}
		p.shape(c, edge)
	})
}

func paintSilk() *image.RGBA {
	return plate(512, 512, func(x, y float64, p *paintPixel) {
		for lock := 0; lock < 5; lock++ {
			k := float64(lock)
			u := (x - 52 - 8*k) / (390 - 10*k)
			if u <= 0 || u >= 1 {
				continue
			}
			arch := math.Sin(math.Pi * u)
			center := 105 + 64*k + (57+6*k)*math.Sin((5.1+.33*k)*u+.82*k) + (56-20*k)*u
			width := (26 + 5*k) * math.Pow(arch, .72)
			strand := (y - center) / width
			edge := math.Abs(y-center) - width
			if edge > .5 {
				continue
			}
			// Fine parallel filaments bend with the entire lock; the highlight moves across them.
			sheen := gauss((u-.32-.10*math.Sin(2.3*k+strand))/.15, strand*.45)
			fibre := .5 + .5*math.Cos(strand*112+.7*math.Sin(u*13+k))
			c := tint(0x321b46).mix(tint(0x9972b5), .58*(1-strand*strand)+.2*fibre)
			c = c.mix(tint(0xf3cdef), sheen*(.24+.54*fibre))
			p.shape(c, edge)
		}
	})
}

func paintLantern() *image.RGBA {
	brass := tint(0xb48340)
	return plate(512, 512, func(x, y float64, p *paintPixel) {
		u := x - 256
		handle := math.Hypot(u/67, (y-124)/77)
		p.shape(brass.gain(.6+.48*math.Cos((x+y)/40)), math.Abs(handle-1)*67-3.1)
		// Curved brass cover, blown amber glass, vertical ribs and turned foot.
		for _, ring := range []struct{ y, rx, ry float64 }{{175, 79, 28}, {192, 100, 11}, {382, 74, 14}, {399, 65, 12}, {418, 82, 12}} {
			relief(p, x, y, 256, ring.y, ring.rx, ring.ry, 0, brass)
		}
		if y > 195 && y < 382 {
			v := (y - 195) / 187
			half := 80 - 15*v + 9*math.Sin(math.Pi*v)
			edge := math.Abs(u) - half
			glow := gauss(u/51, (y-318)/62)
			c := tint(0x693a23).mix(tint(0xffae38), .22+.78*glow)
			c = c.mix(tint(0xffedaf), .86*gauss((u-4*math.Sin(y/12))/(6+9*v), (y-323)/34))
			c = c.mix(tint(0xffdb8a), .5*gauss((u+half*.75)/3, 0))
			rib := math.Abs(math.Abs(u) - half*.62)
			c = c.mix(brass.gain(.43+.38*gauss((rib-3)/2, 0)), clamp01(5-rib))
			p.shape(c, edge)
		}
		relief(p, x, y, 256, 149, 11, 15, 0, brass)
	})
}

// A wet street narrows to the light at the vanishing point. The ground samples
// the sign colours through ripples whose spacing increases toward the viewer.
func paintStreet() *image.RGBA {
	cyan, magenta := tint(0x56e0d4), tint(0xea4d8f)
	return plate(768, 432, func(x, y float64, p *paintPixel) {
		horizon := 238.
		u := x - 402
		side := math.Abs(u)
		sky := tint(0x171932).mix(tint(0x6a788e), gauss(u/300, (y-horizon)/147))
		p.layer(sky, 1)
		facade := tint(0x203951)
		sign := cyan
		if u > 0 {
			facade = tint(0x41233e)
			sign = magenta
		}
		if y < horizon+side*.28 {
			// Building widths increase toward the frame edges. A little mist separates each row.
			depth := math.Log1p(side/32) * 4.6
			block := math.Floor(depth)
			panel := depth - block
			roof := horizon - side*(.64+.27*math.Sin(block*7.93))
			wall := facade.gain(.92+.32*panel).mix(sky, .62*math.Exp(-side/110))
			storey := (y - horizon) / (4 + .064*side)
			window := math.Sin(storey*math.Pi) * math.Sin(panel*math.Pi*3)
			wall = wall.mix(tint(0xecc198), .53*max(0, window-.28)*(.58+.42*math.Cos(block+storey)))
			glow := gauss((panel-.26)/.19, (y-(horizon-.27*side))/(10+.30*side))
			wall = wall.mix(sign, glow*.48)
			neon := max(math.Abs(panel-.26)*side*.19-(1+.013*side), math.Abs(y-horizon+.27*side)-(.13*side+2))
			wall = wall.mix(sign, clamp01(.5-neon))
			wall = wall.mix(tint(0xe3e6d5), .67*glow*max(0, math.Cos(y/(1+side*.006)))*math.Exp(-sq((panel-.26)/.06)))
			p.shape(wall, roof-y)
		} else {
			t := (y - horizon) / 194
			wave := math.Sin(118*math.Log1p(t)+.018*x) + .55*math.Sin(y*.73+x*.037)
			reflectX := u - wave*(4+18*t)
			road := tint(0x1b2338).mix(tint(0x69617e), .38*gauss(u/250, t*2))
			streak := .24 + .47*max(0, wave)
			road = road.mix(cyan, streak*gauss((reflectX+28+186*t)/(16+55*t), 0))
			road = road.mix(magenta, streak*gauss((reflectX-33-235*t)/(14+63*t), 0))
			p.layer(road, 1)
		}
		// Oblique rain in the near plane and humid backlight at street level.
		p.layer(tint(0xa8b8cc), .065*max(0, math.Cos(x*.63+y*.14))*max(0, math.Sin(x*.11-y*.09)))
		p.layer(tint(0xf1cbb6), .57*gauss(u/43, (y-horizon)/22))
	})
}

func paintCourtyard() *image.RGBA {
	return plate(768, 432, func(x, y float64, p *paintPixel) {
		paper := tint(0xcec9ab).mix(tint(0x899889), .46*y/432+.12*math.Sin(x/107))
		p.layer(paper, 1)
		// Overlapping ink washes, distant wooded ridges and the silhouette of a tiled roof.
		for i := 0; i < 3; i++ {
			d := float64(i)
			ridge := 89 + 35*d + 21*math.Sin(x/(71-11*d)+3*d) + 11*math.Sin(x/29+d) + 4*math.Cos(x/11)
			p.layer(tint(0x596f67), (.12+.055*d)*clamp01((y-ridge)/4))
		}
		u := (x - 437) / 142
		roof := 157 + 26*(1-u*u)
		if math.Abs(u) < 1.18 {
			p.shape(tint(0x526457), max(math.Abs(x-437)-133, max(roof-y, y-238)))
			p.shape(tint(0x384b47), max(math.Abs(x-437)-151, math.Abs(y-roof)-5))
			// A moon gate cuts into the moss-washed end wall.
			opening := math.Hypot((x-439)/29, (y-217)/30)
			p.layer(tint(0x405957).mix(paper, .65*gauss((x-431)/21, (y-222)/25)), clamp01((1-opening)*29))
			p.layer(tint(0x43514a), .8*clamp01(2-math.Abs(opening-1)*29))
			if y > roof && y < 239 {
				p.layer(tint(0x283e37), .59*clamp01(3-math.Abs(math.Mod(x, 44)-21)))
			}
		}
		// A receding plaster wall on either side and a broken reflection in the stone path.
		side := math.Abs(x - 414)
		base := 240 + side*.29
		top := 202 - side*.29 - 8*math.Sin(x/96)
		if x < 375 || x > 557 {
			stain := .16*math.Sin(x*.041+math.Sin(y*.05)) + .1*math.Sin(x*.137+y*.014)
			damp := clamp01((y - base + 29 + 18*stain) / 32)
			wall := tint(0xa4a58c).mix(tint(0x505f4b), damp*(.65+stain)).gain(.95 - .00064*side + .041*math.Cos(x*.091))
			p.shape(wall, max(top-y, y-base))
			eave := top - 10 + 4*math.Cos(x/42)
			p.shape(tint(0x394b45).gain(.85+.18*math.Cos(x*.67)), math.Abs(y-eave)-8)
		}
		if y > base || (y > 239 && x >= 375 && x <= 557) {
			d := max(0, (y-239)/193)
			row := math.Log1p(d*5) * 14
			stone := tint(0x6b7c71).mix(paper, .41*gauss((x-412)/(36+160*d), 0)+.07*math.Sin(row*7+x*.016))
			seam := math.Abs(math.Sin(row * math.Pi))
			width := 12 + d*85
			joint := math.Abs(math.Sin((x-416)/width + math.Floor(row)*1.57))
			stone = stone.gain(.82 + .18*clamp01(min(seam, joint)*7))
			wet := gauss((x-407+17*math.Sin(row))/(22+78*d), 0)
			stone = stone.mix(paper, .22*wet*(.62+.38*math.Cos(y*.63+x*.026)))
			p.layer(stone, 1)
		}
		// Arching willow bough and hanging leaves, darkest in the foreground.
		if x < 313 {
			branch := 24 + .0012*sq(x-167) - .14*x
			p.shape(tint(0x384b3c), math.Abs(y-branch)-max(1, 8-x*.025))
			strand := math.Mod(x+.067*y+3*math.Sin(y/24), 17) - 8
			end := 78 + 53*math.Cos(x*.083) + 36*math.Sin(x*.035)
			p.layer(tint(0x4d604c), .75*clamp01(1.4+1.8*math.Sin(y*.19)-math.Abs(strand))*clamp01(end-y))
		}
	})
}

func paintStudio() *image.RGBA {
	cool, warm := tint(0x439bbd), tint(0xe58152)
	return plate(540, 720, func(x, y float64, p *paintPixel) {
		// Split gels on cyclorama, dais, and three plaster studies: sphere, torus, cylinder.
		ambient := tint(0x171f34).mix(cool, .49*gauss((x-36)/201, (y-324)/317)).mix(warm, .56*gauss((x-477)/188, (y-404)/276))
		p.layer(ambient, 1)
		shadow := gauss((x-275)/192, (y-564)/40)
		p.layer(tint(0x121725), .66*shadow)
		plinth := math.Hypot((x-274)/180, (y-531)/47)
		if y >= 531 && y < 559 {
			p.shape(cool.mix(warm, clamp01((x-140)/286)).gain(.48), (math.Hypot((x-274)/180, max(0, (y-548)/30))-1)*54)
		}
		p.shape(cool.mix(warm, (x-60)/410).gain(.83), (plinth-1)*47)
		u, v := (x-324)/83, (y-426)/83
		r := math.Hypot(u, v)
		if r < 1.01 {
			z := math.Sqrt(max(0, 1-r*r))
			c := tint(0x403941).mix(cool, clamp01(-.84*u-.38*v+.26*z)).mix(warm, clamp01(.87*u-.32*v+.30*z))
			c = c.mix(tint(0xffddba), .4*gauss((u-.5)/.25, (v+.57)/.31))
			p.shape(c, (r-1)*83)
		}
		if y > 360 && y < 513 && x > 124 && x < 211 {
			n := (x - 167.5) / 44
			c := cool.mix(warm, clamp01((n+.03)*1.4)).gain(.42 + .49*math.Sqrt(max(0, 1-n*n)))
			p.layer(c, 1)
		}
		relief(p, x, y, 167.5, 360, 43.5, 12, 0, tint(0xb2a8aa))
		u = (x - 201 + .22*(y-265)) / 69
		v = (y - 271) / 93
		ring := math.Hypot(u, v)
		section := (ring - .74) / .26
		if math.Abs(section) < 1.05 && ring > 0 {
			z := math.Sqrt(max(0, 1-section*section))
			nx, ny := section*u/ring, section*v/ring
			c := tint(0x45404a).mix(cool, max(0, -nx*.91-ny*.36+z*.25)).mix(warm, max(0, nx*.85-ny*.47+z*.21))
			p.shape(c, (math.Abs(section)-1)*18)
		}
	})
}
