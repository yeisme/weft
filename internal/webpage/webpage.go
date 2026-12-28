// Package webpage reads one public web page for a person: its title, its text, its cover and the links on it.
//
// It is the only place in Weft that opens addresses people paste. Every connection goes through internal/ssrftransport, no
// cookies are sent or kept, and nothing on a page is ever run. When a page cannot be read it says why, so that a report can
// say so too.
package webpage

import (
	"context"
	"image"
	"time"
)

// Notices say why there is no text, or less text than a browser would show.
const (
	NoticeLogin       = "login"       // the site shows its content only to people who are signed in
	NoticeScript      = "script"      // most of the content is put there by scripts; Text holds what was there without them
	NoticeMissing     = "missing"     // 404 or 410
	NoticeBlocked     = "blocked"     // a private address, or the site refused
	NoticeRobots      = "robots"      // robots.txt asks programs to stay out; only checked for pages nobody asked for
	NoticeTooLarge    = "too_large"   //
	NoticeTimeout     = "timeout"     //
	NoticeUnsupported = "unsupported" // not a page and not a document whose text Weft can take
	NoticeCertificate = "certificate" // the site cannot prove that it is who it says it is
	NoticeUnreachable = "unreachable" // no such host, no connection, a server error
)

// Page is what one address gave. Text is Markdown: headings, lists, quotes, code and links survive, menus and footers do not.
type Page struct {
	URL         string    // as asked for, after Normalize
	FinalURL    string    // after redirects
	Title       string    //
	Site        string    // the name the site gives itself, otherwise the host without www.
	Host        string    // without www.
	Description string    //
	Author      string    //
	Published   time.Time // zero when the page does not say
	Lang        string    //
	CoverURL    string    // the picture the page wants to be shown with
	IconURL     string    //
	Text        string    // at most MaxText runes
	Links       []Link    // those of the content in reading order, then those of menus and footers; each once, at most MaxLinks
	Kind        string    // article, listing or file
	ContentType string    //
	Notice      string    // empty when the page was read as a browser would show it
	Truncated   bool      // Text or the download stopped at a limit
	Forbidden   bool      // it led to a private address, which is never opened; Notice is blocked
}

// OK says there is text worth reading, even when a notice says that some of it is missing.
func (p Page) OK() bool { return p.Text != "" && (p.Notice == "" || p.Notice == NoticeScript) }

type Link struct {
	URL      string // after Normalize
	Text     string // what the link says, on one line, at most 120 runes
	SameSite bool
}

const (
	MaxText = 200_000 // runes
	// MaxLinks leaves room for an index page: a real "all entries, A to Z" page holds more than 700, and research can only
	// open what a page it read links to.
	MaxLinks = 1200
)

// ReadOptions changes how one page is read.
type ReadOptions struct {
	// Snapshot is the page as the person's own browser shows it. The network is then only used for the cover.
	Snapshot string
	// Followed says nobody gave this address: Weft found it on a page. robots.txt is respected for these.
	Followed bool
}

// Reader is what other packages use. New returns the real one; tests bring their own.
type Reader interface {
	// Read never returns an error for a page that cannot be read: Page.Notice says why. The error is for a cancelled context
	// and for an address that is not allowed at all. An address that only leads somewhere forbidden, by a redirect or by
	// the name it resolves to, is a page with Forbidden set.
	Read(ctx context.Context, rawURL string, opt ReadOptions) (Page, error)
	// Cover downloads the picture of a page, scaled to at most 1600 pixels. It returns nil without an error when there is none.
	Cover(ctx context.Context, p Page) (image.Image, error)
	// Icon returns the site's icon as a data: URL of at most 12 KB, or an empty string.
	Icon(ctx context.Context, p Page) string
}
