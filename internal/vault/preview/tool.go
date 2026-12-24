package preview

import (
	"bytes"
	"context"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"time"

	"github.com/yeisme/weft/internal/vault/format"
)

var (
	errNoTool      = errors.New("tool not available")
	errToolTimeout = errors.New("tool took too long")
)

const (
	quickLook = "qlmanage"
	// A cover takes Quick Look well under two seconds. What takes ten will not come at all.
	quickLookTimeout = 10 * time.Second
)

// bench is a private folder in which one tool works on one file.
type bench struct {
	Dir string // empty but for In
	In  string // the file under a plain name with the right extension
}

// withTool gives the file to one of the computer's own programs: sips, qlmanage, afconvert or ffmpeg. The program gets
// fixed arguments, a folder of its own, no more environment than it needs, and Options.Timeout. use reads what it left
// in the folder; the folder is gone afterwards. It returns errNoTool when tools are off or this one is not installed.
func (m *Maker) withTool(ctx context.Context, tool string, src Source, args func(bench) []string, use func(bench, []byte) error) error {
	if m.opt.NoTools {
		return errNoTool
	}
	bin, err := m.opt.Look(tool)
	if err != nil {
		return errNoTool
	}
	limit := m.opt.Timeout
	if tool == quickLook {
		limit = min(limit, quickLookTimeout)
		select {
		case m.quick <- struct{}{}:
			defer func() { <-m.quick }()
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	select {
	case m.tools <- struct{}{}:
		defer func() { <-m.tools }()
	case <-ctx.Done():
		return ctx.Err()
	}
	dir, err := os.MkdirTemp(m.opt.TempDir, "preview-*")
	if err != nil {
		return err
	}
	defer os.RemoveAll(dir)
	b := bench{Dir: dir, In: filepath.Join(dir, "file"+toolExt(src))}
	if err := place(src.Path, b.In); err != nil {
		return err
	}
	run, cancel := context.WithTimeout(ctx, limit)
	defer cancel()
	cmd := exec.CommandContext(run, bin, args(b)...)
	cmd.Dir = dir
	cmd.Env = []string{"PATH=/usr/bin:/bin:/usr/sbin:/sbin", "HOME=" + os.Getenv("HOME"), "TMPDIR=" + dir, "LANG=en_US.UTF-8"}
	cmd.WaitDelay = 2 * time.Second
	ownGroup(cmd)
	var said limited
	cmd.Stdout, cmd.Stderr = &said, &said
	err = cmd.Run()
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if run.Err() != nil {
		return errToolTimeout
	}
	if err != nil {
		return err
	}
	return use(b, said.Bytes())
}

// toolExt takes the extension from the list, never from the file name: the name came with the file.
func toolExt(src Source) string {
	ext := format.Ext(src.Name)
	for _, e := range src.Format.Exts {
		if e == ext {
			return e
		}
	}
	if len(src.Format.Exts) > 0 {
		return src.Format.Exts[0]
	}
	return ""
}

// place puts the stored file into the bench. The stored object is read only, so a second name for it is enough; across
// volumes it is copied.
func place(from, to string) error {
	if os.Link(from, to) == nil {
		return nil
	}
	in, err := os.Open(from)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(to, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	if _, err = io.Copy(out, in); err != nil {
		_ = out.Close()
		return err
	}
	return out.Close()
}

// limited keeps the first 64 KiB of what a tool prints and drops the rest.
type limited struct{ bytes.Buffer }

func (l *limited) Write(p []byte) (int, error) {
	if room := 64<<10 - l.Len(); room > 0 {
		l.Buffer.Write(p[:min(room, len(p))])
	}
	return len(p), nil
}
