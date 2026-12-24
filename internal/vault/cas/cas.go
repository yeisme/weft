package cas

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	_ "golang.org/x/image/webp"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/format"
)

const (
	DefaultMaxBlobBytes   int64 = 512 << 20
	DefaultMaxImagePixels int64 = 120_000_000
)

type BlobInfo struct {
	MediaKind, SHA256, MIME, Format, Family string
	DurationMS, Size                        int64
	Width, Height                           int
	DedupeHit                               bool
}

type Store struct {
	root                string
	maxBytes, maxPixels int64
}

func New(rootDir string) (*Store, error) {
	return NewWithLimits(rootDir, DefaultMaxBlobBytes, DefaultMaxImagePixels)
}

func NewWithLimits(rootDir string, maxBytes, maxPixels int64) (*Store, error) {
	s, err := OpenReadOnly(rootDir)
	if err != nil {
		return nil, err
	}
	if maxBytes > 0 {
		s.maxBytes = maxBytes
	}
	if maxPixels > 0 {
		s.maxPixels = maxPixels
	}
	for _, sub := range []string{"objects/sha256", "derived", "tmp"} {
		if err := os.MkdirAll(filepath.Join(s.root, sub), 0o755); err != nil {
			return nil, domain.WrapError(domain.ErrInternal, "failed to initialize vault directories", err)
		}
	}
	return s, nil
}

func OpenReadOnly(rootDir string) (*Store, error) {
	root := strings.TrimSpace(rootDir)
	if root == "" {
		return nil, domain.NewError(domain.ErrInvalidArgument, "vault root directory is required")
	}
	absRoot, err := filepath.Abs(root)
	if err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed to resolve vault root directory", err)
	}
	return &Store{root: absRoot, maxBytes: DefaultMaxBlobBytes, maxPixels: DefaultMaxImagePixels}, nil
}

func (s *Store) Root() string     { return s.root }
func (s *Store) MaxBytes() int64  { return s.maxBytes }
func (s *Store) MaxPixels() int64 { return s.maxPixels }

func IsValidSHA256(h string) bool {
	if len(h) != 64 {
		return false
	}
	for i := 0; i < 64; i++ {
		if c := h[i]; !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f')) {
			return false
		}
	}
	return true
}

func (s *Store) ObjectPath(sha string) (string, error) {
	if !IsValidSHA256(sha) {
		return "", domain.NewError(domain.ErrInvalidArgument, "invalid sha256 digest")
	}
	return filepath.Join(s.root, "objects", "sha256", sha[:2], sha[2:4], sha), nil
}

func (s *Store) DerivedDir(sha string) (string, error) {
	if !IsValidSHA256(sha) {
		return "", domain.NewError(domain.ErrInvalidArgument, "invalid sha256 digest")
	}
	return filepath.Join(s.root, "derived", sha[:2], sha), nil
}

func (s *Store) Exists(sha string) bool {
	p, err := s.ObjectPath(sha)
	if err != nil {
		return false
	}
	info, err := os.Stat(p)
	return err == nil && info.Mode().IsRegular()
}

func (s *Store) Put(r io.Reader) (BlobInfo, error) { return s.put(r, "", false) }
func (s *Store) PutMedia(r io.Reader, filenameHint string) (BlobInfo, error) {
	return s.put(r, filenameHint, true)
}

