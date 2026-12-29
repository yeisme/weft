// Package workpage makes the pages people see who do not have Weft: one work, or a shelf of works. The same page is looked
// at in the Studio, saved as one file and published to a website. It carries its pictures and its style, runs no script and
// asks nothing of the network.
package workpage

import (
	"bytes"
	"embed"
	"html"
	"html/template"
	"regexp"
	"strings"
)

// Text is something said in both languages. A page in one language shows only that one.
type Text struct{ ZH, EN string }

type Picture struct {
	Src   template.URL
	Name  Text
	Ratio float64 // width by height, 0 when nobody knows
}

type File struct {
	Name, About Text
	Kind        Text
	Size        string
}

// Price is one way to get a work: what it is called and what it costs.
type Price struct {
	Name   Text
	Amount string
}

type Work struct {
	Title, Summary Text
	Doc            Text // Markdown
	Cover          template.URL
	Tall           bool // the cover is no wide picture, so the words stand beside it
	Pictures       []Picture
	Files          []File
	Inside         Text // how many files, and how large they are together
	Colours        []string
	Tags           []string
	Prices         []Price
	Licence        Text   // said where there is no price
	Get            string // an HTTPS address, or empty
	Slug           string
	Foot           Foot
}

// Foot is who the page is by. Its maker may leave Weft out, or say something else.
type Foot struct {
	Hide bool
	Own  string
}

type Shelf struct {
	Name  string
	Works []OnShelf
	Foot  Foot
}

type OnShelf struct {
	Title, Summary Text
	Cover          template.URL
	Price          Text
	URL            string
}

// Tongue is which of the languages a page speaks, and which one it opens in when it speaks both.
type Tongue struct {
	Both bool
	ZH   bool
}

//go:embed look.css work.html shelf.html document.html
var parts embed.FS

func read(name string) string {
	raw, err := parts.ReadFile(name)
	if err != nil {
		panic(err)
	}
	return string(raw)
}

var pages = template.Must(template.Must(template.New("work.html").Funcs(template.FuncMap{
	// Set for each page, because what they say depends on its languages.
	"say": func(Text) template.HTML { return "" }, "words": func(string, string) template.HTML { return "" }, "doc": func(Text, Text) template.HTML { return "" },
}).Parse(read("work.html"))).New("shelf.html").Parse(read("shelf.html")))

func init() { template.Must(pages.New("document.html").Parse(read("document.html"))) }

var look = template.CSS(read("look.css"))

func (t Tongue) funcs() template.FuncMap {
	both := func(zh, en template.HTML, tag string) template.HTML {
		switch {
		case !t.Both && t.ZH:
			return zh
		case !t.Both:
			return en
		case zh == en:
			return zh
		}
		return "<" + template.HTML(tag) + ` class="zh" lang="zh-CN">` + zh + "</" + template.HTML(tag) + "><" + template.HTML(tag) + ` class="en" lang="en">` + en + "</" + template.HTML(tag) + ">"
	}
	words := func(zh, en string) template.HTML {
		return both(template.HTML(html.EscapeString(zh)), template.HTML(html.EscapeString(en)), "span")
	}
	return template.FuncMap{
		"words": words,
		"say":   func(s Text) template.HTML { return words(s.ZH, s.EN) },
		"doc": func(s, title Text) template.HTML {
			return both(setProse(s.ZH, title.ZH, true), setProse(s.EN, title.EN, false), "div")
		},
	}
}

func (t Tongue) lang() string {
	if t.ZH {
		return "zh-CN"
	}
	return "en"
}

// one is a text without tags, for the name of the window.
func (t Tongue) one(s Text) string {
	if t.ZH {
		return s.ZH
	}
	return s.EN
}

func (t Tongue) render(name, title string, data map[string]any) ([]byte, error) {
	page, err := pages.Clone()
	if err != nil {
		return nil, err
	}
	data["Both"], data["ZH"], data["Lang"], data["Look"], data["Window"] = t.Both, t.ZH, t.lang(), look, title
	var buf bytes.Buffer
	if err := page.Funcs(t.funcs()).ExecuteTemplate(&buf, name, data); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

var fileNameRe = regexp.MustCompile(`[^\pL\pN._-]+`)

// FileName is what something of a project is called when it is saved, without its ending.
func FileName(slug, otherwise string) string {
	if name := strings.Trim(fileNameRe.ReplaceAllString(slug, "-"), "."); name != "" {
		return name
	}
	return otherwise
}

// Page is the page of one work.
func (w Work) Page(t Tongue) ([]byte, error) {
	file := w.Slug + ".weftpack"
	return t.render("work.html", t.one(w.Title), map[string]any{"Work": w, "About": t.one(w.Summary), "File": file, "Foot": w.Foot})
}

// Page is the page that lists the works.
func (s Shelf) Page(t Tongue) ([]byte, error) {
	return t.render("shelf.html", s.Name, map[string]any{"Shelf": s, "Foot": s.Foot})
}
