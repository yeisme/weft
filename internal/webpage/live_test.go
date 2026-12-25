package webpage_test

import (
	"context"
	"fmt"
	"os"
	"strings"
	"testing"
	"unicode/utf8"

	"github.com/yeisme/weft/internal/webpage"
)

// A look at five real public pages, for a person to judge. It runs only when asked for:
//
//	WEFT_LIVE_WEB=1 go test ./internal/webpage -run Live -v
func TestLivePages(t *testing.T) {
	if os.Getenv("WEFT_LIVE_WEB") != "1" {
		t.Skip("set WEFT_LIVE_WEB=1 to read real pages")
	}
	r := webpage.New(webpage.Options{Locale: "en"})
	for _, address := range []string{
		"https://skillbay.dev/skills",
		"https://skillbay.dev/skills/a-z",
		"https://www.are.na/about",
		"https://github.com/yjs/yjs",
		"https://www.ruanyifeng.com/blog/",
	} {
		p, err := r.Read(context.Background(), address, webpage.ReadOptions{})
		if err != nil {
			t.Errorf("%s: %v", address, err)
			continue
		}
		lines := strings.Split(p.Text, "\n")
		first := lines[:min(len(lines), 15)]
		if out := os.Getenv("WEFT_LIVE_OUT"); out != "" {
			name := out + "/" + strings.NewReplacer("https://", "", "/", "_").Replace(address) + ".md"
			_ = os.WriteFile(name, []byte(p.Text), 0o600)
		}
		icon := r.Icon(context.Background(), p)
		cover, coverErr := r.Cover(context.Background(), p)
		size := "none"
		if cover != nil {
			size = fmt.Sprint(cover.Bounds().Size())
		}
		fmt.Printf("=== %s\ntitle=%q site=%q kind=%s notice=%q truncated=%v\nfinal=%s lang=%q author=%q published=%v\ndescription=%q\ncover=%s (%s %v) icon=%d bytes\nlength=%d runes, %d links\n",
			address, p.Title, p.Site, p.Kind, p.Notice, p.Truncated, p.FinalURL, p.Lang, p.Author, p.Published, p.Description,
			p.CoverURL, size, coverErr, len(icon), utf8.RuneCountInString(p.Text), len(p.Links))
		fmt.Println(strings.Join(first, "\n"))
	}
}
