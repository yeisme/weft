package webpage_test

import (
	"context"
	"encoding/binary"
	"io"
	"net"
	"strings"
	"testing"

	"golang.org/x/net/dns/dnsmessage"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/webpage"
)

func TestReadRefusesAForbiddenAddress(t *testing.T) {
	w := newWeb(t)
	for _, address := range []string{
		"file:///etc/passwd", "http://user:pw@news.test/", "http://127.0.0.1/", "http://169.254.169.254/latest/meta-data/",
		"http://[::1]/", "http://2130706433/", "http://localhost/",
	} {
		p, err := w.reader().Read(context.Background(), address, webpage.ReadOptions{})
		if _, ok := domain.AsAPIError(err); !ok {
			t.Errorf("Read(%s) = %+v, %v; want a refusal", address, p, err)
		}
	}
	if got := w.requests(); len(got) != 0 {
		t.Fatalf("something was requested: %v", got)
	}
}

// Inside, every address is checked again: a public page may not send the reader into the private network.
func TestReadStopsAtTheDoorOfThePrivateNetwork(t *testing.T) {
	targets := []string{
		"http://127.0.0.1/admin", "http://169.254.169.254/latest/meta-data/", "http://[::1]/", "http://2130706433/",
		"http://192.168.0.1/", "http://localhost/", "file:///etc/passwd", "http://user:pw@news.test/",
	}
	for _, how := range []string{"redirect", "meta refresh"} {
		for _, target := range targets {
			w := newWeb(t)
			if how == "redirect" {
				w.redirect("news.test/go", target)
			} else {
				w.html("news.test/go", `<meta http-equiv="refresh" content="0; url=`+target+`">`)
			}
			p := w.read("http://news.test/go")
			if p.Notice != webpage.NoticeBlocked || !p.Forbidden || p.Text != "" {
				t.Errorf("%s to %s: notice %q, forbidden %v", how, target, p.Notice, p.Forbidden)
			}
			if got := w.requests(); len(got) != 1 {
				t.Errorf("%s to %s: the reader went on: %v", how, target, got)
			}
		}
	}
}

func TestCoverAndIconNeverReachInside(t *testing.T) {
	w := newWeb(t)
	w.redirect("news.test/cover.png", "http://127.0.0.1/secret.png")
	w.redirect("news.test/icon.png", "http://10.1.2.3/icon.png")
	r := w.reader()
	for _, cover := range []string{"http://127.0.0.1/c.png", "http://[::1]/c.png", "http://news.test/cover.png"} {
		if img, err := r.Cover(context.Background(), webpage.Page{CoverURL: cover}); err == nil || img != nil {
			t.Errorf("Cover(%s) = %v, %v; want an error", cover, img, err)
		}
	}
	for _, icon := range []string{"http://127.0.0.1/i.png", "http://news.test/icon.png"} {
		if got := r.Icon(context.Background(), webpage.Page{IconURL: icon}); got != "" {
			t.Errorf("Icon(%s) = %q; want nothing", icon, got)
		}
	}
	for _, got := range w.requests() {
		if !strings.HasPrefix(got, "news.test/") {
			t.Fatalf("a private address was requested: %v", w.requests())
		}
	}
}

func TestRobotsFileCannotSendTheReaderInside(t *testing.T) {
	w := newWeb(t)
	w.redirect("news.test/robots.txt", "http://127.0.0.1/robots.txt")
	w.html("news.test/story", article("Story", prose))
	w.read("http://news.test/story", webpage.ReadOptions{Followed: true})
	for _, got := range w.requests() {
		if !strings.HasPrefix(got, "news.test/") {
			t.Fatalf("a private address was requested: %v", w.requests())
		}
	}
}

// The real client looks the name up and refuses it when any answer is a private address.
func TestReadRefusesANameThatResolvesInside(t *testing.T) {
	fakeDNS(t, map[string][]string{
		"inside.example.test":  {"10.0.0.7"},
		"mixed.example.test":   {"93.184.215.14", "127.0.0.1"},
		"six.example.test":     {"fd00::1"},
		"cgnat.example.test":   {"100.101.102.103"},
		"metadata.example.org": {"169.254.169.254"},
	})
	r := webpage.New(webpage.Options{Clock: &hurriedClock{}})
	for _, host := range []string{"inside.example.test", "mixed.example.test", "six.example.test", "cgnat.example.test", "metadata.example.org"} {
		p, err := r.Read(context.Background(), "http://"+host+"/", webpage.ReadOptions{})
		if err != nil || p.Notice != webpage.NoticeBlocked || !p.Forbidden {
			t.Errorf("%s: notice %q, forbidden %v, %v", host, p.Notice, p.Forbidden, err)
		}
	}
}

// fakeDNS answers look-ups for the length of one test. Tests that use it must not run in parallel.
func fakeDNS(t *testing.T, names map[string][]string) {
	t.Helper()
	before := net.DefaultResolver
	net.DefaultResolver = &net.Resolver{PreferGo: true, Dial: func(context.Context, string, string) (net.Conn, error) {
		client, server := net.Pipe()
		go answerDNS(server, names)
		return client, nil
	}}
	t.Cleanup(func() { net.DefaultResolver = before })
}

func answerDNS(c net.Conn, names map[string][]string) {
	defer c.Close()
	for {
		var size uint16
		if binary.Read(c, binary.BigEndian, &size) != nil {
			return
		}
		query := make([]byte, size)
		if _, err := io.ReadFull(c, query); err != nil {
			return
		}
		var p dnsmessage.Parser
		header, err := p.Start(query)
		if err != nil {
			return
		}
		q, err := p.Question()
		if err != nil {
			return
		}
		reply := dnsmessage.Message{
			Header:    dnsmessage.Header{ID: header.ID, Response: true, RecursionAvailable: true},
			Questions: []dnsmessage.Question{q},
		}
		ips, known := names[strings.TrimSuffix(q.Name.String(), ".")]
		if !known {
			reply.RCode = dnsmessage.RCodeNameError
		}
		for _, s := range ips {
			ip := net.ParseIP(s)
			h := dnsmessage.ResourceHeader{Name: q.Name, Class: dnsmessage.ClassINET, TTL: 60}
			if v4 := ip.To4(); v4 != nil && q.Type == dnsmessage.TypeA {
				reply.Answers = append(reply.Answers, dnsmessage.Resource{Header: h, Body: &dnsmessage.AResource{A: [4]byte(v4)}})
			} else if v4 == nil && q.Type == dnsmessage.TypeAAAA {
				reply.Answers = append(reply.Answers, dnsmessage.Resource{Header: h, Body: &dnsmessage.AAAAResource{AAAA: [16]byte(ip.To16())}})
			}
		}
		out, err := reply.Pack()
		if err != nil {
			return
		}
		if _, err := c.Write(append(binary.BigEndian.AppendUint16(nil, uint16(len(out))), out...)); err != nil {
			return
		}
	}
}
