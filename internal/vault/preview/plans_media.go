package preview

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/yeisme/weft/internal/vault/format"
	"golang.org/x/image/bmp"
	"golang.org/x/image/draw"
	"golang.org/x/image/tiff"
	_ "golang.org/x/image/webp"
)

var mediaPlans = func() map[string][]step {
	plans := map[string][]step{}
	add := func(ids string, steps ...step) {
		for _, id := range strings.Fields(ids) {
			plans[id] = steps
		}
	}
	add("jpeg png gif webp", mediaRead(photoFacts))
	add("svg", mediaRead(svgSize))
	add("tiff bmp ico icns tga", mediaRead(mediaPicture), mediaSips)
	add("heic avif", mediaRead(isoPhoto))
	add("jxl jp2 exr hdr dds", mediaRead(mediaPhotoSize), mediaSips)
	add("dng cr2 cr3 nef arw raf orf rw2 pef srw", mediaRead(mediaNegative))
	add("psd", mediaRead(psdPicture), mediaSips)
	add("sketch fig procreate kra xd", mediaArchive)
	add("affinity", mediaRead(affinityPicture))
	add("ai eps", mediaRead(mediaPDF), mediaQuickLook)
	add("mp4 mov 3gp mkv webm avi mpeg mts wmv flv", mediaRead(mediaFilm), mediaFrames, mediaQuickLook)
	add("m4a weba aac aiff caf alac wma", mediaRead(mediaSound), mediaPlay)
	return plans
}()

var mediaLE = binary.LittleEndian
var mediaBE = binary.BigEndian

// A child view cannot read beyond its parent, even for offsets relative to a nested header.
type mediaView struct {
	r       io.ReaderAt
	base, n int64
}

func mediaBytes(b []byte) mediaView { return mediaView{bytes.NewReader(b), 0, int64(len(b))} }

func (v mediaView) part(p, n int64) mediaView {
	if p < 0 || n < 0 || p > v.n || n > v.n-p {
		return mediaView{}
	}
	return mediaView{v.r, v.base + p, n}
}

func (v mediaView) after(p int64) mediaView { return v.part(p, v.n-p) }

func (v mediaView) reader() *io.SectionReader { return io.NewSectionReader(v.r, v.base, v.n) }

func (v mediaView) get(p, n int64) []byte {
	s := v.part(p, n)
	if s.n == 0 || n > 64<<20 {
		return nil
	}
	b := make([]byte, n)
	if _, err := s.r.ReadAt(b, s.base); err != nil {
		return nil
	}
	return b
}

func (v mediaView) word(p int64, size int, order binary.ByteOrder) int64 {
	b := v.get(p, int64(size))
	if b == nil {
		return 0
	}
	switch size {
	case 1:
		return int64(b[0])
	case 2:
		return int64(order.Uint16(b))
	case 4:
		return int64(order.Uint32(b))
	case 8:
		return int64(order.Uint64(b))
	}
	return 0
}

func (v mediaView) be(p int64, n int) int64 { return v.word(p, n, mediaBE) }

func (v mediaView) le(p int64, n int) int64 { return v.word(p, n, mediaLE) }

func mediaRead(fn func(context.Context, *Maker, Source, *Result, mediaView) error) step {
	return func(ctx context.Context, m *Maker, s Source, o *Result) error {
		f, err := os.Open(s.Path)
		if err != nil {
			return err
		}
		defer f.Close()
		st, err := f.Stat()
		if err != nil {
			return err
		}
		return fn(ctx, m, s, o, mediaView{f, 0, st.Size()})
	}
}

func (m *Maker) mediaFits(w, h int) bool {
	return w > 0 && h > 0 && int64(w) <= m.opt.MaxPixels/int64(h)
}

func (m *Maker) mediaDecode(v mediaView, kind string) (image.Image, string) {
	if v.n == 0 {
		return nil, NoteDamaged
	}
	c, k, err := image.DecodeConfig(v.reader())
	if err != nil {
		return nil, mediaDecodeNote(err)
	}
	if kind != "" && kind != k {
		return nil, NoteDamaged
	}
	if !m.mediaFits(c.Width, c.Height) {
		return nil, NoteTooLarge
	}
	im, _, err := image.Decode(v.reader())
	if err != nil {
		return nil, mediaDecodeNote(err)
	}
	return im, ""
}

func mediaDecodeNote(err error) string {
	var unsupported tiff.UnsupportedError
	if errors.As(err, &unsupported) || errors.Is(err, bmp.ErrUnsupported) {
		return NoteNeedsTool
	}
	return NoteDamaged
}

