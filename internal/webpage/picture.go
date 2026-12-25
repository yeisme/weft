package webpage

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"image"
	_ "image/gif"  // decoded for covers and icons
	_ "image/jpeg" //
	"image/png"
	"net/http"
	"net/url"

	"golang.org/x/image/draw"
	_ "golang.org/x/image/webp"

	"github.com/yeisme/weft/internal/domain"
)

const (
	maxCoverBytes = 8 << 20
	maxCoverSide  = 1600
	minCoverSide  = 48 // smaller pictures are dots and counters, not covers
	maxPixels     = 40_000_000
	maxIconBytes  = 1 << 20
	maxIconURL    = 12 << 10
)

// Cover downloads the picture a page wants to be shown with, scaled to at most 1600 pixels.
func (r *reader) Cover(ctx context.Context, p Page) (image.Image, error) {
	if p.CoverURL == "" {
		return nil, nil
	}
	data, err := r.download(ctx, p.CoverURL, "image/webp,image/png,image/jpeg,image/gif", maxCoverBytes)
	if err != nil || data == nil {
		return nil, err
	}
	return decodePicture(data, minCoverSide, maxCoverSide)
}

// Icon returns the site's icon as a data: URL of at most 12 KB. A larger picture is scaled down; an answer that is not a
// picture, such as an error page, gives nothing.
func (r *reader) Icon(ctx context.Context, p Page) string {
	if p.IconURL == "" {
		return ""
	}
	data, err := r.download(ctx, p.IconURL, "image/svg+xml,image/png,image/*;q=0.8", maxIconBytes)
	if err != nil {
		return ""
	}
	kind := pictureKind(data)
	if kind == "" {
		return ""
	}
	if address := dataURL(kind, data); len(address) <= maxIconURL {
		return address
	}
	if kind == "image/x-icon" {
		data = pngInIcon(data)
	}
	for _, side := range []int{64, 32} {
		img, err := decodePicture(data, 1, side)
		if err != nil || img == nil {
			return ""
		}
		var b bytes.Buffer
		if png.Encode(&b, img) != nil {
			return ""
		}
		if address := dataURL("image/png", b.Bytes()); len(address) <= maxIconURL {
			return address
		}
	}
	return ""
}

func dataURL(kind string, data []byte) string {
	return "data:" + kind + ";base64," + base64.StdEncoding.EncodeToString(data)
}

// download gets a file that belongs to a page, through the same guarded client. It gives nothing when the site does not
// hand it out or it is larger than limit.
func (r *reader) download(ctx context.Context, address, accept string, limit int) ([]byte, error) {
	address, err := Normalize(address)
	if err != nil {
		return nil, err
	}
	u, err := url.Parse(address)
	if err != nil {
		return nil, invalidAddress("that is not a web address")
	}
	leave, err := r.gate.enter(ctx, u.Hostname())
	if err != nil {
		return nil, err
	}
	defer leave()
	ctx, cancel := context.WithTimeout(ctx, r.timeout)
	defer cancel()
	resp, err := r.get(ctx, u, accept)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK || resp.ContentLength > int64(limit) {
		return nil, nil
	}
	body, err := unpacked(resp)
	if err != nil {
		return nil, err
	}
	data, more, err := readUpTo(body, limit)
	if err != nil || more {
		return nil, err
	}
	return data, nil
}

// decodePicture looks at the size before decoding, so that a small file cannot claim the memory of a huge one. A damaged
// file that trips a decoder up counts as no picture.
func decodePicture(data []byte, smallest, largest int) (decoded image.Image, err error) {
	defer func() {
		if recover() != nil {
			decoded, err = nil, nil
		}
	}()
	config, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || config.Width < smallest || config.Height < smallest {
		return nil, nil
	}
	if config.Width > maxPixels/config.Height {
		return nil, domain.NewError(domain.ErrPayloadTooLarge, "the picture has more than 40 million pixels")
	}
	img, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, nil
	}
	return scaled(img, largest), nil
}

func scaled(img image.Image, largest int) image.Image {
	b := img.Bounds()
	w, h := b.Dx(), b.Dy()
	if w <= largest && h <= largest {
		return img
	}
	nw, nh := largest, max(1, h*largest/w)
	if h > w {
		nw, nh = max(1, w*largest/h), largest
	}
	dst := image.NewRGBA(image.Rect(0, 0, nw, nh))
	draw.CatmullRom.Scale(dst, dst.Bounds(), img, b, draw.Src, nil)
	return dst
}

// pictureKind goes by the bytes, not by what the server calls them.
func pictureKind(data []byte) string {
	switch {
	case bytes.HasPrefix(data, []byte("\x89PNG\r\n\x1a\n")):
		return "image/png"
	case bytes.HasPrefix(data, []byte("\xff\xd8\xff")):
		return "image/jpeg"
	case bytes.HasPrefix(data, []byte("GIF87a")), bytes.HasPrefix(data, []byte("GIF89a")):
		return "image/gif"
	case len(data) > 12 && string(data[:4]) == "RIFF" && string(data[8:12]) == "WEBP":
		return "image/webp"
	case bytes.HasPrefix(data, []byte("\x00\x00\x01\x00")):
		return "image/x-icon"
	}
	head := bytes.ToLower(bytes.TrimLeft(data[:min(len(data), 1024)], "\ufeff \t\r\n"))
	if bytes.HasPrefix(head, []byte("<svg")) ||
		(bytes.HasPrefix(head, []byte("<?xml")) || bytes.HasPrefix(head, []byte("<!--"))) && bytes.Contains(head, []byte("<svg")) {
		return "image/svg+xml"
	}
	return ""
}

// pngInIcon takes the largest PNG out of an .ico file.
func pngInIcon(data []byte) []byte {
	if len(data) < 6 {
		return nil
	}
	var best []byte
	for i := range int(binary.LittleEndian.Uint16(data[4:])) {
		entry := 6 + 16*i
		if entry+16 > len(data) {
			break
		}
		size, at := uint64(binary.LittleEndian.Uint32(data[entry+8:])), uint64(binary.LittleEndian.Uint32(data[entry+12:]))
		if at+size <= uint64(len(data)) && size > uint64(len(best)) && pictureKind(data[at:at+size]) == "image/png" {
			best = data[at : at+size]
		}
	}
	return best
}
