package index

import (
	"strconv"
	"strings"
	"time"
	"unicode"

	"github.com/yeisme/weft/pkg/apitypes"
)

type exprKind int

const (
	exprAnd exprKind = iota
	exprOr
	exprNot
	exprPred
	exprText
)

type queryExpr struct {
	kind         exprKind
	left, right  *queryExpr
	field, value string
}

type lexKind int

const (
	tokWord lexKind = iota
	tokQuoted
	tokLParen
	tokRParen
	tokOr
	tokNot
)

type lexToken struct {
	kind     lexKind
	raw, val string
}

var knownFields = map[string]bool{
	"tag": true, "stage": true, "type": true, "format": true, "text": true, "source": true,
	"folder": true, "project": true, "rating": true, "qa": true, "color": true,
	"aspect": true, "shape": true, "size": true, "added": true, "has": true,
	"title": true, "note": true, "url": true, "lang": true,
}

func ParseQuery(raw string) (*queryExpr, []apitypes.QueryTokenDTO) {
	toks := lexQuery(raw)
	if len(toks) == 0 {
		return nil, []apitypes.QueryTokenDTO{}
	}
	p := &parser{toks: toks, parsed: []apitypes.QueryTokenDTO{}}
	return p.parseOr(), p.parsed
}

func lexQuery(s string) []lexToken {
	var out []lexToken
	runes, n, i := []rune(s), len([]rune(s)), 0
	for i < n {
		for i < n && unicode.IsSpace(runes[i]) {
			i++
		}
		if i >= n {
			break
		}
		switch runes[i] {
		case '(':
			out, i = append(out, lexToken{kind: tokLParen, raw: "("}), i+1
		case ')':
			out, i = append(out, lexToken{kind: tokRParen, raw: ")"}), i+1
		case '|', '｜':
			out, i = append(out, lexToken{kind: tokOr, raw: string(runes[i])}), i+1
		case '"':
			start, b := i, strings.Builder{}
			for i++; i < n && runes[i] != '"'; i++ {
				if runes[i] == '\\' && i+1 < n {
					i++
				}
				b.WriteRune(runes[i])
			}
			if i < n && runes[i] == '"' {
				i++
			}
			if val := strings.TrimSpace(b.String()); val != "" {
				out = append(out, lexToken{kind: tokQuoted, raw: string(runes[start:i]), val: val})
			}
		default:
			start := i
			for i < n && !unicode.IsSpace(runes[i]) && runes[i] != '(' && runes[i] != ')' && runes[i] != '|' && runes[i] != '｜' {
				if runes[i] == '"' {
					for i++; i < n && runes[i] != '"'; i++ {
					}
					if i < n {
						i++
					}
					continue
				}
				i++
			}
			w := string(runes[start:i])
			switch {
			case w == "OR" || w == "或":
				out = append(out, lexToken{kind: tokOr, raw: w})
			case w == "NOT":
				out = append(out, lexToken{kind: tokNot, raw: w})
			case strings.HasPrefix(w, "-") && len(w) > 1:
				out = append(out, lexToken{kind: tokNot, raw: "-"}, lexToken{kind: tokWord, raw: w[1:], val: w[1:]})
			case w != "-":
				out = append(out, lexToken{kind: tokWord, raw: w, val: w})
			}
		}
	}
	return out
}

type parser struct {
	toks   []lexToken
	pos    int
	parsed []apitypes.QueryTokenDTO
}

func (p *parser) peek() (lexToken, bool) {
	if p.pos >= len(p.toks) {
		return lexToken{}, false
	}
	return p.toks[p.pos], true
}

func (p *parser) parseOr() *queryExpr {
	left := p.parseAnd()
	for tok, ok := p.peek(); ok && tok.kind == tokOr; tok, ok = p.peek() {
		p.pos++
		if right := p.parseAnd(); right != nil {
			if left == nil {
				left = right
			} else {
				left = &queryExpr{kind: exprOr, left: left, right: right}
			}
		}
	}
	return left
}

func (p *parser) parseAnd() *queryExpr {
	var left *queryExpr
	for tok, ok := p.peek(); ok && tok.kind != tokOr && tok.kind != tokRParen; tok, ok = p.peek() {
		if right := p.parseUnary(); right != nil {
			if left == nil {
				left = right
			} else {
				left = &queryExpr{kind: exprAnd, left: left, right: right}
			}
		}
	}
	return left
}

func (p *parser) parseUnary() *queryExpr {
	tok, ok := p.peek()
	if !ok {
		return nil
	}
	if tok.kind == tokNot {
		p.pos++
		if inner := p.parseAtom(true); inner != nil {
			return &queryExpr{kind: exprNot, left: inner}
		}
		return nil
	}
	return p.parseAtom(false)
}

