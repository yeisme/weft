package prototype

import (
	"strings"
	"testing"
)

const fenceTestCard = "```weft-ui\n{\"kind\":\"asset-compare\",\"items\":[{\"colors\":[\"#205544\"],\"title\":\"x\"}]}\n```"

func TestParsePRDSectionsSkipsFencedBodies(t *testing.T) {
	doc := strings.Join([]string{
		"# Continuity Board",
		"",
		"## Continuity",
		"",
		"Keep the palette stable across every scene.",
		"",
		fenceTestCard,
		"",
		"- Review hero shots",
		"",
		"~~~json",
		"# not a heading",
		"## Not A Section",
		"- not a bullet",
		"~~~",
		"",
		"## Delivery",
		"",
		"  ```bash",
		"  # install deps",
		"  ```",
		"- [ ] Export the handoff",
	}, "\n")
	secs := parsePRDSections("Continuity Board", "Launch continuity board.", doc)

	if len(secs) != 3 {
		t.Fatalf("want Overview + Continuity + Delivery, got %d sections: %+v", len(secs), secs)
	}
	if secs[0].Title != "Continuity Board" || secs[1].Title != "Continuity" || secs[2].Title != "Delivery" {
		t.Fatalf("unexpected section titles: %q %q %q", secs[0].Title, secs[1].Title, secs[2].Title)
	}
	cont := secs[1]
	if len(cont.Paragraphs) != 1 || cont.Paragraphs[0] != "Keep the palette stable across every scene." {
		t.Fatalf("continuity paragraphs = %q", cont.Paragraphs)
	}
	if len(cont.Bullets) != 1 || cont.Bullets[0] != "Review hero shots" {
		t.Fatalf("continuity bullets = %q (bullets inside the fence must be ignored)", cont.Bullets)
	}
	if len(secs[2].Checklist) != 1 || secs[2].Checklist[0].Text != "Export the handoff" {
		t.Fatalf("delivery checklist = %+v", secs[2].Checklist)
	}
	for _, sec := range secs {
		blob := sec.Title + "\n" + strings.Join(sec.Paragraphs, "\n") + "\n" + strings.Join(sec.Bullets, "\n")
		for _, c := range sec.Checklist {
			blob += "\n" + c.Text
		}
		for _, leak := range []string{"```", "~~~", "weft-ui", "{", "}", "asset-compare", "#205544", "install deps", "Not A Section", "not a bullet"} {
			if strings.Contains(blob, leak) {
				t.Errorf("section %q leaks %q: %q", sec.Title, leak, blob)
			}
		}
	}
}

func TestParsePRDSectionsFencedHashLineDoesNotRetitleOverview(t *testing.T) {
	// A shell comment inside a fence used to be read as the document's H1.
	secs := parsePRDSections("", "", "```bash\n# install deps\n```\n\n## Plan\n\n- Ship it\n")
	if len(secs) == 0 || secs[0].Title != "Overview" {
		t.Fatalf("overview title = %+v", secs)
	}
}

func TestParsePRDSectionsStripsFenceFromSummary(t *testing.T) {
	secs := parsePRDSections("Board", fenceTestCard+"\nLaunch continuity board.", "## Plan\n\n- Ship it\n")
	if len(secs) == 0 || len(secs[0].Paragraphs) != 1 || secs[0].Paragraphs[0] != "Launch continuity board." {
		t.Fatalf("summary paragraph = %+v", secs)
	}
	secs = parsePRDSections("Board", fenceTestCard, "## Plan\n\n- Ship it\n")
	if len(secs) == 0 || len(secs[0].Paragraphs) != 0 {
		t.Fatalf("a fence-only summary must not become a paragraph: %+v", secs)
	}
}

func TestStripFencedBlocks(t *testing.T) {
	cases := []struct{ name, in, want string }{
		{"plain prose is untouched", "Just a summary.\nSecond line.", "Just a summary.\nSecond line."},
		{"empty", "", ""},
		{"fence only", fenceTestCard, ""},
		{"fence then prose", fenceTestCard + "\nAfter the card.", "After the card."},
		{"prose around fence", "Before.\n```json\n{\"a\":1}\n```\nAfter.", "Before.\nAfter."},
		{"tilde fence", "Before.\n~~~weft-svg\n<svg/>\n~~~\nAfter.", "Before.\nAfter."},
		{"indented fence", "Before.\n  ```json\n  {\"a\":1}\n  ```\nAfter.", "Before.\nAfter."},
		{"crlf line endings", "Before.\r\n```json\r\n{\"a\":1}\r\n```\r\nAfter.", "Before.\nAfter."},
		{"longer fence survives an inner shorter one", "Before.\n````md\n```json\n{}\n```\nstill code\n````\nAfter.", "Before.\nAfter."},
		{"other fence character does not close", "Before.\n```\ncode\n~~~\nstill code\n```\nAfter.", "Before.\nAfter."},
		{"closing fence cannot carry an info string", "Before.\n```\ncode\n``` json\nstill code\n```\nAfter.", "Before.\nAfter."},
		{"unterminated fence runs to the end", "Before.\n```json\n{\"a\":1}\nstill code", "Before."},
		{"inline triple backtick line is dropped, not opened", "Before.\n```x``` inline\nAfter.", "Before.\nAfter."},
		{"two blocks", "A.\n```\none\n```\nB.\n~~~\ntwo\n~~~\nC.", "A.\nB.\nC."},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := stripFencedBlocks(tc.in); got != tc.want {
				t.Fatalf("stripFencedBlocks(%q) = %q, want %q", tc.in, got, tc.want)
			}
		})
	}
}
