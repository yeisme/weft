package mcpserver

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"embed"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"html"
	"io"
	"math"
	"slices"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/index"
	"github.com/yeisme/weft/internal/vault/store"
)

//go:embed apps
var appFiles embed.FS

func appFile(name string) string {
	raw, err := appFiles.ReadFile("apps/" + name)
	if err != nil {
		panic(err)
	}
	return string(raw)
}

// renderApp puts one small app together. What it shows goes in as JSON, which writes < as a number, so nothing in a name
// can end the script; the app itself sets names as text only.
func renderApp(file, title, uri, nonce string, data any) string {
	say := func(v any) string {
		raw, err := json.Marshal(v)
		if err != nil {
			return "null"
		}
		return string(raw)
	}
	bridge := strings.NewReplacer("{{protocol}}", say(MCPAppProtocol), "{{uri}}", say(uri), "{{nonce}}", say(nonce)).Replace(appFile("bridge.js"))
	return strings.NewReplacer(
		"{{title}}", html.EscapeString(title), "{{look}}", appFile("look.css"), "{{bridge}}", bridge,
		"{{data}}", say(data), "{{kit}}", appFile("kit.js"), "{{app}}", appFile(file),
	).Replace(appFile("shell.html"))
}

func generateCapabilityNonce() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		sum := sha256.Sum256([]byte(MCPAppProtocol))
		return hex.EncodeToString(sum[:16])
	}
	return hex.EncodeToString(b[:])
}

// AppPrototype is a prototype the way the stage shows it: every screen ready to run.
type AppPrototype struct {
	ID       string         `json:"id"`
	Title    string         `json:"title"`
	Revision string         `json:"revision"`
	Screens  []AppScreen    `json:"screens"`
	Values   map[string]any `json:"values"` // the settings as they were kept
}

type AppScreen struct {
	ID     string              `json:"id"`
	Slug   string              `json:"slug"`
	Title  string              `json:"title"`
	Device string              `json:"device"`
	States []string            `json:"states"`
	Tweaks []domain.TweakField `json:"tweaks"`
	HTML   string              `json:"html"`
	Nonce  string              `json:"nonce"` // the word the screen and the stage know each other by
}

// recently is the id that stands for "the one I last worked on".
const recently = "default"

func (s *Server) stageData(ctx context.Context, id string) AppPrototype {
	empty := AppPrototype{Screens: []AppScreen{}, Values: map[string]any{}}
	if s == nil || s.store == nil {
		return empty
	}
	if id == "" || id == recently {
		list, err := s.store.ListPrototypes(ctx, store.PrototypeFilter{})
		if err != nil || len(list) == 0 {
			return empty
		}
		id = list[0].ID
	}
	if s.appPrototype == nil {
		return empty
	}
	data, err := s.appPrototype(ctx, id)
	if err != nil {
		return empty
	}
	data.Title = sanitizeAppText(data.Title, 80)
	if data.Values == nil {
		data.Values = map[string]any{}
	}
	if data.Screens == nil {
		data.Screens = []AppScreen{}
	}
	for i := range data.Screens {
		data.Screens[i].Title = sanitizeAppText(data.Screens[i].Title, 64)
	}
	return data
}

type pickerItem struct {
	ID      string   `json:"id"`
	Title   string   `json:"title"`
	Media   string   `json:"media,omitempty"`
	Stage   string   `json:"stage"`
	Tags    []string `json:"tags"`
	Colors  []string `json:"colors"`
	Ratio   float64  `json:"ratio,omitempty"`
	Picture string   `json:"picture,omitempty"`
}

const mostToPick = 36