func (p *parser) parseAtom(neg bool) *queryExpr {
	tok, ok := p.peek()
	if !ok {
		return nil
	}
	p.pos++
	rawPref := tok.raw
	if neg {
		rawPref = "-" + rawPref
	}
	switch tok.kind {
	case tokLParen:
		inner := p.parseOr()
		if nxt, ok := p.peek(); ok && nxt.kind == tokRParen {
			p.pos++
		}
		return inner
	case tokRParen, tokOr, tokNot:
		return nil
	case tokQuoted:
		p.parsed = append(p.parsed, apitypes.QueryTokenDTO{Raw: rawPref, Field: "text", Value: tok.val, Negated: neg})
		return &queryExpr{kind: exprText, value: strings.ToLower(tok.val)}
	default:
		if strings.HasPrefix(tok.val, "#") && len(tok.val) > 1 {
			v := strings.ToLower(tok.val[1:])
			p.parsed = append(p.parsed, apitypes.QueryTokenDTO{Raw: rawPref, Field: "tag", Value: v, Negated: neg})
			return &queryExpr{kind: exprPred, field: "tag", value: v}
		}
		if f, v, hasColon := strings.Cut(tok.val, ":"); hasColon {
			fl, v := strings.ToLower(f), strings.Trim(v, `"`)
			if knownFields[fl] {
				if v == "" {
					return nil
				}
				p.parsed = append(p.parsed, apitypes.QueryTokenDTO{Raw: rawPref, Field: fl, Value: v, Negated: neg})
				return &queryExpr{kind: exprPred, field: fl, value: strings.ToLower(v)}
			}
		}
		p.parsed = append(p.parsed, apitypes.QueryTokenDTO{Raw: rawPref, Field: "text", Value: tok.val, Negated: neg})
		return &queryExpr{kind: exprText, value: strings.ToLower(tok.val)}
	}
}

func parseIntRange(expr string) (int64, int64, bool) {
	expr = strings.TrimSpace(expr)
	if a, b, ok := strings.Cut(expr, ".."); ok {
		v1, e1 := parseHumanInt(a)
		v2, e2 := parseHumanInt(b)
		return v1, v2, e1 == nil && e2 == nil
	}
	switch {
	case strings.HasPrefix(expr, ">="):
		v, err := parseHumanInt(expr[2:])
		return v, 1<<62 - 1, err == nil
	case strings.HasPrefix(expr, "<="):
		v, err := parseHumanInt(expr[2:])
		return 0, v, err == nil
	case strings.HasPrefix(expr, ">"):
		v, err := parseHumanInt(expr[1:])
		return v + 1, 1<<62 - 1, err == nil
	case strings.HasPrefix(expr, "<"):
		v, err := parseHumanInt(expr[1:])
		return 0, v - 1, err == nil
	default:
		v, err := parseHumanInt(strings.TrimPrefix(expr, "="))
		return v, v, err == nil
	}
}

func parseHumanInt(s string) (int64, error) {
	s, mult := strings.ToLower(strings.TrimSpace(s)), int64(1)
	for _, suf := range []struct {
		u string
		m int64
	}{{"gb", 1 << 30}, {"mb", 1 << 20}, {"kb", 1 << 10}, {"b", 1}} {
		if strings.HasSuffix(s, suf.u) {
			s, mult = strings.TrimSuffix(s, suf.u), suf.m
			break
		}
	}
	if strings.Contains(s, ".") {
		f, err := strconv.ParseFloat(s, 64)
		return int64(f * float64(mult)), err
	}
	n, err := strconv.ParseInt(s, 10, 64)
	return n * mult, err
}

func parseDateRange(expr string, now time.Time) (int64, int64, bool) {
	expr, now = strings.ToLower(strings.TrimSpace(expr)), now.UTC()
	end := now.Add(24 * time.Hour).Unix()
	switch {
	case expr == "today":
		y, m, d := now.Date()
		return time.Date(y, m, d, 0, 0, 0, 0, time.UTC).Unix(), end, true
	case expr == "yesterday":
		y, m, d := now.AddDate(0, 0, -1).Date()
		st := time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
		return st.Unix(), st.Add(24 * time.Hour).Unix(), true
	case strings.HasSuffix(expr, "d"):
		if n, err := strconv.Atoi(strings.TrimSuffix(expr, "d")); err == nil && n >= 0 {
			return now.AddDate(0, 0, -n).Unix(), end, true
		}
	case strings.HasSuffix(expr, "h"):
		if n, err := strconv.Atoi(strings.TrimSuffix(expr, "h")); err == nil && n >= 0 {
			return now.Add(-time.Duration(n) * time.Hour).Unix(), end, true
		}
	}
	if a, b, ok := strings.Cut(expr, ".."); ok {
		t1, e1 := time.Parse("2006-01-02", strings.TrimSpace(a))
		t2, e2 := time.Parse("2006-01-02", strings.TrimSpace(b))
		if e1 == nil && e2 == nil {
			return t1.UTC().Unix(), t2.UTC().Add(24 * time.Hour).Unix(), true
		}
	}
	for _, spec := range []struct {
		layout string
		add    func(time.Time) time.Time
	}{
		{"2006-01-02", func(t time.Time) time.Time { return t.Add(24 * time.Hour) }},
		{"2006-01", func(t time.Time) time.Time { return t.AddDate(0, 1, 0) }},
		{"2006", func(t time.Time) time.Time { return t.AddDate(1, 0, 0) }},
	} {
		if t, err := time.Parse(spec.layout, expr); err == nil {
			return t.UTC().Unix(), spec.add(t.UTC()).Unix(), true
		}
	}
	return 0, 0, false
}
