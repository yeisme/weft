package preview

import (
	"archive/zip"
	"errors"
	"io"
	"path"
	"strings"
)

// Many formats are zip files with a picture or readable parts inside. A bag reads them with one shared allowance, so a
// small file that unpacks to something huge runs out instead of filling memory.
type bag struct {
	files map[string]*zip.File
	names []string // in the order they are stored, folders left out
	left  int64
	close func() error
}

var (
	errTooMuch   = errors.New("unpacks to more than is allowed")
	errEncrypted = errors.New("encrypted")
)

func openBag(file string) (*bag, error) {
	r, err := zip.OpenReader(file)
	if err != nil {
		return nil, err
	}
	b := &bag{files: map[string]*zip.File{}, left: MaxInflate, close: r.Close}
	for _, f := range r.File {
		if len(b.names) == MaxEntries {
			break
		}
		name := path.Clean(strings.ReplaceAll(f.Name, `\`, "/"))
		if strings.HasSuffix(f.Name, "/") || name == "." || b.files[name] != nil {
			continue
		}
		b.files[name], b.names = f, append(b.names, name)
	}
	return b, nil
}

func (b *bag) has(name string) bool { return b.files[name] != nil }

// read unpacks one entry of at most limit bytes. A missing entry is nil without an error.
func (b *bag) read(name string, limit int64) ([]byte, error) {
	f := b.files[name]
	if f == nil {
		return nil, nil
	}
	if f.Flags&1 != 0 {
		return nil, errEncrypted
	}
	limit = min(limit, b.left)
	rc, err := f.Open()
	if err != nil {
		return nil, err
	}
	defer rc.Close()
	data, err := io.ReadAll(io.LimitReader(rc, limit+1)) // the size written in the file is not to be trusted
	if int64(len(data)) > limit {
		return nil, errTooMuch
	}
	b.left -= int64(len(data))
	return data, err
}
