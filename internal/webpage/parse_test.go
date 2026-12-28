package webpage

import (
	"strings"
	"testing"

	"golang.org/x/net/html"
)

func TestParseReadsTheDeclaredCharacterSet(t *testing.T) {
	// "中文标题" in GBK.
	page := "<html><head><meta charset=gbk><title>\xd6\xd0\xce\xc4\xb1\xea\xcc\xe2</title></head><body></body></html>"
	doc, err := parse(strings.NewReader(page), "text/html")
	if err != nil {
		t.Fatal(err)
	}
	var out strings.Builder
	if err := html.Render(&out, doc); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(out.String(), "<title>中文标题</title>") {
		t.Fatalf("title = %s", out.String())
	}
}