// pickerData lists what other programs may see. The pictures go along only where somebody looks at them.
func (s *Server) pickerData(ctx context.Context, pictures bool) ([]pickerItem, []MCPAppThumbnail) {
	items, thumbs := []pickerItem{}, []MCPAppThumbnail{}
	if s == nil || s.index == nil {
		return items, thumbs
	}
	for _, a := range s.index.Search(index.SearchRequest{Limit: mostToPick, IncludeUserPrivate: false}).Items {
		if a.PackExclusionReason() != "" {
			continue
		}
		item := pickerItem{ID: sanitizeAppText(a.ID, 64), Title: sanitizeAppText(a.Title, 80), Stage: string(a.Stage), Tags: extractCleanTags(a.Tags, 6), Colors: extractCleanPalette(a.Blob, 4), Ratio: ratioOf(a.Blob)}
		if a.Blob != nil {
			item.Media = a.Blob.MediaKind
		}
		if pictures {
			item.Picture = s.dataPicture(a, "thumb256", 64<<10)
		} else if len(thumbs) < maxFallbackThumbnails {
			thumbs = append(thumbs, s.buildBoundedThumbnail(a))
		}
		items = append(items, item)
	}
	return items, thumbs
}

type comparePicture struct {
	compareItem
	Picture string `json:"picture,omitempty"`
}

func (s *Server) compareData(ctx context.Context, target string, pictures bool) ([]comparePicture, []MCPAppThumbnail) {
	items, thumbs := []comparePicture{}, []MCPAppThumbnail{}
	if s == nil || s.store == nil {
		return items, thumbs
	}
	add := func(a domain.Asset) {
		item := comparePicture{compareItem: projectCompareItem(a)}
		if a.PackExclusionReason() == "" {
			if pictures {
				item.Picture = s.dataPicture(a, "preview1024", 256<<10)
			} else if len(thumbs) < maxFallbackThumbnails {
				thumbs = append(thumbs, s.buildBoundedThumbnail(a))
			}
		}
		items = append(items, item)
	}
	if target == "" || target == recently {
		if s.index != nil {
			for _, a := range s.index.Search(index.SearchRequest{Limit: 24, MediaKind: "image", IncludeUserPrivate: false}).Items {
				if a.PackExclusionReason() == "" && len(items) < 2 {
					add(a)
				}
			}
		}
		return items, thumbs
	}
	for id := range strings.SplitSeq(target, ",") {
		if id = strings.TrimSpace(id); id == "" || len(items) == 6 {
			continue
		}
		if a, err := s.store.GetAsset(ctx, id); err == nil && a.Sensitivity != domain.SensitivityRestricted {
			add(a)
		}
	}
	return items, thumbs
}

type specData struct {
	ID         string            `json:"id"`
	Title      string            `json:"title"`
	Summary    string            `json:"summary"`
	Colors     map[string]string `json:"colors"`
	Typography map[string]string `json:"typography"`
	Patterns   []string          `json:"patterns"`
}

func (s *Server) specData(ctx context.Context, id string) specData {
	spec := specData{Colors: map[string]string{}, Typography: map[string]string{}, Patterns: []string{}}
	if s == nil || s.store == nil {
		return spec
	}
	var found *domain.DesignSystem
	if id != "" && id != recently {
		if ds, err := s.store.GetDesignSystem(ctx, id); err == nil {
			found = &ds
		}
	} else if list, err := s.store.ListDesignSystems(ctx); err == nil && len(list) > 0 {
		found = &list[0]
	}
	if found != nil {
		spec.ID, spec.Title, spec.Summary = sanitizeAppText(found.ID, 64), sanitizeAppText(found.Name, 80), sanitizeAppText(found.Summary, 200)
		copyClean(spec.Colors, found.Tokens.Colors, 32)
		copyClean(spec.Typography, found.Tokens.Typography, 80)
	}
	if cards, err := s.store.ListPatternCards(ctx, store.PlaybookFilter{Visibility: "shareable"}); err == nil {
		for _, card := range cards[:min(len(cards), 6)] {
			spec.Patterns = append(spec.Patterns, sanitizeAppText(card.Title, 80))
		}
	}
	return spec
}

func copyClean(to, from map[string]string, most int) {
	for key, value := range from {
		if key = sanitizeAppText(key, 32); key != "" {
			to[key] = sanitizeAppText(value, most)
		}
	}
}

