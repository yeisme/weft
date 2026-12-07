// Package cas implements Weft's content-addressed local blob storage for the
// Asset Vault. Objects are stored immutably without file extensions under
// objects/sha256/<ab>/<cd>/<64hex> (mode 0444), derived artifacts live under
// derived/<ab>/<64hex>/, and staging writes use tmp/ on the same volume so
// promotion into objects/ is atomic.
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
)

const (
	// DefaultMaxBlobBytes caps a single ingested media blob at 512 MiB.
	DefaultMaxBlobBytes int64 = 512 << 20
	// DefaultMaxImagePixels rejects decompression bombs exceeding 120 MP.
	DefaultMaxImagePixels int64 = 120_000_000
)

// BlobInfo summarizes an immutable blob persisted in the CAS.
type BlobInfo struct {
	MediaKind  string
	DurationMS int64
	SHA256     string
	Size       int64
	MIME       string
	Width      int
	Height     int
	DedupeHit  bool
}

// Store manages the content-addressed storage layout under a vault root dir.
type Store struct {
	root      string
	maxBytes  int64
	maxPixels int64
}

// New initializes a CAS Store under rootDir (typically ${WEFT_DATA}/vault)
// using the default 512 MiB size cap and 120 MP image pixel cap.
func New(rootDir string) (*Store, error) {
	return NewWithLimits(rootDir, DefaultMaxBlobBytes, DefaultMaxImagePixels)
}

// NewWithLimits initializes a CAS Store with explicit byte and pixel caps.
// Non-positive limits fall back to DefaultMaxBlobBytes / DefaultMaxImagePixels.
func NewWithLimits(rootDir string, maxBytes, maxPixels int64) (*Store, error) {
	root := strings.TrimSpace(rootDir)
	if root == "" {
		return nil, domain.NewError(domain.ErrInvalidArgument, "vault root directory is required")
	}
	absRoot, err := filepath.Abs(root)
	if err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed to resolve vault root directory", err)
	}
	if maxBytes <= 0 {
		maxBytes = DefaultMaxBlobBytes
	}
	if maxPixels <= 0 {
		maxPixels = DefaultMaxImagePixels
	}

	s := &Store{
		root:      absRoot,
		maxBytes:  maxBytes,
		maxPixels: maxPixels,
	}
	for _, dir := range []string{
		filepath.Join(absRoot, "objects", "sha256"),
		filepath.Join(absRoot, "derived"),
		filepath.Join(absRoot, "tmp"),
	} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return nil, domain.WrapError(domain.ErrInternal, "failed to initialize vault directories", err)
		}
	}
	return s, nil
}

// OpenReadOnly initializes a read-only CAS handle without creating directories.
func OpenReadOnly(rootDir string) (*Store, error) {
	root := strings.TrimSpace(rootDir)
	if root == "" {
		return nil, domain.NewError(domain.ErrInvalidArgument, "vault root directory is required")
	}
	absRoot, err := filepath.Abs(root)
	if err != nil {
		return nil, domain.WrapError(domain.ErrInternal, "failed to resolve vault root directory", err)
	}
	return &Store{
		root:      absRoot,
		maxBytes:  DefaultMaxBlobBytes,
		maxPixels: DefaultMaxImagePixels,
	}, nil
}

// Root returns the vault root directory (for internal daemon wiring only;
// callers MUST NOT expose this path in HTTP responses or DTOs).
func (s *Store) Root() string {
	return s.root
}

// MaxBytes returns the configured maximum blob size in bytes.
func (s *Store) MaxBytes() int64 {
	return s.maxBytes
}

// MaxPixels returns the configured maximum image pixel count (width * height).
func (s *Store) MaxPixels() int64 {
	return s.maxPixels
}

