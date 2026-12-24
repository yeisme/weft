package capture

import (
	"context"

	"github.com/yeisme/weft/internal/webpage"
	"github.com/yeisme/weft/pkg/apitypes"
)

// SavePage stores a page that has already been read as a card in the library, with its cover. A page that could not be read
// is stored as a bookmark: its address, its host, and why there is no text. An address that is saved already is not saved
// again: the result is that asset, with Deduplicated set.
//
// TODO(lane web)
func (s *Service) SavePage(ctx context.Context, p webpage.Page, req apitypes.CaptureURLRequest) (URLResult, error) {
	req.URL = p.URL
	return s.CaptureURL(ctx, req)
}
