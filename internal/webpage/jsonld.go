package webpage

import (
	"encoding/json"
	"slices"
	"strings"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

// jsonLD gives every object in the page's JSON-LD blocks, also those inside lists and @graph.
func jsonLD(doc *html.Node) []map[string]any {
	var out []map[string]any
	var add func(v any, depth int)
	add = func(v any, depth int) {
		switch v := v.(type) {
		case []any:
			for _, item := range v {
				add(item, depth+1)
			}
		case map[string]any:
			out = append(out, v)
			if depth < 8 {
				add(v["@graph"], depth+1)
				add(v["mainEntity"], depth+1)
			}
		}
	}
	walk(doc, func(n *html.Node) bool {
		if n.DataAtom == atom.Script && strings.EqualFold(attr(n, "type"), "application/ld+json") && n.FirstChild != nil && len(out) < 200 {
			var v any
			if json.Unmarshal([]byte(strings.TrimSpace(n.FirstChild.Data)), &v) == nil {
				add(v, 0)
			}
		}
		return true
	})
	return out
}

var articleTypes = []string{"article", "newsarticle", "blogposting", "techarticle", "scholarlyarticle", "report", "socialmediaposting",

	"discussionforumposting", "howto", "recipe", "review"}

// ldArticle is the object that describes the writing on the page, or one that names what it is about.
func ldArticle(ld []map[string]any) map[string]any {
	for _, o := range ld {
		types, _ := o["@type"].([]any)
		if t, ok := o["@type"].(string); ok {
			types = []any{t}
		}
		for _, t := range types {
			if s, ok := t.(string); ok && slices.Contains(articleTypes, strings.ToLower(s)) {
				return o
			}
		}
	}
	for _, o := range ld {
		if o["headline"] != nil || o["datePublished"] != nil || o["articleBody"] != nil {
			return o
		}
	}
	return map[string]any{}
}

func ldString(o map[string]any, key string) string {
	s, _ := o[key].(string)
	return s
}

// ldName reads an author or publisher, which may be a name, an object with a name or a list of either.
func ldName(v any) string {
	switch v := v.(type) {
	case string:
		return v
	case map[string]any:
		return ldString(v, "name")
	case []any:
		var names []string
		for _, item := range v {
			if name := ldName(item); name != "" {
				names = append(names, name)
			}
		}
		return strings.Join(names[:min(len(names), 3)], ", ")
	}
	return ""
}

func ldSiteName(ld []map[string]any, article map[string]any) string {
	for _, o := range ld {
		if s, ok := o["@type"].(string); ok && s == "WebSite" {
			return ldString(o, "name")
		}
	}
	return ldName(article["publisher"])
}

func ldImage(article map[string]any) string {
	switch v := article["image"].(type) {
	case string:
		return v
	case map[string]any:
		return ldString(v, "url")
	case []any:
		if len(v) > 0 {
			return ldImage(map[string]any{"image": v[0]})
		}
	}
	return ""
}