// dataPicture is a picture that travels inside the page, or nothing.
func (s *Server) dataPicture(a domain.Asset, variant string, most int64) string {
	raw, mime := cas.ReadPicture(s.dataDir, a, variant, most)
	if len(raw) == 0 {
		raw, mime = s.drawing(a, most)
	}
	if len(raw) == 0 {
		return ""
	}
	return "data:" + mime + ";base64," + base64.StdEncoding.EncodeToString(raw)
}

// drawing is an SVG as it is stored. Shown as a picture, it runs no script and loads nothing.
func (s *Server) drawing(a domain.Asset, most int64) ([]byte, string) {
	const mime = "image/svg+xml"
	if s.dataDir == "" || a.Blob == nil || a.Blob.MIME != mime || a.Blob.Size > most {
		return nil, ""
	}
	files, err := cas.OpenReadOnly(s.dataDir)
	if err != nil {
		return nil, ""
	}
	f, err := files.OpenObject(a.BlobSHA256)
	if err != nil {
		return nil, ""
	}
	defer f.Close()
	raw, err := io.ReadAll(io.LimitReader(f, most+1))
	if err != nil || int64(len(raw)) > most {
		return nil, ""
	}
	return raw, mime
}

// AppPicture is the picture of an asset for a screen that is shown in another program. Private things stay at home.
func AppPicture(dataDir string, a domain.Asset, most int64) string {
	if a.PackExclusionReason() != "" {
		return ""
	}
	return (&Server{dataDir: dataDir}).dataPicture(a, "preview1024", most)
}

func ratioOf(b *domain.BlobMeta) float64 {
	if b == nil || b.Width <= 0 || b.Height <= 0 {
		return 0
	}
	return math.Round(max(.5, min(2.6, float64(b.Width)/float64(b.Height)))*100) / 100
}

func (s *Server) buildBoundedThumbnail(a domain.Asset) MCPAppThumbnail {
	th := MCPAppThumbnail{
		AssetID: sanitizeAppText(a.ID, 64),
		Title:   sanitizeAppText(a.Title, 80),
		Colors:  extractCleanPalette(a.Blob, 4),
	}
	if a.Blob != nil {
		th.MimeType = sanitizeAppText(a.Blob.MIME, 48)
		th.Width = max(0, a.Blob.Width)
		th.Height = max(0, a.Blob.Height)
		th.SizeBytes = max(int64(0), a.Blob.Size)
	}
	if s != nil {
		if raw, mime := cas.ReadPicture(s.dataDir, a, "thumb256", maxFallbackThumbnailBytes); len(raw) > 0 {
			th.MimeType = mime
			th.SizeBytes = int64(len(raw))
			th.DataBase64 = base64.StdEncoding.EncodeToString(raw)
		}
	}
	return th
}

// extractCleanTags leaves out the tags Weft writes itself. They say nothing about what somebody collected.
func extractCleanTags(tags []domain.AssetTag, limit int) []string {
	out := make([]string, 0, min(len(tags), limit))
	for _, t := range tags {
		if len(out) >= limit {
			break
		}
		if slices.Contains(domain.SelfWrittenTagNamespaces, t.NS) {
			continue
		}
		if k := sanitizeAppText(t.Key(), 48); k != "" {
			out = append(out, k)
		}
	}
	return out
}

func extractCleanPalette(b *domain.BlobMeta, limit int) []string {
	if b == nil {
		return nil
	}
	out := make([]string, 0, min(len(b.Palette), limit))
	for _, c := range b.Palette {
		if len(out) >= limit {
			break
		}
		if compareColor.MatchString(c) {
			out = append(out, c)
		}
	}
	return out
}

func sanitizeAppText(s string, maxRunes int) string {
	s = SanitizeString(domain.RedactSensitiveText(s))
	s = strings.Join(strings.Fields(s), " ")
	if r := []rune(s); maxRunes > 0 && len(r) > maxRunes {
		return string(r[:maxRunes])
	}
	return s
}

func firstText(texts ...string) string {
	for _, text := range texts {
		if text != "" {
			return text
		}
	}
	return ""
}
