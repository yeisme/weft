package preview

import (
	"archive/tar"
	"bytes"
	"context"
	"errors"
	"image"
	_ "image/gif"
	_ "image/png"
	"io"
	"os"
	"path/filepath"
	"strings"

	"golang.org/x/image/draw"
	_ "golang.org/x/image/webp"
)

var documentPlans = map[string][]step{
	"txt": {docPlain}, "md": {docPlain}, "code": {docPlain}, "json": {docPlain},
	"rtf": {docPlain, docTool}, "html": {docPlain}, "mhtml": {docPlain},
	"csv": {docPlain}, "tsv": {docPlain},
	"docx": {docPackage, docTool}, "odt": {docPackage, docTool}, "doc": {docTool}, "pages": {docTool},
	"xlsx": {docPackage, docTool}, "ods": {docPackage, docTool}, "xls": {docTool}, "numbers": {docPackage, docTool},
	"pptx": {docPackage, docTool}, "odp": {docPackage, docTool}, "ppt": {docTool}, "key": {docPackage, docTool},
	"epub": {docPackage}, "pdf": {docPDF, docTool}, "zip": {docPackage}, "tar": {docTar},
	"otf": {docFont}, "ttf": {docFont}, "ttc": {docFont}, "woff": {docFont}, "woff2": {docClient},
	"obj": {docModel}, "stl": {docModel}, "ply": {docModel}, "gltf": {docModel}, "glb": {docModel},
	"blend": {docBlend}, "fbx": {docClient}, "3ds": {docClient}, "usdz": {docClient}, // qlmanage never comes back from a USDZ
}

func docClient(_ context.Context, _ *Maker, _ Source, out *Result) error {
	out.Note, out.Client = NoteNeedsTool, true
	return nil
}

func docRead(file string, n int64) ([]byte, error) {
	f, e := os.Open(file)
	if e != nil {
		return nil, e
	}
	defer f.Close()
	return io.ReadAll(io.LimitReader(f, n))
}

func docPicture(m *Maker, out *Result, data []byte, by string) bool {
	c, _, e := image.DecodeConfig(bytes.NewReader(data))
	if e != nil || c.Width <= 0 || c.Height <= 0 || int64(c.Width) > min(m.opt.MaxPixels, 40_000_000)/int64(c.Height) {
		return false
	}
	pic, _, e := image.Decode(bytes.NewReader(data))
	if e != nil {
		return false
	}
	if side := max(c.Width, c.Height); side > DisplayMax {
		dst := image.NewRGBA(image.Rect(0, 0, max(1, c.Width*DisplayMax/side), max(1, c.Height*DisplayMax/side)))
		draw.ApproxBiLinear.Scale(dst, dst.Bounds(), pic, pic.Bounds(), draw.Src, nil)
		pic = dst
	}
	out.Image, out.By = pic, by
	return true
}

// onPaper lays a page on white. The tools leave the part of a page that nothing was printed on transparent.
func onPaper(im image.Image) image.Image {
	if o, ok := im.(interface{ Opaque() bool }); ok && o.Opaque() {
		return im
	}
	b := im.Bounds()
	page := image.NewRGBA(image.Rect(0, 0, b.Dx(), b.Dy()))
	draw.Draw(page, page.Bounds(), image.White, image.Point{}, draw.Src)
	draw.Draw(page, page.Bounds(), im, b.Min, draw.Over)
	return page
}

func docTool(ctx context.Context, m *Maker, s Source, out *Result) error {
	// A package our own reader found too large or broken would only keep Quick Look busy until it is stopped.
	if out.Note == NoteEncrypted || s.Format.ID != "pdf" && (out.Note == NoteTooLarge || out.Note == NoteDamaged) {
		return nil
	}
	tool, by := quickLook, "quicklook"
	args := func(b bench) []string { return []string{"-t", "-s", "1600", "-o", b.Dir, b.In} }
	if s.Format.ID == "pdf" {
		tool, by, out.Client = "sips", "sips", true
		args = func(b bench) []string { return sipsArgs(b.In, "out.png", true) }
	}
	err := m.withTool(ctx, tool, s, args, func(b bench, _ []byte) error {
		file := b.In + ".png"
		if tool == "sips" {
			file = filepath.Join(b.Dir, "out.png")
		}
		data, e := docRead(file, 48<<20)
		if e != nil {
			return e
		}
		if !docPicture(m, out, data, by) {
			return errors.New("invalid document thumbnail")
		}
		out.Image = onPaper(out.Image)
		return nil
	})
	switch {
	case errors.Is(err, errToolTimeout):
		out.Note = NoteTimeout
	case err != nil && out.Note == "":
		out.Note = NoteNeedsTool
	}
	return ctx.Err()
}

func docTar(ctx context.Context, _ *Maker, s Source, out *Result) error {
	f, e := os.Open(s.Path)
	if e != nil {
		return e
	}
	defer f.Close()
	r := tar.NewReader(f)
	for i := 0; i <= MaxEntries; i++ {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		_, e = r.Next()
		if e == io.EOF {
			out.Facts.Entries = i
			return nil
		}
		if e != nil {
			out.Note = NoteDamaged
			return nil
		}
	}
	out.Note = NoteTooLarge
	return nil
}

type docParts struct {
	*bag
	out *Result
}

func (p docParts) get(name string) []byte {
	if p.left <= 0 {
		return nil
	}
	d, e := p.read(name, 32<<20)
	switch e {
	case errEncrypted:
		p.out.Note = NoteEncrypted
	case errTooMuch:
		p.left = 0
		p.out.Note = NoteTooLarge
	case nil:
		return d
	}
	return nil
}
func docPackage(ctx context.Context, m *Maker, s Source, out *Result) error {
	b, e := openBag(s.Path)
	if e != nil {
		if os.IsNotExist(e) || os.IsPermission(e) {
			return e
		}
		out.Note = NoteDamaged
		return nil
	}
	defer b.close()
	p := docParts{b, out}
	switch s.Format.ID {
	case "zip":
		out.Facts.Entries = len(b.names)
		return nil
	case "docx", "odt":
		docProperties(p.get("docProps/core.xml"), out)
		docProperties(p.get("meta.xml"), out)
		file := "word/document.xml"
		if s.Format.ID == "odt" {
			file = "content.xml"
		}
		out.Text = docParagraphs(p.get(file), out)
		out.Facts.Words = docWords(out.Text)
		return nil
	case "epub":
		docEPUB(p, m)
		return nil
	case "xlsx", "ods":
		docTables(p, s.Format.ID)
	case "pptx":
		docPresentation(p)
	case "odp":
		out.Text = docParagraphs(p.get("content.xml"), out)
	case "key":
		for _, name := range p.names {
			suffix, ok := strings.CutPrefix(name, "Index/Slide")
			if !ok || !strings.HasSuffix(suffix, ".iwa") {
				continue
			}
			number := strings.TrimPrefix(strings.TrimSuffix(suffix, ".iwa"), "-")
			if number == "" || number == "0" || docInt(number) > 0 {
				out.Facts.Slides++
			}
		}
	}
	for _, name := range p.names {
		if name == "preview.jpg" || name == "Thumbnails/thumbnail.png" || strings.HasPrefix(name, "docProps/thumbnail.") {
			if docPicture(m, out, p.get(name), "embedded") {
				break
			}
		}
	}
	return ctx.Err()
}
