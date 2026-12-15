package research

import "testing"

func TestExtractReadableHTMLTextStripsLayoutChrome(t *testing.T) {
	doc := `<html><head><title>Title</title></head><body><nav>Menu</nav><header>Brand</header><main><h1>Useful study</h1><p>Readable content.</p></main><aside>Related</aside><footer>Copyright</footer></body></html>`
	got := extractReadableHTMLText(doc)
	if got != "Useful study Readable content." {
		t.Fatalf("unexpected readable text: %q", got)
	}
}
