package research

import (
	"context"
	"encoding/json"
	"errors"
	"regexp"
	"slices"
	"strings"

	"github.com/yeisme/weft/internal/acp"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/mcpclient"
	"github.com/yeisme/weft/internal/webpage"
)

const maxHits = 8

// Hit is one search result.
type Hit struct{ Title, URL, Snippet string }

// Searcher finds pages about a query. A query is made of words from the question and the pages, never from the library.
type Searcher interface {
	Search(ctx context.Context, query string) ([]Hit, error)
}

// searcherFor is the Agent's own web search, otherwise a connected search tool, otherwise nil.
func (r *LinkRunner) searcherFor(ctx context.Context, agent acp.ToolFreeAgent, zh bool) Searcher {
	if agent.Usable && agent.CanSearch {
		return agentSearch{acp: r.cfg.ACP, agentID: agent.ID, zh: zh}
	}
	if tool, ok := r.searchTool(ctx); ok {
		return mcpSearch{client: r.cfg.MCP, tool: tool}
	}
	return nil
}

// agentSearch asks claude or codex to search, with nothing but the query and only the search tool switched on.
type agentSearch struct {
	acp     *acp.Manager
	agentID string
	zh      bool
	cost    *domain.AgentUsage // where to put what the call used; may be nil
}

func (a agentSearch) Search(ctx context.Context, query string) ([]Hit, error) {
	res, err := a.acp.CompleteWithoutTools(ctx, acp.ToolFreeRequest{AgentID: a.agentID, Prompt: searchPrompt(a.zh, query), Search: true})
	if err != nil {
		return nil, err
	}
	if a.cost != nil {
		*a.cost = res.Usage
	}
	var f found
	if !readJSON(res.Text, &f) {
		return nil, errors.New("the search answer could not be read")
	}
	return f.hits, nil
}

// searchTool is a connected MCP tool that searches and says it changes nothing.
func (r *LinkRunner) searchTool(ctx context.Context) (mcpclient.DiscoveredTool, bool) {
	if r.cfg.MCP == nil {
		return mcpclient.DiscoveredTool{}, false
	}
	var best mcpclient.DiscoveredTool
	rank := 0
	for _, t := range r.cfg.MCP.ListEnabledTools(ctx) {
		name := strings.ToLower(t.Name)
		if !t.ReadOnly || !strings.Contains(name, "search") {
			continue
		}
		score := 1
		if name == "search" || name == "web_search" || strings.Contains(name, "web") || strings.Contains(name, "firecrawl") {
			score = 2
		}
		if score > rank {
			best, rank = t, score
		}
	}
	return best, rank > 0
}

type mcpSearch struct {
	client *mcpclient.Manager
	tool   mcpclient.DiscoveredTool
}

func (m mcpSearch) Search(ctx context.Context, query string) ([]Hit, error) {
	args, err := json.Marshal(searchArguments(m.tool.InputSchema, query))
	if err != nil {
		return nil, err
	}
	text, failed := m.client.CallPrefixedTool(ctx, m.tool.FullName, args)
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	if failed {
		return nil, errors.New("the search tool reported an error")
	}
	return hitsIn(text), nil
}

// searchArguments fills the query, and the number of results when the tool takes one, into the names the tool declares.
func searchArguments(schema json.RawMessage, query string) map[string]any {
	var s struct {
		Properties map[string]struct {
			Type string `json:"type"`
		} `json:"properties"`
		Required []string `json:"required"`
	}
	_ = json.Unmarshal(schema, &s)
	name := "query"
	for _, k := range []string{"query", "q", "search_query", "keywords", "term"} {
		if _, ok := s.Properties[k]; ok {
			name = k
			break
		}
	}
	if _, ok := s.Properties[name]; !ok {
		for _, k := range s.Required {
			if s.Properties[k].Type == "string" {
				name = k
				break
			}
		}
	}
	args := map[string]any{name: query}
	for _, k := range []string{"limit", "count", "num", "num_results", "max_results"} {
		if p, ok := s.Properties[k]; ok && (p.Type == "integer" || p.Type == "number") {
			args[k] = maxHits
			break
		}
	}
	return args
}

var webAddress = regexp.MustCompile(`https?://[^\s<>()\[\]"'` + "`" + `]+`)

// hitsIn reads the results of a search tool, which answer in JSON of their own shape or in plain text.
func hitsIn(text string) []Hit {
	var v any
	if json.Unmarshal([]byte(strings.TrimSpace(text)), &v) == nil {
		if list := findHits(v, 0); len(list) > 0 {
			return clean(list)
		}
	}
	var list []Hit
	before := ""
	for _, line := range strings.Split(text, "\n") {
		for _, address := range webAddress.FindAllString(line, -1) {
			title := strings.TrimSpace(strings.Trim(strings.SplitN(line, address, 2)[0], " -*#|:[]()0123456789."))
			if title == "" {
				title = before
			}
			list = append(list, Hit{Title: title, URL: strings.TrimRight(address, ".,;:")})
		}
		if l := strings.TrimSpace(line); l != "" && !webAddress.MatchString(l) {
			before = strings.Trim(l, " -*#:")
		}
	}
	return clean(list)
}

// findHits walks a JSON value for the first list whose items name an address.
func findHits(v any, depth int) []Hit {
	switch v := v.(type) {
	case []any:
		var out []Hit
		for _, item := range v {
			if o, ok := item.(map[string]any); ok {
				h := Hit{URL: firstText(o, "url", "link", "href"), Title: firstText(o, "title", "name"), Snippet: firstText(o, "snippet", "description", "content")}
				if h.URL != "" {
					out = append(out, h)
				}
			}
		}
		if len(out) > 0 || depth > 3 {
			return out
		}
		for _, item := range v {
			if list := findHits(item, depth+1); len(list) > 0 {
				return list
			}
		}
	case map[string]any:
		if depth > 3 {
			return nil
		}
		keys := make([]string, 0, len(v))
		for k := range v {
			keys = append(keys, k)
		}
		slices.Sort(keys)
		for _, k := range keys {
			if list := findHits(v[k], depth+1); len(list) > 0 {
				return list
			}
		}
	}
	return nil
}

func firstText(o map[string]any, keys ...string) string {
	for _, k := range keys {
		if s, ok := o[k].(string); ok && strings.TrimSpace(s) != "" {
			return s
		}
	}
	return ""
}

// hitsOf reads the "results" list of an Agent's search answer.
func hitsOf(raw json.RawMessage) []Hit {
	var v any
	if json.Unmarshal(raw, &v) != nil {
		return nil
	}
	return clean(findHits(v, 0))
}

// clean keeps at most maxHits addresses Weft would open, each once.
func clean(list []Hit) []Hit {
	var out []Hit
	seen := map[string]bool{}
	for _, h := range list {
		address, err := webpage.Normalize(h.URL)
		if err != nil || seen[webpage.Key(address)] || len(out) == maxHits {
			continue
		}
		seen[webpage.Key(address)] = true
		h.URL = address
		h.Title = clipRunes(oneLine(h.Title), 120)
		h.Snippet = clipRunes(oneLine(h.Snippet), 200)
		out = append(out, h)
	}
	return out
}