func (s *Store) put(r io.Reader, hint string, allowMedia bool) (BlobInfo, error) {
	if r == nil {
		return BlobInfo{}, domain.NewError(domain.ErrInvalidArgument, "media reader is required")
	}
	tmpDir := filepath.Join(s.root, "tmp")
	if err := os.MkdirAll(tmpDir, 0o755); err != nil {
		return BlobInfo{}, domain.WrapError(domain.ErrInternal, "failed to prepare vault staging directory", err)
	}
	tmpFile, err := os.CreateTemp(tmpDir, "blob-*")
	if err != nil {
		return BlobInfo{}, domain.WrapError(domain.ErrInternal, "failed to create vault staging file", err)
	}
	tmpPath, tmpClosed, cleanupTmp, linked := tmpFile.Name(), false, true, false
	defer func() {
		if !tmpClosed {
			_ = tmpFile.Close()
		}
		if cleanupTmp {
			if !linked {
				_ = os.Chmod(tmpPath, 0o600)
			}
			_ = os.Remove(tmpPath)
		}
	}()
	hasher := sha256.New()
	written, err := io.Copy(io.MultiWriter(hasher, tmpFile), io.LimitReader(r, s.maxBytes+1))
	if err != nil {
		var maxBytesErr *http.MaxBytesError
		if errors.As(err, &maxBytesErr) {
			return BlobInfo{}, domain.NewError(domain.ErrPayloadTooLarge, "media payload exceeds maximum allowed size").WithDetails(map[string]any{"max_bytes": s.maxBytes})
		}
		return BlobInfo{}, domain.WrapError(domain.ErrInvalidArgument, "failed to read media stream", err)
	}
	if written == 0 {
		return BlobInfo{}, domain.NewError(domain.ErrInvalidArgument, "media payload is empty")
	}
	if written > s.maxBytes {
		return BlobInfo{}, domain.NewError(domain.ErrPayloadTooLarge, "media payload exceeds maximum allowed size").WithDetails(map[string]any{"max_bytes": s.maxBytes})
	}
	if err := tmpFile.Sync(); err != nil {
		return BlobInfo{}, domain.WrapError(domain.ErrInternal, "failed to sync staged media blob", err)
	}
	detected := format.Detect(tmpFile, written, hint)
	mimeType := detected.MIME
	var width, height int
	if !allowMedia {
		mimeType, width, height, err = s.inspectImageFile(tmpFile)
		if err != nil {
			return BlobInfo{}, err
		}
	} else if IsRaster(mimeType) {
		if cfg, _, e := image.DecodeConfig(io.NewSectionReader(tmpFile, 0, written)); e == nil {
			width, height = cfg.Width, cfg.Height
		}
	}
	var duration int64
	if mimeType == "audio/wav" {
		duration = wavDuration(tmpFile, written)
	}
	if err := tmpFile.Close(); err != nil {
		return BlobInfo{}, domain.WrapError(domain.ErrInternal, "failed to finalize staged media blob", err)
	}
	tmpClosed = true

	digest := hex.EncodeToString(hasher.Sum(nil))
	dstPath, err := s.ObjectPath(digest)
	if err != nil {
		return BlobInfo{}, err
	}
	dstDir := filepath.Dir(dstPath)
	if err := os.MkdirAll(dstDir, 0o755); err != nil {
		return BlobInfo{}, domain.WrapError(domain.ErrInternal, "failed to create blob directory", err)
	}
	info := BlobInfo{SHA256: digest, Size: written, MIME: mimeType, MediaKind: detected.Kind, Format: detected.ID, Family: string(detected.Family), DurationMS: duration, Width: width, Height: height}
	if st, statErr := os.Stat(dstPath); statErr == nil && st.Mode().IsRegular() {
		info.DedupeHit = true
		return info, nil
	}
	if err := os.Chmod(tmpPath, 0o444); err != nil {
		return BlobInfo{}, domain.WrapError(domain.ErrInternal, "failed to set immutable permissions on blob", err)
	}
	dedupeHit, usedLink, err := publishImmutable(tmpPath, dstPath)
	if err != nil {
		return BlobInfo{}, domain.WrapError(domain.ErrInternal, "failed to commit immutable media blob", err)
	}
	if !dedupeHit {
		if usedLink {
			linked = true
		} else {
			cleanupTmp = false
		}
		syncDirBestEffort(dstDir)
	}
	info.DedupeHit = dedupeHit
	return info, nil
}

func publishImmutable(tmpPath, dstPath string) (dedupeHit, usedLink bool, err error) {
	if linkErr := os.Link(tmpPath, dstPath); linkErr == nil {
		return false, true, nil
	} else if errors.Is(linkErr, os.ErrExist) {
		return true, false, nil
	}
	if renameErr := os.Rename(tmpPath, dstPath); renameErr != nil {
		if info, statErr := os.Stat(dstPath); statErr == nil && info.Mode().IsRegular() {
			return true, false, nil
		}
		return false, false, renameErr
	}
	return false, false, nil
}

