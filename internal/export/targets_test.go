package export_test

import (
	"encoding/csv"
	"encoding/json"
	"reflect"
	"strings"
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/export"
)

func TestAllDramaTargets(t *testing.T) {
	p := domain.DramaProject{ID: "EP1", Title: "夜车", Genre: "vertical_short", BibleJSON: json.RawMessage(`{"continuity":"rain"}`)}
	it := domain.DramaStageItem{ID: "C", Stage: "character", Position: 2, Title: "Red, coat", SolutionRef: "promptrepo://official/video/hero@1.0.0", KitCollectionID: "kit", LinkedAssetIDs: []string{"identity"}, Role: "head", Status: "ready", VariablesJSON: json.RawMessage(`{"camera":"85mm","lighting":"rim light","material":"silk","sref":"style-ref","negative":"glare","duration":"6s","audio":"doorbell"}`), CompiledOutput: "water, on \"silk\"\nbacklit"}
	items := []domain.DramaStageItem{it, {ID: "S", Stage: "story", Title: "opening", Status: "draft", Position: 1}}
	cases := map[string]struct {
		format, ext string
		parts       []string
	}{
		"eikona_scaena":       {"json", ".json", []string{"continuity", it.SolutionRef, "weft://asset/identity", "kit_collection_id"}},
		"midjourney":          {"text", ".txt", []string{"/imagine prompt:", "--ar 9:16", "--cref weft://asset/identity", "--sref style-ref", "--no glare"}},
		"flux":                {"text", ".txt", []string{"85mm", "rim light", "silk", "9:16"}},
		"kling_seedance":      {"text", ".txt", []string{"镜头编号", "时长", "6s", "doorbell", "weft://asset/identity"}},
		"comfyui":             {"json", ".json", []string{"positive", "negative", "references"}},
		"storyboard_csv":      {"csv", ".csv", []string{"shot_index,stage,title,status,role,kit_id,assets,prompt", "\r\n"}},
		"production_markdown": {"markdown", ".md", []string{"Production Bible", "Shot Sheet", "### story", "### character", "### scene", "### shot", "### audio"}}}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			r, e := export.CompileDramaExport(p, items, name)
			if e != nil {
				t.Fatal(e)
			}
			if r.Format != tc.format || !strings.HasSuffix(r.Filename, tc.ext) || r.ItemCount != 2 || len(r.Warnings) != 1 {
				t.Fatal(r)
			}
			for _, fragment := range tc.parts {
				if !strings.Contains(r.Content, fragment) {
					t.Errorf("missing %q", fragment)
				}
			}
			r2, e := export.CompileDramaExport(p, []domain.DramaStageItem{items[1], items[0]}, name)
			if e != nil || !reflect.DeepEqual(r, r2) || items[0].ID != "C" {
				t.Fatal("ordering or purity")
			}
			if r.Format == "json" && !json.Valid([]byte(r.Content)) {
				t.Fatal("invalid JSON")
			}
			if name == "comfyui" {
				var a []struct{ Width, Height int }
				if e := json.Unmarshal([]byte(r.Content), &a); e != nil || len(a) != 2 || a[1].Height*9 != a[1].Width*16 {
					t.Fatal(a, e)
				}
			}
			if r.Format == "csv" {
				rows, e := csv.NewReader(strings.NewReader(r.Content)).ReadAll()
				if e != nil || len(rows) != 3 || rows[2][2] != it.Title || rows[2][7] != it.CompiledOutput {
					t.Fatal(rows, e)
				}
			}
		})
	}
	if _, e := export.CompileDramaExport(p, nil, "unknown"); e == nil {
		t.Fatal("unknown target accepted")
	}
	p.Title = "/home/test/private"
	if _, e := export.CompileDramaExport(p, items, "flux"); e == nil {
		t.Fatal("private path accepted")
	}
}
