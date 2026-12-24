package ingest

import (
	"context"
	"image"
)

// SetCover makes img the preview of an asset that has none of its own, such as a saved link. It never replaces a preview
// that was made from the file itself.
//
// TODO(lane web)
func (s *Service) SetCover(_ context.Context, _ string, _ image.Image) error { return nil }