func (s *Store) inspectImageFile(f *os.File) (string, int, int, error) {
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		return "", 0, 0, domain.WrapError(domain.ErrInternal, "failed to rewind staged media blob", err)
	}
	head := make([]byte, 512)
	n, err := io.ReadFull(f, head)
	if err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, io.ErrUnexpectedEOF) {
		return "", 0, 0, domain.WrapError(domain.ErrInvalidArgument, "failed to inspect media header", err)
	}
	if detectAllowedImageMIME(head[:n]) == "" {
		return "", 0, 0, domain.NewError(domain.ErrUnsupportedMedia, "unsupported media type; allowed formats are PNG, JPEG, GIF, and WebP")
	}
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		return "", 0, 0, domain.WrapError(domain.ErrInternal, "failed to rewind staged media blob", err)
	}
	cfg, format, err := image.DecodeConfig(f)
	if err != nil {
		return "", 0, 0, domain.WrapError(domain.ErrUnsupportedMedia, "invalid or corrupt image header", err)
	}
	canonicalMIME := formatToMIME(format)
	if canonicalMIME == "" {
		return "", 0, 0, domain.NewError(domain.ErrUnsupportedMedia, "unsupported image format")
	}
	if cfg.Width <= 0 || cfg.Height <= 0 {
		return "", 0, 0, domain.NewError(domain.ErrUnsupportedMedia, "image has non-positive dimensions")
	}
	w, h := int64(cfg.Width), int64(cfg.Height)
	if w > s.maxPixels/h || w*h > s.maxPixels {
		return "", 0, 0, domain.NewError(domain.ErrPayloadTooLarge, fmt.Sprintf("image dimensions %dx%d exceed maximum pixel limit", cfg.Width, cfg.Height)).
			WithDetails(map[string]any{"width": cfg.Width, "height": cfg.Height, "max_pixels": s.maxPixels})
	}
	return canonicalMIME, cfg.Width, cfg.Height, nil
}

func detectAllowedImageMIME(head []byte) string {
	switch {
	case len(head) >= 8 && bytes.Equal(head[:8], []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'}):
		return "image/png"
	case len(head) >= 3 && head[0] == 0xff && head[1] == 0xd8 && head[2] == 0xff:
		return "image/jpeg"
	case len(head) >= 6 && (bytes.Equal(head[:6], []byte("GIF87a")) || bytes.Equal(head[:6], []byte("GIF89a"))):
		return "image/gif"
	case len(head) >= 12 && bytes.Equal(head[:4], []byte("RIFF")) && bytes.Equal(head[8:12], []byte("WEBP")):
		return "image/webp"
	}
	if d := http.DetectContentType(head); IsRaster(d) {
		return d
	}
	return ""
}

func formatToMIME(format string) string {
	switch strings.ToLower(strings.TrimSpace(format)) {
	case "png":
		return "image/png"
	case "jpeg", "jpg":
		return "image/jpeg"
	case "gif":
		return "image/gif"
	case "webp":
		return "image/webp"
	}
	return ""
}

func (s *Store) OpenObject(sha string) (*os.File, error) {
	p, err := s.ObjectPath(sha)
	if err != nil {
		return nil, err
	}
	f, err := os.Open(p)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, domain.NewError(domain.ErrNotFound, "blob object not found")
		}
		return nil, domain.WrapError(domain.ErrInternal, "failed to open blob object", err)
	}
	return f, nil
}

