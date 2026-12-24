package cas

import (
	"io"
	"net/http"

	"github.com/yeisme/weft/internal/domain"
)

// Public readers only expose the original formats they already supported.
func PublicOriginal(b *domain.BlobMeta) bool {
	return b != nil && b.MediaKind == "image" && (IsRaster(b.MIME) || b.MIME == "image/svg+xml")
}

func HasPicture(b *domain.BlobMeta) bool {
	return b != nil && (b.Preview == domain.PreviewReady || b.Preview != "none" && PublicOriginal(b))
}

// ReadPicture is shared by bounded agent and MCP attachments. Older libraries
// may still have only the original raster while the upgrade is running.
func ReadPicture(root string, a domain.Asset, variant string, limit int64) ([]byte, string) {
	if root == "" || a.Blob == nil {
		return nil, ""
	}
	s, err := OpenReadOnly(root)
	if err != nil {
		return nil, ""
	}
	f, _, _, err := s.OpenDerived(a.BlobSHA256, variant)
	if err != nil && PublicOriginal(a.Blob) && (a.Blob.Preview == "" || a.Blob.Preview == domain.PreviewPending) {
		f, err = s.OpenObject(a.BlobSHA256)
	}
	if err != nil {
		return nil, ""
	}
	defer f.Close()
	raw, err := io.ReadAll(io.LimitReader(f, limit+1))
	if err != nil || len(raw) == 0 || int64(len(raw)) > limit {
		return nil, ""
	}
	m := http.DetectContentType(raw)
	if !IsRaster(m) {
		return nil, ""
	}
	return raw, m
}