func mediaDraw(o *Result, im image.Image, by string, orientation int) {
	if im == nil {
		return
	}
	b := im.Bounds()
	w, h := b.Dx(), b.Dy()
	if d := max(w, h); d > DisplayMax {
		w, h = max(1, w*DisplayMax/d), max(1, h*DisplayMax/d)
		dst := image.NewNRGBA(image.Rect(0, 0, w, h))
		draw.ApproxBiLinear.Scale(dst, dst.Bounds(), im, b, draw.Src, nil)
		im = dst
		b = im.Bounds()
	}
	if orientation >= 2 && orientation <= 8 {
		rect := image.Rect(0, 0, w, h)
		if orientation >= 5 {
			rect = image.Rect(0, 0, h, w)
		}
		dst := image.NewNRGBA(rect)
		for y := range h {
			for x := range w {
				u, v := x, y
				switch orientation {
				case 2:
					u = w - 1 - x
				case 3:
					u, v = w-1-x, h-1-y
				case 4:
					v = h - 1 - y
				case 5:
					u, v = y, x
				case 6:
					u, v = h-1-y, x
				case 7:
					u, v = h-1-y, w-1-x
				case 8:
					u, v = y, w-1-x
				}
				dst.Set(u, v, im.At(b.Min.X+x, b.Min.Y+y))
			}
		}
		im = dst
	}
	o.Image, o.By = im, by
}

var mediaSips = mediaTool("sips")
var mediaQuickLook = mediaTool(quickLook)

func mediaPDF(ctx context.Context, m *Maker, s Source, o *Result, v mediaView) error {
	if string(v.get(0, 5)) == "%PDF-" {
		s.Format, _ = format.ByID("pdf")
		err := mediaSips(ctx, m, s, o)
		if o.Image != nil {
			o.Image = onPaper(o.Image)
		}
		return err
	}
	return nil
}

func mediaPlay(ctx context.Context, m *Maker, s Source, o *Result) error {
	switch s.Format.ID {
	case "alac", "aiff", "caf", "wma":
	default:
		if o.Facts.AudioCodec != "ALAC" {
			return nil
		}
	}
	if o.DurationMS > 1800000 {
		o.Note = NoteTooLarge
		return nil
	}
	if s.Format.ID == "alac" {
		s.Format, _ = format.ByID("m4a")
	}
	for _, tool := range []string{"afconvert", "ffmpeg"} {
		if err := mediaTool(tool)(ctx, m, s, o); err != nil {
			return err
		}
		if len(o.Files) > 0 {
			break
		}
	}
	return nil
}

// mediaFrames draws the cover of a film, then a strip of moments along it. A film that only gives a cover is fine.
func mediaFrames(ctx context.Context, m *Maker, s Source, o *Result) error {
	if err := mediaTool("ffmpeg")(ctx, m, s, o); err != nil || o.Image == nil || o.DurationMS < 1000 {
		return err
	}
	gap := float64(o.DurationMS) / 1000 / StripFrames
	_ = m.withTool(ctx, "ffmpeg", s, func(b bench) []string {
		args := []string{"-nostdin", "-v", "error"}
		join := ""
		for i := range StripFrames {
			if gap > 20 {
				args = append(args, "-noaccurate_seek") // the nearest key frame will do, and saves decoding minutes of film
			}
			args = append(args, "-protocol_whitelist", "file", "-ss", fmt.Sprintf("%.3f", (float64(i)+.5)*gap), "-i", b.In)
			join += fmt.Sprintf("[%d:v:0]scale=-2:240:flags=bicubic,setsar=1[f%d];", i, i)
		}
		for i := range StripFrames {
			join += fmt.Sprintf("[f%d]", i)
		}
		join += fmt.Sprintf("hstack=inputs=%d[strip]", StripFrames)
		return append(args, "-filter_complex", join, "-map", "[strip]", "-frames:v", "1", "-q:v", "5", "-map_metadata", "-1", filepath.Join(b.Dir, FileStrip))
	}, func(b bench, _ []byte) error {
		data, err := docRead(filepath.Join(b.Dir, FileStrip), 4<<20)
		if err != nil {
			return err
		}
		if c, kind, err := image.DecodeConfig(bytes.NewReader(data)); err != nil || kind != "jpeg" || c.Height != 240 || c.Width%StripFrames != 0 {
			return errTooMuch
		}
		o.Files = map[string][]byte{FileStrip: data}
		return nil
	})
	return ctx.Err()
}