func (s *Store) WriteDerivedAtomic(sha, filename string, data []byte) error {
	if !isSafeDerivedFilename(filename) {
		return domain.NewError(domain.ErrInvalidArgument, "invalid derived artifact filename")
	}
	dir, err := s.DerivedDir(sha)
	if err != nil {
		return err
	}
	tmpDir := filepath.Join(s.root, "tmp")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to create derived artifact directory", err)
	}
	if err := os.MkdirAll(tmpDir, 0o755); err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to prepare vault staging directory", err)
	}
	tmpFile, err := os.CreateTemp(tmpDir, "derived-*")
	if err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to create derived staging file", err)
	}
	tmpPath, closed, cleanup := tmpFile.Name(), false, true
	defer func() {
		if !closed {
			_ = tmpFile.Close()
		}
		if cleanup {
			_ = os.Remove(tmpPath)
		}
	}()
	if _, err := tmpFile.Write(data); err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to write derived artifact", err)
	}
	if err := tmpFile.Sync(); err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to sync derived artifact", err)
	}
	if err := tmpFile.Close(); err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to close derived artifact", err)
	}
	closed = true
	if err := os.Chmod(tmpPath, 0o644); err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to chmod derived artifact", err)
	}
	if err := os.Rename(tmpPath, filepath.Join(dir, filename)); err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to commit derived artifact", err)
	}
	cleanup = false
	base, ext, _ := strings.Cut(filename, ".")
	if (base == "display" || base == "thumb256" || base == "preview1024") && (ext == "png" || ext == "jpg") {
		old := "png"
		if ext == "png" {
			old = "jpg"
		}
		if err := os.Remove(filepath.Join(dir, base+"."+old)); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
	}
	syncDirBestEffort(dir)
	return nil
}

func (s *Store) OpenDerived(sha, variant string) (*os.File, string, int64, error) {
	dir, err := s.DerivedDir(sha)
	if err != nil {
		return nil, "", 0, err
	}
	type cand struct{ name, mime string }
	var cands []cand
	switch variant {
	case "text":
		variant = "text.txt"
	case "sheet":
		variant = "sheet.json"
	case "turntable":
		variant = "turntable.png"
	case "strip":
		variant = "strip.jpg"
	}
	if variant == "display" {
		cands = []cand{{"play.m4a", "audio/mp4"}, {"display.png", "image/png"}, {"display.jpg", "image/jpeg"}}
	} else if variant == "thumb256" || variant == "preview1024" {
		cands = []cand{{variant + ".png", "image/png"}, {variant + ".jpg", "image/jpeg"}}
	} else if !isSafeDerivedFilename(variant) {
		return nil, "", 0, domain.NewError(domain.ErrInvalidArgument, "invalid derived variant")
	} else {
		cands = []cand{{variant, mimeFromExt(variant)}}
	}
	for _, c := range cands {
		f, openErr := os.Open(filepath.Join(dir, c.name))
		if openErr != nil {
			if errors.Is(openErr, os.ErrNotExist) {
				continue
			}
			return nil, "", 0, domain.WrapError(domain.ErrInternal, "failed to open derived artifact", openErr)
		}
		info, statErr := f.Stat()
		if statErr != nil {
			_ = f.Close()
			return nil, "", 0, domain.WrapError(domain.ErrInternal, "failed to stat derived artifact", statErr)
		}
		return f, c.mime, info.Size(), nil
	}
	return nil, "", 0, domain.NewError(domain.ErrNotFound, "derived artifact not found")
}

func (s *Store) DeleteBlob(sha string) error {
	objPath, err := s.ObjectPath(sha)
	if err != nil {
		return err
	}
	derivedDir, err := s.DerivedDir(sha)
	if err != nil {
		return err
	}
	_ = os.Chmod(objPath, 0o600)
	if err := os.Remove(objPath); err != nil && !errors.Is(err, os.ErrNotExist) {
		return domain.WrapError(domain.ErrInternal, "failed to remove unreferenced blob object", err)
	}
	if err := os.RemoveAll(derivedDir); err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to remove derived artifacts", err)
	}
	return nil
}

func isSafeDerivedFilename(name string) bool {
	return name != "" && !strings.ContainsAny(name, `/\`) && name != "." && name != ".." && filepath.Base(name) == name
}

func mimeFromExt(name string) string {
	switch strings.ToLower(filepath.Ext(name)) {
	case ".png":
		return "image/png"
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".txt":
		return "text/plain; charset=utf-8"
	case ".json":
		return "application/json"
	}
	return "application/octet-stream"
}

func syncDirBestEffort(dir string) {
	if f, err := os.Open(dir); err == nil {
		_ = f.Sync()
		_ = f.Close()
	}
}
