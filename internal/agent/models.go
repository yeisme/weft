package agent

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"sort"
	"strings"
	"time"
	"unicode"

	"github.com/yeisme/weft/internal/domain"
)

// Models queries the configured provider only. An unavailable catalogue is
// distinct from an empty one: compatible endpoints may require manual IDs.
// Only the endpoint is validated, so an unsaved provider (kind + base URL + key,
// no name or default model) can be queried before it is registered.
func (r Runner) Models(ctx context.Context, p domain.AgentProvider, key string) ([]string, error) {
	if err := NormalizeEndpoint(&p); err != nil {
		return nil, err
	}
	if p.Kind != "openai_compatible" && key == "" {
		return nil, invalid("provider credentials required")
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, p.BaseURL+"/models", nil)
	if err != nil {
		return nil, invalid("invalid model catalogue endpoint")
	}
	req.Header.Set("Accept", "application/json")
	setProviderHeaders(req, p.Kind, key)
	client := http.Client{}
	if r.Client != nil {
		client = *r.Client
	}
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	resp, err := client.Do(req)
	if err != nil {
		return nil, invalid("model catalogue unavailable")
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, invalid("provider does not expose a model catalogue or denied access")
	}
	var list struct {
		Data   []struct{ ID string } `json:"data"`
		Models []struct {
			Name    string
			Methods []string `json:"supportedGenerationMethods"`
		} `json:"models"`
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, (2<<20)+1))
	if err != nil || len(body) > 2<<20 || json.Unmarshal(body, &list) != nil || (list.Data == nil && list.Models == nil) {
		return nil, invalid("invalid model catalogue")
	}
	models := []string{}
	seen := map[string]bool{}
	add := func(id string) {
		id = strings.TrimSpace(id)
		if id == "" || seen[id] || len(id) > 256 || strings.IndexFunc(id, unicode.IsControl) >= 0 || domain.ValidatePublicData(id, key) != nil {
			return
		}
		seen[id] = true
		models = append(models, id)
	}
	for _, item := range list.Data {
		add(item.ID)
	}
	for _, item := range list.Models {
		supported := len(item.Methods) == 0
		for _, method := range item.Methods {
			if method == "generateContent" {
				supported = true
			}
		}
		if supported {
			add(strings.TrimPrefix(item.Name, "models/"))
		}
	}
	sort.Strings(models)
	return models, nil
}