const sipsProfile = "/System/Library/ColorSync/Profiles/sRGB Profile.icc"

// sipsArgs asks for a PNG in sRGB. Go ignores colour profiles, so a phone photo handed over in its own colours would come
// out dull. fit scales the longest side to DisplayMax; it enlarges as well, which only drawings gain from.
func sipsArgs(in, out string, fit bool) []string {
	args := []string{"-s", "format", "png"}
	if fit {
		args = append(args, "--resampleHeightWidthMax", strconv.Itoa(DisplayMax))
	}
	if _, err := os.Stat(sipsProfile); err == nil {
		args = append(args, "--matchTo", sipsProfile)
	}
	return append(args, in, "--out", out)
}

func mediaTool(tool string) step { return mediaOrientedTool(tool, 1) }

func mediaOrientedTool(tool string, orientation int) step {
	return func(ctx context.Context, m *Maker, s Source, o *Result) error {
		sound := s.Format.Family == format.Audio
		name, by := "out.png", tool
		if sound {
			name = FilePlay
		}
		err := m.withTool(ctx, tool, s, func(b bench) []string {
			dst := filepath.Join(b.Dir, name)
			switch tool {
			case "sips":
				side := max(o.Width, o.Height)
				return sipsArgs(b.In, dst, side == 0 || side > DisplayMax || s.Format.ID == "pdf")
			case quickLook:
				name, by = filepath.Base(b.In)+".png", "quicklook"
				return []string{"-t", "-s", "1600", "-o", b.Dir, b.In}
			case "afconvert":
				return []string{"-f", "m4af", "-d", "aac", "-b", "192000", b.In, dst}
			default:
				args := []string{"-nostdin", "-v", "error", "-protocol_whitelist", "file"}
				if sound {
					return append(args, "-i", b.In, "-vn", "-c:a", "aac", "-b:a", "192k", "-fs", "67108864", "-map_metadata", "-1", dst)
				}
				return append(args, "-ss", fmt.Sprintf("%.3f", min(5, float64(o.DurationMS)/10000)), "-i", b.In, "-frames:v", "1", "-vf", "scale=min(2560\\,iw):min(2560\\,ih):force_original_aspect_ratio=decrease:force_divisible_by=2:flags=bicubic", "-map_metadata", "-1", dst)
			}
		}, func(b bench, _ []byte) error {
			file := filepath.Join(b.Dir, name)
			st, err := os.Lstat(file)
			if err != nil || !st.Mode().IsRegular() || st.Size() <= 0 || st.Size() > 64<<20 {
				return errTooMuch
			}
			data, err := os.ReadFile(file)
			if err != nil {
				return err
			}
			if sound {
				if len(data) < 12 || string(data[4:8]) != "ftyp" {
					return io.ErrUnexpectedEOF
				}
				var check Result
				mediaISO(mediaBytes(data), &check, nil)
				hasData := false
				left := mediaBoxes(MaxEntries)
				left.walk(mediaBytes(data), func(tag string, b mediaView) {
					if tag == "mdat" && b.n > 0 {
						hasData = true
					}
				})
				if !hasData || check.DurationMS <= 0 || check.DurationMS > 1800000 || check.Facts.AudioCodec != "AAC" {
					return io.ErrUnexpectedEOF
				}
				o.Files = map[string][]byte{FilePlay: data}
				o.Note = ""
				return nil
			}
			im, _ := m.mediaDecode(mediaBytes(data), "png")
			if im == nil {
				return io.ErrUnexpectedEOF
			}
			// Some system decoders have already rotated the pixels.
			if orientation >= 5 && o.Width != o.Height && o.Width > 0 && o.Height > 0 && (im.Bounds().Dx() > im.Bounds().Dy()) == (o.Width > o.Height) {
				orientation = 1
			}
			mediaDraw(o, im, by, orientation)
			return nil
		})
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if err != nil {
			switch {
			case errors.Is(err, errToolTimeout):
				o.Note = NoteTimeout
			case o.Note == NoteTimeout || o.Note == NoteDamaged || o.Note == NoteTooLarge:
			case !errors.Is(err, errNoTool):
				o.Note = NoteUnsupported
			case o.Note == "":
				o.Note = NoteNeedsTool
			}
			if tool == quickLook && s.Format.Family == format.Video && s.Format.Browser != format.No {
				o.Client = true
			}
		}
		return nil
	}
}
