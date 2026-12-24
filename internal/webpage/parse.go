package webpage

import (
	"io"

	"golang.org/x/net/html"
	"golang.org/x/net/html/charset"
)

// parse reads a document in the character set it declares or appears to use.
func parse(r io.Reader, contentType string) (*html.Node, error) {
	decoded, err := charset.NewReader(r, contentType)
	if err != nil {
		return nil, err
	}
	return html.Parse(decoded)
}
