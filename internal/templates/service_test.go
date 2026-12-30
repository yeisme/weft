package templates_test

import (
	"github.com/yeisme/weft/internal/plugins"
	"github.com/yeisme/weft/internal/templates"
	"testing"
)

func TestPackAndBuiltinLibrary(t *testing.T) {
	items := templates.Library([]plugins.PackTemplate{{PackSlug: "critique", Slug: "notes", Name: "Notes", Payload: map[string]any{"kind": "document", "markdown_doc": "# {{title}}"}}})
	if len(items) != 9 || items[8].Source != "pack:critique" || items[8].Payload.Markdown != "# {{title}}" {
		t.Fatal(items)
	}
	for _, item := range items {
		nodes := item.Payload.Nodes
		for i, a := range nodes {
			for _, b := range nodes[:i] {
				if a.X < b.X+b.W && b.X < a.X+a.W && a.Y < b.Y+b.H && b.Y < a.Y+a.H {
					t.Fatalf("%s overlap", item.ID)
				}
			}
		}
	}
}
