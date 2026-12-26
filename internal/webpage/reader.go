package webpage

import (
	"bufio"
	"bytes"
	"context"
	"io"
	"mime"
	"net/http"
	"net/url"
	"path"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"golang.org/x/net/html"
	"golang.org/x/net/html/atom"
)

// Asked as a browser asks. A site told that Markdown or plain text is welcome may answer with it, and then its cover, its
// icon and its name are missing.
const acceptPage = "text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.8"

// Options are what a caller may choose. The zero value reads public pages only.
type Options struct {
	Client *http.Client // nil, or one without a transport: only public addresses can be reached
	Locale string       // of the person, sent as Accept-Language
	Clock  Clock        // nil: the real one
}

type reader struct {
	client   *http.Client
	timeout  time.Duration
	language string
	clock    Clock
	gate     *gate
	robots   robotsCache
}

// New returns the reader. One value should be shared: it keeps the pace of its requests and what robots.txt files said.
func New(opt Options) Reader {
	if opt.Clock == nil {
		opt.Clock = realClock{}
	}
	r := &reader{timeout: pageTimeout, language: acceptLanguage(opt.Locale), clock: opt.Clock, gate: newGate(),
		robots: robotsCache{hosts: map[string]robotsFile{}}}
	if opt.Client != nil && opt.Client.Timeout > 0 {
		r.timeout = min(r.timeout, opt.Client.Timeout)
	}
	r.client = newClient(opt.Client, &pacer{clock: opt.Clock, next: map[string]time.Time{}})
	return r
}

func acceptLanguage(locale string) string {
	locale = strings.ReplaceAll(strings.TrimSpace(locale), "_", "-")
	language, _, regional := strings.Cut(locale, "-")
	switch {
	case locale == "":
		return ""
	case !regional:
		return locale
	case language == "en":
		return locale + ",en;q=0.9"
	}
	return locale + "," + language + ";q=0.9,en;q=0.7"
}

func (r *reader) Read(ctx context.Context, rawURL string, opt ReadOptions) (Page, error) {
	address, err := Normalize(rawURL)
	if err != nil {
		return Page{}, err
	}
	u, err := url.Parse(address)
	if err != nil {
		return Page{}, invalidAddress("that is not a web address")
	}
	p := Page{URL: address, FinalURL: address, Host: hostName(u), Site: hostName(u), Kind: "article"}
	if opt.Snapshot != "" {
		if err := ctx.Err(); err != nil {
			return p, err
		}
		r.readSnapshot(&p, u, opt.Snapshot)
		explain(&p)
		return p, nil
	}
	leave, err := r.gate.enter(ctx, u.Hostname())
	if err != nil {
		return p, err
	}
	defer leave()
	limited, cancel := context.WithTimeout(ctx, r.timeout)
	defer cancel()
	r.fetch(limited, &p, u, opt.Followed)
	explain(&p)
	return p, ctx.Err()
}

// explain gives a page without text a reason, when nothing else has.
func explain(p *Page) {
	if p.Text == "" && p.Notice == "" {
		p.Notice = NoticeUnsupported
	}
}

// readSnapshot reads the page as the person's browser showed it: UTF-8, its scripts already run, nothing fetched.
func (r *reader) readSnapshot(p *Page, u *url.URL, snapshot string) {
	if len(snapshot) > maxSnapshotBytes {
		snapshot, p.Truncated = snapshot[:maxSnapshotBytes], true
	}
	p.ContentType = "text/html"
	writePage(p, parseText(strings.ToValidUTF8(snapshot, "")), u, true)
}

// fetch asks for the page, following redirects and at most two meta refreshes.
func (r *reader) fetch(ctx context.Context, p *Page, u *url.URL, followed bool) {
	allowed := func(ctx context.Context, next *url.URL) error {
		if followed && !r.robotsAllow(ctx, next) {
			return errRobots
		}
		return nil
	}
	ctx = context.WithValue(ctx, redirectRule{}, allowed)
	for refreshes := 0; ; refreshes++ {
		if err := allowed(ctx, u); err != nil {
			p.Notice = NoticeRobots
			return
		}
		resp, err := r.get(ctx, u, acceptPage)
		if err != nil && worthAnotherTry(ctx, err) {
			resp, err = r.get(ctx, u, acceptPage)
		}
		if err != nil {
			p.Notice, p.Forbidden = noticeFor(ctx, err)
			return
		}
		next := r.answer(ctx, p, resp, refreshes < maxMetaRefresh)
		resp.Body.Close()
		if next == nil {
			return
		}
		u = next
	}
}