// IsValidSHA256 reports whether hexDigest is a lowercase 64-char hex SHA-256 string.
func IsValidSHA256(hexDigest string) bool {
	if len(hexDigest) != 64 {
		return false
	}
	for i := 0; i < len(hexDigest); i++ {
		c := hexDigest[i]
		if !((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f')) {
			return false
		}
	}
	return true
}

// ObjectPath returns the canonical immutable object path
// objects/sha256/<ab>/<cd>/<64hex> (no extension).
func (s *Store) ObjectPath(sha256Hex string) (string, error) {
	if !IsValidSHA256(sha256Hex) {
		return "", domain.NewError(domain.ErrInvalidArgument, "invalid sha256 digest")
	}
	return filepath.Join(s.root, "objects", "sha256", sha256Hex[0:2], sha256Hex[2:4], sha256Hex), nil
}

// DerivedDir returns the derived artifact directory derived/<ab>/<64hex>/.
func (s *Store) DerivedDir(sha256Hex string) (string, error) {
	if !IsValidSHA256(sha256Hex) {
		return "", domain.NewError(domain.ErrInvalidArgument, "invalid sha256 digest")
	}
	return filepath.Join(s.root, "derived", sha256Hex[0:2], sha256Hex), nil
}

// Exists reports whether the blob object is present in CAS.
func (s *Store) Exists(sha256Hex string) bool {
	p, err := s.ObjectPath(sha256Hex)
	if err != nil {
		return false
	}
	info, err := os.Stat(p)
	return err == nil && info.Mode().IsRegular()
}

// Put streams r into a same-volume temporary file while hashing SHA-256,
// enforces the byte cap, validates supported image MIME and 120 MP
// decompression-bomb dimensions via image.DecodeConfig before full decode,
// fsyncs, sets mode 0444, and atomically promotes to objects/sha256/<ab>/<cd>/<64hex>.
// Duplicate or concurrent same-SHA puts converge safely onto one immutable blob.
func (s *Store) Put(r io.Reader) (BlobInfo, error) {
	return s.put(r, "", false)
}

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
	tmpPath := tmpFile.Name()
	tmpClosed := false
	cleanupTmp := true
	linkedToObject := false
	defer func() {
		if !tmpClosed {
			_ = tmpFile.Close()
		}
		if cleanupTmp {
			if !linkedToObject {
				_ = os.Chmod(tmpPath, 0o600)
			}
			_ = os.Remove(tmpPath)
		}
	}()

	hasher := sha256.New()
	mw := io.MultiWriter(hasher, tmpFile)
	// Read at most maxBytes+1 so payloads strictly exceeding maxBytes are detected without buffering.
	written, err := io.Copy(mw, io.LimitReader(r, s.maxBytes+1))
	if err != nil {
		var maxBytesErr *http.MaxBytesError
		if errors.As(err, &maxBytesErr) {
			return BlobInfo{}, domain.NewError(domain.ErrPayloadTooLarge, "media payload exceeds maximum allowed size").
				WithDetails(map[string]any{"max_bytes": s.maxBytes})
		}
		return BlobInfo{}, domain.WrapError(domain.ErrInvalidArgument, "failed to read media stream", err)
	}
	if written == 0 {
		return BlobInfo{}, domain.NewError(domain.ErrInvalidArgument, "media payload is empty")
	}
	if written > s.maxBytes {
		return BlobInfo{}, domain.NewError(domain.ErrPayloadTooLarge, "media payload exceeds maximum allowed size").
			WithDetails(map[string]any{"max_bytes": s.maxBytes})
	}

	if err := tmpFile.Sync(); err != nil {
		return BlobInfo{}, domain.WrapError(domain.ErrInternal, "failed to sync staged media blob", err)
	}

	// Inspect MIME + dimensions BEFORE full decode (decompression bomb guard).
	mimeType, width, height, err := s.inspectFile(tmpFile, hint, allowMedia)
	if err != nil {
		return BlobInfo{}, err
	}

	duration := int64(0)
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

	// Fast-path dedup check before linking.
	if info, statErr := os.Stat(dstPath); statErr == nil && info.Mode().IsRegular() {
		return BlobInfo{
			SHA256: digest,
			Size:   written,
			MIME:   mimeType, MediaKind: MediaKind(mimeType), DurationMS: duration,
			Width:     width,
			Height:    height,
			DedupeHit: true,
		}, nil
	}

	// Make staged file immutable (0444) before publishing into objects/.
	if err := os.Chmod(tmpPath, 0o444); err != nil {
		return BlobInfo{}, domain.WrapError(domain.ErrInternal, "failed to set immutable permissions on blob", err)
	}

	dedupeHit, usedLink, err := publishImmutable(tmpPath, dstPath)
	if err != nil {
		return BlobInfo{}, domain.WrapError(domain.ErrInternal, "failed to commit immutable media blob", err)
	}
	if !dedupeHit {
		if usedLink {
			linkedToObject = true
		} else {
			cleanupTmp = false
		}
		syncDirBestEffort(dstDir)
	}

	return BlobInfo{
		SHA256: digest,
		Size:   written,
		MIME:   mimeType, MediaKind: MediaKind(mimeType), DurationMS: duration,
		Width:     width,
		Height:    height,
		DedupeHit: dedupeHit,
	}, nil
}

// publishImmutable commits staged tmpPath into dstPath without replacing an
// already-published blob. Uses atomic hard link first so concurrent same-SHA
// puts preserve the original inode and report exact dedupeHit semantics, with
// atomic rename fallback on filesystems without hard-link support.
func publishImmutable(tmpPath, dstPath string) (dedupeHit bool, usedLink bool, err error) {
	linkErr := os.Link(tmpPath, dstPath)
	if linkErr == nil {
		return false, true, nil
	}
	if errors.Is(linkErr, os.ErrExist) {
		return true, false, nil
	}
	// Fallback for filesystems where hard links are unsupported.
	if renameErr := os.Rename(tmpPath, dstPath); renameErr != nil {
		if info, statErr := os.Stat(dstPath); statErr == nil && info.Mode().IsRegular() {
			return true, false, nil
		}
		return false, false, renameErr
	}
	return false, false, nil
}

