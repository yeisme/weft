package preview

import (
	"bytes"
	"context"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"math"

	xdraw "golang.org/x/image/draw"
)

type meshBounds struct{ lo, hi meshPoint }

func meshEmpty() meshBounds {
	return meshBounds{meshPoint{1e30, 1e30, 1e30}, meshPoint{-1e30, -1e30, -1e30}}
}
func (b *meshBounds) include(p meshPoint) {
	b.lo = meshPoint{min(b.lo.x, p.x), min(b.lo.y, p.y), min(b.lo.z, p.z)}
	b.hi = meshPoint{max(b.hi.x, p.x), max(b.hi.y, p.y), max(b.hi.z, p.z)}
}
func (b meshBounds) center() meshPoint {
	return meshPoint{(b.lo.x + b.hi.x) / 2, (b.lo.y + b.hi.y) / 2, (b.lo.z + b.hi.z) / 2}
}

func (m *docMesh) render(ctx context.Context, out *Result) error {
	bounds := meshEmpty()
	for _, f := range m.faces {
		bounds.include(f.a)
		bounds.include(f.b)
		bounds.include(f.c)
	}
	d := bounds.hi.sub(bounds.lo)
	extent := max(d.x, d.y, d.z)
	if extent < 1e-16 {
		out.Note = NoteDamaged
		return nil
	}
	// One scale for the whole turn and the cover, with the axis in the middle: the model must not grow and shrink as it
	// turns, nor jump when the cover makes way for the turn.
	center := bounds.center()
	const start = 0.57
	const step = 2 * math.Pi / TurnFrames
	turn := meshEmpty()
	for frame := range TurnFrames {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		b := m.reach(center, extent, start+float64(frame)*step)
		turn.include(b.lo)
		turn.include(b.hi)
	}
	turn.hi.x = max(turn.hi.x, -turn.lo.x)
	turn.lo.x = -turn.hi.x
	const w, h = 400, 300
	sheet := image.NewNRGBA(image.Rect(0, 0, w*TurnCols, h*TurnFrames/TurnCols))
	for frame := -1; frame < TurnFrames; frame++ {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		size, angle := 1, start+float64(frame)*step
		if frame < 0 {
			size, angle = 3, start
		}
		im := m.view(ctx, w*size, h*size, center, extent, angle, turn)
		if im == nil {
			out.Image = nil
			out.By = ""
			out.Note = NoteTooLarge
			return ctx.Err()
		}
		if frame < 0 {
			out.Image, out.By = im, "mesh"
		} else {
			at := image.Pt(frame%TurnCols*w, frame/TurnCols*h)
			draw.Draw(sheet, image.Rectangle{Min: at, Max: at.Add(image.Pt(w, h))}, im, image.Point{}, draw.Src)
		}
	}
	// Even values only: nobody sees the difference, and the file is a third smaller.
	for i, v := range sheet.Pix {
		if i%4 != 3 {
			sheet.Pix[i] = v &^ 1
		}
	}
	var b bytes.Buffer
	if e := png.Encode(&b, sheet); e != nil {
		return e
	}
	out.Files = map[string][]byte{FileTurntable: b.Bytes()}
	return nil
}

// meshTurn turns the model about its upright axis and tips it a little towards the camera.
func meshTurn(center meshPoint, extent float32, angle float64) func(meshPoint) meshPoint {
	sn, cs := float32(math.Sin(angle)), float32(math.Cos(angle))
	return func(p meshPoint) meshPoint {
		p = p.sub(center)
		x, z := (cs*p.x-sn*p.z)/extent, (sn*p.x+cs*p.z)/extent
		y := p.y / extent
		return meshPoint{x, 0.966*y - 0.259*z, 0.259*y + 0.966*z}
	}
}

func meshProject(p meshPoint) meshPoint {
	q := 1 / (3.3 - p.z)
	return meshPoint{p.x * q, -p.y * q, q}
}

// reach is how far the model extends on the picture plane from one side.
func (m *docMesh) reach(center meshPoint, extent float32, angle float64) meshBounds {
	rotate, b := meshTurn(center, extent, angle), meshEmpty()
	for _, f := range m.faces {
		b.include(meshProject(rotate(f.a)))
		b.include(meshProject(rotate(f.b)))
		b.include(meshProject(rotate(f.c)))
	}
	return b
}

// meshGround is where the axis meets the ground, as a share of the height of the picture. Every model stands on the same
// spot, so whoever shows it can put a plate there.
const meshGround = 0.8

