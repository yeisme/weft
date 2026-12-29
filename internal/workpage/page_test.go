package workpage

import (
	"regexp"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
)

func sample() Work {
	return Work{
		Title: Text{"秋刊", "Autumn issue"}, Summary: Text{"只有落日", `Only "sunsets" & <b>paper</b>`}, Doc: Text{"# 秋刊\n\n**纸**", "# Autumn issue\n\n**paper**"},
		Cover: "data:image/png;base64,AA==", Tall: true, Pictures: []Picture{{Src: "data:image/png;base64,BB==", Name: Text{"封面", "Cover"}, Ratio: 1.5}},
		Files: []File{{Name: Text{"网格", "Grid"}, About: Text{"十二栏", "Twelve columns"}, Kind: Text{"SVG", "SVG"}, Size: "5 KB"}}, Inside: Text{"1 个文件，5 KB", "1 file, 5 KB"},
		Colours: []string{"#161616"}, Tags: []string{"纸"}, Prices: []Price{{Text{"个人", "Personal"}, "$25"}}, Get: "https://a.dev/get", Slug: "autumn",
	}
}

func page(t *testing.T, make func(Tongue) ([]byte, error), speaks Tongue) string {
	t.Helper()
	raw, err := make(speaks)
	if err != nil {
		t.Fatal(err)
	}
	html := string(raw)
	// It works from a file on somebody's disk: no script, nothing fetched, nothing the template could not vouch for.
	for _, bad := range []string{"<script", "ZgotmplZ", "@import", "url(", "<link", "<iframe", "onclick", "allow-same-origin"} {
		if strings.Contains(html, bad) {
			t.Errorf("the page holds %q", bad)
		}
	}
	for _, src := range regexp.MustCompile(`src="([^"]*)"`).FindAllStringSubmatch(html, -1) {
		if !strings.HasPrefix(src[1], "data:image/") {
			t.Errorf("a picture from elsewhere: %s", src[1])
		}
	}
	return html
}

func TestAPageSpeaksItsLanguages(t *testing.T) {
	han := regexp.MustCompile(`\p{Han}`)
	style := regexp.MustCompile(`(?s)<style>.*?</style>`)
	work := sample()
	work.Tags = nil
	en := style.ReplaceAllString(page(t, work.Page, Tongue{}), "")
	if hit := han.FindString(en); hit != "" || strings.Contains(en, "weft-lang") || !strings.Contains(en, `<html lang="en">`) {
		t.Errorf("an English page with %q in it", hit)
	}
	zh := style.ReplaceAllString(page(t, work.Page, Tongue{ZH: true}), "")
	for _, word := range []string{"Autumn", "Grid", "Get it", "What is inside", "Made with", "weft-lang"} {
		if strings.Contains(zh, word) {
			t.Errorf("a Chinese page says %q", word)
		}
	}
	both := page(t, work.Page, Tongue{Both: true, ZH: true})
	for _, want := range []string{
		`<html lang="zh-CN">`, `id="weft-lang-zh" aria-label="中文" checked>`, `<h1><span class="zh" lang="zh-CN">秋刊</span><span class="en" lang="en">Autumn issue</span></h1>`,
		`<div class="zh" lang="zh-CN"><p><b>纸</b></p></div><div class="en" lang="en"><p><b>paper</b></p></div>`, `<span>SVG</span><span>5 KB</span>`,
		`Only &#34;sunsets&#34; &amp; &lt;b&gt;paper&lt;/b&gt;`, `data-tall`, `style="--r:1.5"`, `style="background-color:#161616"`, `href="https://a.dev/get"`, "autumn.weftpack",
	} {
		if !strings.Contains(both, want) {
			t.Errorf("the page in both languages lacks %s", want)
		}
	}
}

func TestAFootBelongsToItsMaker(t *testing.T) {
	for _, c := range []struct {
		foot Foot
		want string
	}{{Foot{}, "<footer>Made with Weft</footer>"}, {Foot{Hide: true}, ""}, {Foot{Hide: true, Own: "Studio <Nord>"}, "<footer>Studio &lt;Nord&gt;</footer>"}} {
		work := sample()
		work.Foot = c.foot
		html := page(t, work.Page, Tongue{})
		if got := regexp.MustCompile(`<footer>.*</footer>`).FindString(html); got != c.want {
			t.Errorf("%+v: %q", c.foot, got)
		}
	}
}

func TestAShelf(t *testing.T) {
	shelf := Shelf{Name: "nord", Works: []OnShelf{
		{Title: Text{"秋刊", "Autumn"}, Price: Text{"$25 起", "From $25"}, URL: "https://a.dev/x"},
		{Title: Text{"春刊", "Spring"}, Cover: "data:image/png;base64,AA=="},
	}}
	html := page(t, shelf.Page, Tongue{})
	for _, want := range []string{"<title>nord</title>", `<a href="https://a.dev/x" target="_blank" rel="noopener noreferrer">Autumn</a>`, "<b>From $25</b>", `<div class="face"><span>Autumn</span></div>`, `<h2>Spring</h2>`} {
		if !strings.Contains(html, want) {
			t.Errorf("the shelf lacks %s", want)
		}
	}
	if empty := page(t, Shelf{Name: "nord"}.Page, Tongue{ZH: true}); !strings.Contains(empty, "这里还没有作品。") {
		t.Error("an empty shelf says nothing")
	}
}

func TestPrices(t *testing.T) {
	for _, c := range []struct {
		tier            domain.LicenseTier
		cents           int64
		currency        string
		amounts, starts string
	}{
		{domain.LicensePaid, 1290, "CNY", "¥12.90 ¥26 ¥52", "From ¥12.90"},
		{domain.LicenseCommercial, 4900, "USD", "$25 $49 $123", "From $25"},
		{domain.LicenseCommercial, 19900, "eur", "€50 €100 €199", "From €50"},
		{domain.LicenseFree, 0, "", "", "Free"},
		{domain.LicensePrivate, 900, "", "", ""},
	} {
		p := domain.CreatorProject{LicenseTier: c.tier, PriceCents: c.cents, Currency: c.currency}
		prices, licence := pricesOf(p)
		var amounts []string
		for _, price := range prices {
			amounts = append(amounts, price.Amount)
		}
		if got := strings.Join(amounts, " "); got != c.amounts || (licence.EN == "") == (c.amounts == "") || startsAt(p).EN != c.starts {
			t.Errorf("%+v: %q, %+v, %+v", c, got, licence, startsAt(p))
		}
	}
}
