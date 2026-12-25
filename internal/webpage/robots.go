package webpage

import (
	"context"
	"errors"
	"net/url"
	"strings"
	"sync"
	"time"
)

const (
	maxRobotsBytes = 500 << 10 // RFC 9309 asks for at least this
	robotsKeptFor  = time.Hour
	brokenKeptFor  = time.Minute // a site that could not say is asked again soon
)

var errRobots = errors.New("robots.txt asks programs to stay out")

type robotsRule struct {
	pattern string
	allow   bool
}

type robotsFile struct {
	rules []robotsRule
	until time.Time
}

type robotsCache struct {
	mu    sync.Mutex
	hosts map[string]robotsFile // by scheme and host
}

// robotsAllow asks the robots.txt of the address's host, at most once an hour.
func (r *reader) robotsAllow(ctx context.Context, u *url.URL) bool {
	path := u.EscapedPath()
	if path == "/robots.txt" {
		return true
	}
	if u.RawQuery != "" {
		path += "?" + u.RawQuery
	}
	origin := u.Scheme + "://" + strings.ToLower(u.Host)
	r.robots.mu.Lock()
	file, ok := r.robots.hosts[origin]
	r.robots.mu.Unlock()
	if !ok || r.clock.Now().After(file.until) {
		rules, keep := r.fetchRobots(ctx, origin)
		file = robotsFile{rules: rules, until: r.clock.Now().Add(keep)}
		if keep > 0 {
			r.robots.mu.Lock()
			r.robots.hosts[origin] = file
			r.robots.mu.Unlock()
		}
	}
	return allowedBy(file.rules, comparablePath(path))
}

// fetchRobots gets the rules of one site and says how long to keep them. A site that has no such file is open, one that
// fails to say is closed. When there was no answer at all nothing is kept: the page is tried and says itself what is wrong.
func (r *reader) fetchRobots(ctx context.Context, origin string) (rules []robotsRule, keep time.Duration) {
	u, err := url.Parse(origin + "/robots.txt")
	if err != nil {
		return nil, 0
	}
	// The rules file is not subject to the rules.
	resp, err := r.get(context.WithValue(ctx, redirectRule{}, nil), u, "text/plain,*/*;q=0.5")
	if err != nil {
		return nil, 0
	}
	defer resp.Body.Close()
	switch {
	case resp.StatusCode >= 500:
		return []robotsRule{{pattern: "/"}}, brokenKeptFor
	case resp.StatusCode != 200:
		return nil, robotsKeptFor
	}
	body, err := unpacked(resp)
	if err != nil {
		return nil, robotsKeptFor
	}
	data, _, err := readUpTo(body, maxRobotsBytes)
	if err != nil {
		return nil, 0
	}
	return parseRobots(string(data)), robotsKeptFor
}

// parseRobots takes the groups that name weftreader, or those for everybody when none does.
func parseRobots(text string) []robotsRule {
	var ours, anyone []robotsRule
	var forUs, forAll, naming, named bool
	for _, line := range strings.Split(strings.TrimPrefix(text, "\ufeff"), "\n") {
		line, _, _ = strings.Cut(line, "#")
		key, value, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		key, value = strings.ToLower(strings.TrimSpace(key)), strings.TrimSpace(value)
		switch key {
		case "user-agent":
			if !naming { // a new group begins
				forUs, forAll, naming = false, false, true
			}
			product, _, _ := strings.Cut(strings.ToLower(value), "/")
			switch strings.TrimSpace(product) {
			case "weftreader":
				forUs, named = true, true
			case "*":
				forAll = true
			}
		case "allow", "disallow":
			naming = false
			if value == "" {
				continue
			}
			rule := robotsRule{pattern: comparablePath(value), allow: key == "allow"}
			if forUs {
				ours = append(ours, rule)
			}
			if forAll {
				anyone = append(anyone, rule)
			}
		}
	}
	if named {
		return ours
	}
	return anyone
}

// allowedBy applies the longest rule that fits; on a tie the allowing one.
func allowedBy(rules []robotsRule, path string) bool {
	longest, allowed := -1, true
	for _, rule := range rules {
		if n := len(rule.pattern); (n > longest || n == longest && rule.allow) && robotsMatch(rule.pattern, path) {
			longest, allowed = n, rule.allow
		}
	}
	return allowed
}

// robotsMatch reads a pattern with * for anything and a final $ for the end.
func robotsMatch(pattern, path string) bool {
	pattern, anchored := strings.CutSuffix(pattern, "$")
	parts := strings.Split(pattern, "*")
	path, ok := strings.CutPrefix(path, parts[0])
	if !ok {
		return false
	}
	for i, part := range parts[1:] {
		if anchored && i == len(parts)-2 {
			return strings.HasSuffix(path, part)
		}
		at := strings.Index(path, part)
		if at < 0 {
			return false
		}
		path = path[at+len(part):]
	}
	return !anchored || path == ""
}

func comparablePath(path string) string {
	var b strings.Builder
	for i := 0; i < len(path); i++ {
		if c := path[i]; c >= 0x80 || c == ' ' {
			const hex = "0123456789ABCDEF"
			b.Write([]byte{'%', hex[c>>4], hex[c&15]})
		} else {
			b.WriteByte(c)
		}
	}
	return oneEscaping(b.String())
}