// view draws the model standing on that spot, as large as fit, the space its whole turn takes, allows.
func (m *docMesh) view(ctx context.Context, w, h int, center meshPoint, extent float32, angle float64, fit meshBounds) image.Image {
	rotate := meshTurn(center, extent, angle)
	d := fit.hi.sub(fit.lo)
	if max(d.x, d.y) < 1e-12 {
		return nil
	}
	// The shadow lies where the model touches the ground, which is not where it ends in the picture.
	ground := center.y
	for _, f := range m.faces {
		ground = min(ground, f.a.y, f.b.y, f.c.y)
	}
	stand := meshProject(rotate(meshPoint{center.x, ground, center.z})).y
	scale := min(float32(w)*1.6/d.x, float32(h)*2*0.71/max(stand-fit.lo.y, 1e-9), float32(h)*2*0.15/max(fit.hi.y-stand, 1e-9))
	screen := func(p meshPoint) meshPoint {
		q := meshProject(p)
		return meshPoint{float32(w) + q.x*scale, float32(h)*2*meshGround + (q.y-stand)*scale, q.z}
	}
	im := image.NewRGBA(image.Rect(0, 0, w*2, h*2))
	depth := make([]float32, 4*w*h)
	foot := meshEmpty()
	for _, f := range m.faces {
		for _, p := range [...]meshPoint{f.a, f.b, f.c} {
			if p.y <= ground+0.05*extent {
				foot.include(screen(rotate(p)))
			}
		}
	}
	at, size := foot.center(), foot.hi.sub(foot.lo)
	at.x += float32(w) * 0.025
	rx := max(float32(w)*0.13, min(d.x*scale*0.44, size.x*0.62))
	ry := max(float32(h)/14, size.y*0.62)
	for y := max(0, int(at.y-3*ry)); y < min(h*2, int(at.y+3*ry)); y++ {
		for x := range 2 * w {
			dx := (float32(x) - at.x) / rx
			dy := (float32(y) - at.y) / ry
			a := uint8(61*math.Exp(-float64(dx*dx+dy*dy)*1.4) + 34*math.Exp(-float64(dx*dx+dy*dy*3)*3))
			im.SetRGBA(x, y, color.RGBA{0, 0, 0, a})
		}
	}
	// Bound overdraw even when every triangle covers the entire image.
	budget := int64(w*h) * 1200
	for i, f := range m.faces {
		if i%256 == 0 && ctx.Err() != nil {
			return nil
		}
		a, b, c := rotate(f.a), rotate(f.b), rotate(f.c)
		u, v := b.sub(a), c.sub(a)
		nx, ny, nz := u.y*v.z-u.z*v.y, u.z*v.x-u.x*v.z, u.x*v.y-u.y*v.x
		norm := float32(math.Sqrt(float64(nx*nx + ny*ny + nz*nz)))
		if norm == 0 {
			continue
		}
		if nz < 0 {
			norm = -norm
		}
		light := 0.61 + 0.56*max(0, (-0.56*nx+0.7*ny+0.44*nz)/norm) + 0.12*max(0, (0.8*nx+0.6*nz)/norm)
		shade := func(c byte) byte { return byte(min(255, float32(c)*light)) }
		ink := color.RGBA{shade(f.rgb[0]), shade(f.rgb[1]), shade(f.rgb[2]), 255}
		a, b, c = screen(a), screen(b), screen(c)
		u, v = b.sub(a), c.sub(a)
		area := u.x*v.y - u.y*v.x
		if area == 0 {
			continue
		}
		x0, x1 := max(0, int(min(a.x, b.x, c.x))), min(2*w-1, int(max(a.x, b.x, c.x)))
		y0, y1 := max(0, int(min(a.y, b.y, c.y))), min(2*h-1, int(max(a.y, b.y, c.y)))
		budget -= int64((x1 - x0 + 1) * (y1 - y0 + 1))
		if budget < 0 {
			return nil
		}
		for y := y0; y <= y1; y++ {
			dy := float32(y) + 0.5 - a.y
			for x := x0; x <= x1; x++ {
				dx := float32(x) + 0.5 - a.x
				s, t := (dx*v.y-dy*v.x)/area, (dy*u.x-dx*u.y)/area
				if s < 0 || t < 0 || s+t > 1 {
					continue
				}
				z := a.z + s*u.z + t*v.z
				j := y*2*w + x
				if z > depth[j] {
					depth[j] = z
					im.SetRGBA(x, y, ink)
				}
			}
		}
	}
	result := image.NewRGBA(image.Rect(0, 0, w, h))
	xdraw.ApproxBiLinear.Scale(result, result.Bounds(), im, im.Bounds(), draw.Src, nil)
	return result
}
