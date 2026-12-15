package prototype

import "testing"

func TestPreserveTweaksDeclarationWhenLLMOmitsIt(t *testing.T) {
	current := `<!-- weft-tweaks: [{"key":"accent"}] --><html></html>`
	got := preserveTweaksDeclaration(current, `<html><body>Updated</body></html>`)
	if got[:len(`<!-- weft-tweaks: [{"key":"accent"}] -->`)] != `<!-- weft-tweaks: [{"key":"accent"}] -->` {
		t.Fatalf("tweaks declaration was not restored: %q", got)
	}
}