// answer reads one response into the page. It returns the address to go to when the page says to go elsewhere at once.
func (r *reader) answer(ctx context.Context, p *Page, resp *http.Response, mayRefresh bool) (next *url.URL) {
	at := resp.Request.URL
	if final, err := Normalize(at.String()); err == nil {
		p.FinalURL = final
	}
	p.Host, p.Site = hostName(at), hostName(at)
	contentType := resp.Header.Get("Content-Type")
	media, _, err := mime.ParseMediaType(contentType)
	if err != nil {
		media, _, _ = strings.Cut(strings.ToLower(contentType), ";")
	}
	p.ContentType = media
	switch status := resp.StatusCode; {
	case status == http.StatusNotFound || status == http.StatusGone:
		p.Notice = NoticeMissing
		return nil
	case status == http.StatusRequestTimeout:
		p.Notice = NoticeTimeout
		return nil
	case status == http.StatusUnauthorized:
		p.Notice = NoticeLogin
		return nil
	case status == http.StatusForbidden:
		p.Notice = refusal(p, resp, contentType)
		return nil
	case status >= 500 && status < 600 || status < 200 || status >= 300 && status < 400:
		p.Notice = NoticeUnreachable
		return nil
	case status >= 300:
		p.Notice = NoticeBlocked
		return nil
	}
	body, err := unpacked(resp)
	if err != nil {
		p.Notice, _ = noticeFor(ctx, err)
		return nil
	}
	buffered := bufio.NewReader(body)
	head, _ := buffered.Peek(1024)
	switch kindOf(media, at.Path, head) {
	case "pdf":
		r.answerPDF(ctx, p, resp, buffered)
	case "html":
		data, more, err := readUpTo(buffered, maxHTMLBytes)
		if err != nil {
			p.Notice, _ = noticeFor(ctx, err)
			return nil
		}
		p.Truncated = more
		doc := parseText(decode(data, contentType))
		if target := refreshTarget(doc, at); target != "" && mayRefresh {
			if address, err := Normalize(target); err == nil {
				next, _ = url.Parse(address)
				return next
			}
			p.Notice, p.Forbidden = NoticeBlocked, true
			return nil
		}
		writePage(p, doc, at, false)
	case "text":
		data, more, err := readUpTo(buffered, maxHTMLBytes)
		if err != nil {
			p.Notice, _ = noticeFor(ctx, err)
			return nil
		}
		writeText(p, at, decode(data, contentType), more)
	default:
		p.Notice = NoticeUnsupported
		if resp.ContentLength > maxHTMLBytes {
			p.Notice = NoticeTooLarge
		}
	}
	return nil
}

func (r *reader) answerPDF(ctx context.Context, p *Page, resp *http.Response, body io.Reader) {
	p.ContentType, p.Kind = "application/pdf", "file"
	if resp.ContentLength > maxPDFBytes {
		p.Notice = NoticeTooLarge
		return
	}
	data, more, err := readUpTo(body, maxPDFBytes)
	switch {
	case err != nil:
		p.Notice, _ = noticeFor(ctx, err)
	case more:
		p.Notice = NoticeTooLarge
	default:
		writePDF(p, data)
	}
}

// refusal tells a sign-in wall from a site that simply says no.
func refusal(p *Page, resp *http.Response, contentType string) string {
	at := resp.Request.URL
	if signInAddress(at) && Key(at.String()) != Key(p.URL) {
		return NoticeLogin
	}
	body, err := unpacked(resp)
	if err != nil {
		return NoticeBlocked
	}
	data, _, err := readUpTo(body, 1<<20)
	if err != nil {
		return NoticeBlocked
	}
	doc := parseText(decode(data, contentType))
	if newSifter(doc).hasSignInForm(doc) {
		return NoticeLogin
	}
	return NoticeBlocked
}

// kindOf says how a body is read, going by its declared type and, when that says little, by how it begins.
func kindOf(media, address string, head []byte) string {
	start := strings.ToLower(strings.TrimLeft(string(head), "\ufeff \t\r\n"))
	switch {
	case strings.HasPrefix(start, "%pdf-") || media == "application/pdf" || media == "application/x-pdf":
		return "pdf"
	case media == "text/html" || media == "application/xhtml+xml":
		return "html"
	case media == "text/plain" || media == "text/markdown" || media == "text/x-markdown":
		return "text"
	case media != "" && media != "application/octet-stream" && media != "unknown/unknown" && media != "*/*":
		return ""
	case strings.HasPrefix(start, "<!doctype html") || strings.HasPrefix(start, "<html") || strings.HasPrefix(start, "<head") ||
		strings.HasPrefix(start, "<body") || strings.HasPrefix(start, "<!--") && strings.Contains(start, "<html"):
		return "html"
	}
	switch strings.ToLower(path.Ext(address)) {
	case ".md", ".markdown", ".txt":
		if utf8.Valid(head[:max(0, len(head)-4)]) && !bytes.ContainsRune(head, 0) {
			return "text"
		}
	}
	return ""
}

// refreshTarget is where a page sends the browser right away, "" when it stays.
func refreshTarget(doc *html.Node, at *url.URL) string {
	meta := find(doc, func(n *html.Node) bool {
		return n.DataAtom == atom.Meta && strings.EqualFold(attr(n, "http-equiv"), "refresh")
	})
	if meta == nil {
		return ""
	}
	delay, rest, found := strings.Cut(attr(meta, "content"), ";")
	if !found {
		delay, rest, found = strings.Cut(attr(meta, "content"), ",")
	}
	seconds, err := strconv.ParseFloat(strings.TrimSpace(delay), 64)
	if !found || err != nil || seconds > 10 {
		return ""
	}
	name, target, found := strings.Cut(strings.TrimSpace(rest), "=")
	if !found || !strings.EqualFold(strings.TrimSpace(name), "url") {
		return ""
	}
	ref, err := url.Parse(strings.Trim(strings.TrimSpace(target), `'"`))
	if err != nil || ref.String() == "" {
		return ""
	}
	next := at.ResolveReference(ref)
	switch next.Scheme {
	case "javascript", "mailto", "tel", "data", "about":
		return ""
	}
	if Key(next.String()) == Key(at.String()) {
		return ""
	}
	return next.String()
}