// inspectImageFile sniffs magic bytes and runs image.DecodeConfig to enforce
// allowed MIME types (PNG, JPEG, GIF, WebP) and the 120 MP pixel cap without
// allocating full image pixel buffers.
func (s *Store) inspectImageFile(f *os.File) (string, int, int, error) {
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		return "", 0, 0, domain.WrapError(domain.ErrInternal, "failed to rewind staged media blob", err)
	}
	head := make([]byte, 512)
	n, err := io.ReadFull(f, head)
	if err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, io.ErrUnexpectedEOF) {
		return "", 0, 0, domain.WrapError(domain.ErrInvalidArgument, "failed to inspect media header", err)
	}
	head = head[:n]

	detectedMIME := detectAllowedImageMIME(head)
	if detectedMIME == "" {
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
	w := int64(cfg.Width)
	h := int64(cfg.Height)
	if w > s.maxPixels/h || w*h > s.maxPixels {
		return "", 0, 0, domain.NewError(domain.ErrPayloadTooLarge, fmt.Sprintf("image dimensions %dx%d exceed maximum pixel limit", cfg.Width, cfg.Height)).
			WithDetails(map[string]any{
				"width":      cfg.Width,
				"height":     cfg.Height,
				"max_pixels": s.maxPixels,
			})
	}
	return canonicalMIME, cfg.Width, cfg.Height, nil
}

func detectAllowedImageMIME(head []byte) string {
	// Explicit magic checks first to avoid any ambiguity.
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
	switch http.DetectContentType(head) {
	case "image/png", "image/jpeg", "image/gif", "image/webp":
		return http.DetectContentType(head)
	default:
		return ""
	}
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
	default:
		return ""
	}
}

// OpenObject opens an immutable blob read-only for streaming or analysis.
func (s *Store) OpenObject(sha256Hex string) (*os.File, error) {
	p, err := s.ObjectPath(sha256Hex)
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

// WriteDerivedAtomic atomically writes a derived file (e.g. thumb256.png,
// preview1024.jpg, analysis.v1.json) under derived/<ab>/<64hex>/<filename>
// using tmp/ on the same volume.
func (s *Store) WriteDerivedAtomic(sha256Hex, filename string, data []byte) error {
	if !isSafeDerivedFilename(filename) {
		return domain.NewError(domain.ErrInvalidArgument, "invalid derived artifact filename")
	}
	dir, err := s.DerivedDir(sha256Hex)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to create derived artifact directory", err)
	}

	tmpDir := filepath.Join(s.root, "tmp")
	if err := os.MkdirAll(tmpDir, 0o755); err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to prepare vault staging directory", err)
	}
	tmpFile, err := os.CreateTemp(tmpDir, "derived-*")
	if err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to create derived staging file", err)
	}
	tmpPath := tmpFile.Name()
	closed := false
	cleanup := true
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

	dstPath := filepath.Join(dir, filename)
	if err := os.Rename(tmpPath, dstPath); err != nil {
		return domain.WrapError(domain.ErrInternal, "failed to commit derived artifact", err)
	}
	cleanup = false
	syncDirBestEffort(dir)
	return nil
}

// OpenDerived opens a derived thumbnail/preview variant ("thumb256",
// "preview1024") or an explicit derived filename (e.g. "analysis.v1.json").
// For image variants without extension, it resolves .png or .jpg automatically.
func (s *Store) OpenDerived(sha256Hex, variant string) (*os.File, string, int64, error) {
	dir, err := s.DerivedDir(sha256Hex)
	if err != nil {
		return nil, "", 0, err
	}

	type candidate struct {
		name string
		mime string
	}
	var candidates []candidate
	switch variant {
	case "thumb256", "preview1024":
		candidates = []candidate{
			{name: variant + ".png", mime: "image/png"},
			{name: variant + ".jpg", mime: "image/jpeg"},
		}
	default:
		if !isSafeDerivedFilename(variant) {
			return nil, "", 0, domain.NewError(domain.ErrInvalidArgument, "invalid derived variant")
		}
		candidates = []candidate{{name: variant, mime: mimeFromExt(variant)}}
	}

	for _, c := range candidates {
		p := filepath.Join(dir, c.name)
		f, openErr := os.Open(p)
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

// DeleteBlob permanently removes an unreferenced blob object and its derived
// directory (used exclusively by 30-day mark-and-sweep GC).
func (s *Store) DeleteBlob(sha256Hex string) error {
	objPath, err := s.ObjectPath(sha256Hex)
	if err != nil {
		return err
	}
	derivedDir, err := s.DerivedDir(sha256Hex)
	if err != nil {
		return err
	}

	// Make writable before removing so Windows / strict read-only modes succeed.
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
	if name == "" || strings.ContainsAny(name, `/\`) || name == "." || name == ".." {
		return false
	}
	return filepath.Base(name) == name
}

func mimeFromExt(name string) string {
	switch strings.ToLower(filepath.Ext(name)) {
	case ".png":
		return "image/png"
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".json":
		return "application/json"
	default:
		return "application/octet-stream"
	}
}

func syncDirBestEffort(dir string) {
	f, err := os.Open(dir)
	if err != nil {
		return
	}
	_ = f.Sync()
	_ = f.Close()
}
