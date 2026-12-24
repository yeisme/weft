// Package preview draws a picture of any file, and reads out its facts and its text.
//
// It is given an immutable file on disk and returns values. It does not know about the database, the content store
// or HTTP. Files are untrusted: every parser bounds what it reads, and nothing found in a file is ever run.
package preview

import (
	"context"
	"fmt"
	"image"
	"os"
	"os/exec"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/format"
)

const (
	// DisplayMax is the longest side of the picture a step returns. Callers scale it down for the smaller variants.
	DisplayMax = 2560
	// MaxText is how much text is kept, in bytes of UTF-8.
	MaxText = 2 << 20
	// MaxInflate bounds everything unpacked from one container, all entries together.
	MaxInflate = 256 << 20
	// MaxEntries bounds how many entries of a container are looked at.
	MaxEntries = 20000
)

// Why there is no picture. The interface turns these into a sentence.
const (
	NoteUnsupported  = "unsupported"   // nothing here knows how to draw this format
	NoteNeedsTool    = "needs_tool"    // another computer could: the system tool it takes is missing or switched off
	NoteMissingParts = "missing_parts" // the file points at other files that did not come with it
	NoteDamaged      = "damaged"       // the file does not hold together
	NoteTooLarge     = "too_large"
	NoteEncrypted    = "encrypted"
	NoteTimeout      = "timeout"
)

// Names of the extra files a step may return next to the picture.
const (
	FilePlay      = "play.m4a"      // a copy every browser can play, for sound it cannot
	FileTurntable = "turntable.png" // a full turn of a 3D model, transparent: TurnFrames views, 400 by 300 px, in rows of TurnCols
	FileStrip     = "strip.jpg"     // StripFrames moments of a film in one row, 240 px high, evenly spaced
	FileSheet     = "sheet.json"    // SheetData, for tables
	FileText      = "text.txt"      // written by the caller from Result.Text
)

// The views of FileTurntable. View 0 stands exactly as the model does on the cover: on its axis, at half the width and
// four fifths of the height.
const (
	TurnFrames = 24
	TurnCols   = 6
)

// StripFrames is how many moments FileStrip shows. Frame i is taken in the middle of the i-th tenth of the film.
const StripFrames = 10

// Source is the file to look at.
type Source struct {
	Path   string // the stored object: read only, no extension
	Name   string // the name it arrived with, may be empty
	Format format.Format
	Size   int64
}

// Result is everything one file gave. The zero value means nothing was found.
type Result struct {
	Image image.Image // nil when nothing could be drawn; at most DisplayMax on its longest side
	By    string      // how it was drawn: native, embedded, sips, quicklook, ffmpeg, glyphs, mesh or page

	Width, Height int   // of the picture or film itself, not of Image; already turned upright
	DurationMS    int64 //

	Facts domain.BlobFacts
	Text  string            // plain UTF-8 with \n line ends, at most MaxText bytes
	Files map[string][]byte // extra derived files, by the names above

	Client bool   // an open Studio window can draw what this computer could not
	Note   string // set only when Image is nil: one of the notes above
}

// SheetData is FileSheet: the head of every sheet, as text the way the table shows it.
type SheetData struct {
	Sheets []SheetHead `json:"sheets"` // at most 12
}

type SheetHead struct {
	Name     string            `json:"name"`
	Rows     int               `json:"rows"` // of the whole sheet, not only of Cells
	Cols     int               `json:"cols"`
	Cells    [][]string        `json:"cells"`              // at most 200 rows by 40 columns
	Formulas map[string]string `json:"formulas,omitempty"` // "B7" to "SUM(B2:B6)", only for cells in Cells
}

// Options sets the limits. The zero value works.
type Options struct {
	TempDir   string        // where tools get their copy of the file; default os.TempDir()
	MaxPixels int64         // larger pictures are left to the system tools; default 120 million
	NoTools   bool          // never start the computer's own tools
	Timeout   time.Duration // for one tool run; default 25 s, Quick Look never gets more than 10 s
	Parallel  int           // tool runs at once; default 2
	Look      func(string) (string, error)
}

// Maker draws previews. It is safe for concurrent use.
type Maker struct {
	opt   Options
	tools chan struct{}
	quick chan struct{} // Quick Look runs one at a time. It keeps at a damaged file until it is stopped, and nobody else may have to wait for that.
}

func New(opt Options) *Maker {
	if opt.TempDir == "" {
		opt.TempDir = os.TempDir()
	}
	if opt.MaxPixels <= 0 {
		opt.MaxPixels = 120_000_000
	}
	if opt.Timeout <= 0 {
		opt.Timeout = 25 * time.Second
	}
	if opt.Parallel <= 0 {
		opt.Parallel = 2
	}
	if opt.Look == nil {
		opt.Look = exec.LookPath
	}
	return &Maker{opt: opt, tools: make(chan struct{}, opt.Parallel), quick: make(chan struct{}, 1)}
}

// step looks at the file once and adds what it finds to out. A step that cannot draw sets out.Note and returns nil; the
// next step then has a go. It returns an error only when the file cannot be read or ctx is done.
type step func(ctx context.Context, m *Maker, src Source, out *Result) error

// planFor returns the steps for a format, best picture first. Formats without a plan are shown as a plain file.
func planFor(id string) []step {
	if p := mediaPlans[id]; p != nil {
		return p
	}
	return documentPlans[id]
}

// Make looks at one file. Steps run in order until one has drawn a picture; facts and text from every step that ran are
// kept. A parser that panics on a damaged file counts as one that could not draw.
func (m *Maker) Make(ctx context.Context, src Source) (Result, error) {
	var out Result
	for _, s := range planFor(src.Format.ID) {
		if err := ctx.Err(); err != nil {
			return out, err
		}
		if err := m.try(ctx, s, src, &out); err != nil {
			return out, err
		}
		if out.Image != nil {
			out.Note, out.Client = "", false
			break
		}
	}
	if len(out.Text) > MaxText {
		out.Text = clipUTF8(out.Text, MaxText)
	}
	if out.Image == nil && out.Note == "" {
		out.Note = NoteUnsupported
	}
	return out, nil
}

func (m *Maker) try(ctx context.Context, s step, src Source, out *Result) (err error) {
	defer func() {
		if r := recover(); r != nil {
			out.Image, out.Note = nil, NoteDamaged
			err = ctx.Err()
			_ = fmt.Sprint(r) // the content of a damaged file is not worth a log line
		}
	}()
	return s(ctx, m, src, out)
}

// clipUTF8 cuts s to at most n bytes without splitting a character.
func clipUTF8(s string, n int) string {
	for n > 0 && n < len(s) && s[n]&0xc0 == 0x80 {
		n--
	}
	return s[:min(n, len(s))]
}
