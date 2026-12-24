package preview

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/binary"
	"html"
	"io"
	"mime"
	"mime/multipart"
	"net/mail"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf16"
	"unicode/utf8"

	"golang.org/x/text/encoding/simplifiedchinese"
)

// docDecode turns a text file into UTF-8 with \n line ends. A file that is not Unicode is read as GB 18030 when it looks
// like Chinese, which is how Chinese Windows and Excel save text, and as Windows-1252 otherwise.
func docDecode(d []byte) string {
	var s string
	switch {
	case len(d) >= 2 && (string(d[:2]) == "\xff\xfe" || string(d[:2]) == "\xfe\xff"):
		var order binary.ByteOrder = binary.BigEndian
		if d[0] == 255 {
			order = binary.LittleEndian
		}
		u := make([]uint16, 0, len(d)/2)
		for d = d[2:]; len(d) >= 2; d = d[2:] {
			u = append(u, order.Uint16(d))
		}
		if len(d) > 0 {
			u = append(u, 0xfffd)
		}
		s = string(utf16.Decode(u))
	case docUnicode(d):
		s = strings.ToValidUTF8(strings.TrimPrefix(string(d), "\ufeff"), "�")
	case docChinese(d):
		b, _ := simplifiedchinese.GB18030.NewDecoder().Bytes(d)
		s = string(b)
	default:
		var b strings.Builder
		b.Grow(len(d) + len(d)/8)
		for _, c := range d {
			b.WriteRune(docLatin(c, 1252))
		}
		s = b.String()
	}
	return strings.ReplaceAll(strings.ReplaceAll(s, "\r\n", "\n"), "\r", "\n")
}

// docUnicode says whether d is UTF-8. A few bad bytes, or a character cut in half at the end, do not make it something else.
func docUnicode(d []byte) bool {
	if bytes.HasPrefix(d, []byte("\ufeff")) || utf8.Valid(d) {
		return true
	}
	good, bad := 0, 0
	for len(d) > 0 {
		r, n := utf8.DecodeRune(d)
		if r == utf8.RuneError && n == 1 {
			bad++
		} else if n > 1 {
			good++
		}
		d = d[n:]
	}
	return bad*8 <= good
}

// docChinese says whether d reads as GB 2312 pairs: two high bytes at a time, with next to nothing left over. Accented
// Latin text has single high bytes between plain letters instead.
func docChinese(d []byte) bool {
	pairs, odd := 0, 0
	for i := 0; i < len(d); i++ {
		if d[i] < 0x80 {
			continue
		}
		if i+1 < len(d) && d[i] >= 0xa1 && d[i] < 0xff && d[i+1] >= 0xa1 && d[i+1] < 0xff {
			pairs++
			i++
			continue
		}
		odd++
		if i+1 < len(d) && d[i] >= 0x81 && d[i+1] >= 0x40 {
			i++
		}
	}
	return pairs > 0 && odd*4 <= pairs
}

func docPlain(_ context.Context, _ *Maker, s Source, out *Result) error {
	d, e := docRead(s.Path, 16<<20)
	if e != nil {
		return e
	}
	switch s.Format.ID {
	case "mhtml", "html":
		subject := ""
		if s.Format.ID == "mhtml" {
			subject, d = docMHTML(d)
		}
		out.Facts.Title, out.Text = docHTML(docDecode(d))
		if out.Facts.Title == "" {
			out.Facts.Title = subject
		}
	case "csv", "tsv":
		docCSV(docDecode(d), s.Format.ID, out)
	case "rtf":
		out.Text = docRTF(string(d))
		out.Facts.Words = docWords(out.Text)
	default:
		out.Text = docDecode(d)
	}
	return nil
}

// docMHTML finds the page in a saved web page, and the title the browser gave it.
func docMHTML(d []byte) (string, []byte) {
	msg, e := mail.ReadMessage(bytes.NewReader(d))
	if e != nil {
		return "", nil
	}
	subject, e := new(mime.WordDecoder).DecodeHeader(msg.Header.Get("Subject"))
	if e != nil {
		subject = ""
	}
	subject = clipUTF8(strings.TrimSpace(strings.ToValidUTF8(subject, "")), 4096)
	_, params, _ := mime.ParseMediaType(msg.Header.Get("Content-Type"))
	if params["boundary"] == "" {
		return subject, nil
	}
	r := multipart.NewReader(msg.Body, params["boundary"])
	var first []byte
	for range 256 {
		part, e := r.NextPart()
		if e != nil {
			break
		}
		kind, opts, _ := mime.ParseMediaType(part.Header.Get("Content-Type"))
		if kind != "text/html" && kind != "application/xhtml+xml" {
			continue
		}
		var reader io.Reader = part
		if strings.EqualFold(part.Header.Get("Content-Transfer-Encoding"), "base64") {
			reader = base64.NewDecoder(base64.StdEncoding, reader)
		}
		body, e := io.ReadAll(io.LimitReader(reader, 16<<20))
		if e != nil {
			continue
		}
		if strings.EqualFold(opts["charset"], "windows-1252") || strings.EqualFold(opts["charset"], "iso-8859-1") {
			var b strings.Builder
			for _, v := range body {
				b.WriteRune(docLatin(v, 1252))
			}
			body = []byte(b.String())
		}
		if params["start"] == "" || params["start"] == part.Header.Get("Content-ID") {
			return subject, body
		}
		if first == nil {
			first = body
		}
	}
	return subject, first
}

var docMarkup = regexp.MustCompile(`(?s)<!--.*?-->|<(/?[a-zA-Z!][^\s/>]*)(?:[^>"']|"[^"]*"|'[^']*')*>`)
var docClose = map[string]*regexp.Regexp{
	"script": regexp.MustCompile(`(?i)</script\s*>`),
	"style":  regexp.MustCompile(`(?i)</style\s*>`),
	"title":  regexp.MustCompile(`(?i)</title\s*>`),
}

func docHTML(s string) (string, string) {
	var b strings.Builder
	title := ""
	for len(s) > 0 && b.Len() < MaxText {
		loc := docMarkup.FindStringSubmatchIndex(s)
		if loc == nil {
			b.WriteString(clipUTF8(s, MaxText-b.Len()))
			break
		}
		b.WriteString(clipUTF8(s[:loc[0]], MaxText-b.Len()))
		if loc[2] < 0 {
			s = s[loc[1]:]
			continue
		}
		name := strings.ToLower(s[loc[2]:loc[3]])
		s = s[loc[1]:]
		if re := docClose[name]; re != nil {
			end := re.FindStringIndex(s)
			if end == nil {
				break
			}
			if name == "title" {
				title = clipUTF8(strings.TrimSpace(html.UnescapeString(s[:end[0]])), 4096)
			}
			s = s[end[1]:]
			continue
		}
		switch strings.TrimPrefix(name, "/") {
		case "p", "br", "div", "h1", "h2", "h3", "h4", "h5", "h6", "li", "tr", "section", "article":
			b.WriteByte('\n')
		case "td", "th":
			if name[0] == '/' {
				b.WriteByte('\t')
			}
		}
	}
	var result strings.Builder
	for line := range strings.SplitSeq(html.UnescapeString(b.String()), "\n") {
		if line = strings.TrimSpace(line); line != "" {
			if result.Len() > 0 {
				result.WriteByte('\n')
			}
			result.WriteString(line)
		}
	}
	return title, result.String()
}

func docLatin(c byte, cp int) rune {
	if c < 128 {
		return rune(c)
	}
	if cp == 1254 {
		switch c {
		case 0xd0:
			return 'Ğ'
		case 0xdd:
			return 'İ'
		case 0xde:
			return 'Ş'
		case 0xf0:
			return 'ğ'
		case 0xfd:
			return 'ı'
		case 0xfe:
			return 'ş'
		}
	}
	if cp == 1257 {
		return []rune("€�‚�„…†‡�‰�‹�¨ˇ¸�‘’“”•–—�™�›�¯˛� �¢£¤�¦§Ø©Ŗ«¬­®Æ°±²³´µ¶·ø¹ŗ»¼½¾æĄĮĀĆÄÅĘĒČÉŹĖĢĶĪĻŠŃŅÓŌÕÖ×ŲŁŚŪÜŻŽßąįāćäåęēčéźėģķīļšńņóōõö÷ųłśūüżž˙")[c-128]
	}
	if cp == 1250 {
		return []rune("€�‚�„…†‡�‰Š‹ŚŤŽŹ�‘’“”•–—�™š›śťžź ˇ˘Ł¤Ą¦§¨©Ş«¬­®Ż°±˛ł´µ¶·¸ąş»Ľ˝ľżŔÁÂĂÄĹĆÇČÉĘËĚÍÎĎĐŃŇÓÔŐÖ×ŘŮÚŰÜÝŢßŕáâăäĺćçčéęëěíîďđńňóôőö÷řůúűüýţ˙")[c-128]
	}
	if c < 160 {
		return []rune("€�‚ƒ„…†‡ˆ‰Š‹Œ�Ž��‘’“”•–—˜™š›œ�žŸ")[c-128]
	}
	return rune(c)
}
func docRTF(s string) string {
	type state struct {
		skip   bool
		uc, cp int
	}
	st := state{uc: 1, cp: 1252}
	var stack []state
	var u []uint16
	fallback, font, base := 0, 0, 1252
	fonts := map[int]int{} // code page of a font, from its character set
	var lead byte          // first half of a Chinese character
	emit := func(v rune) {
		lead = 0
		if fallback > 0 {
			fallback--
		} else if !st.skip {
			u = append(u, uint16(v))
		}
	}
	// high is one byte of text in the current code page.
	high := func(c byte) {
		if st.cp != 936 || st.skip || fallback > 0 || lead == 0 && c < 0x81 {
			emit(docLatin(c, st.cp))
			return
		}
		if lead == 0 {
			lead = c
			return
		}
		pair, _ := simplifiedchinese.GBK.NewDecoder().Bytes([]byte{lead, c})
		lead = 0
		u = utf16.AppendRune(u, []rune(string(pair) + "�")[0])
	}
	for i := 0; i < len(s) && len(u) < MaxText; i++ {
		c := s[i]
		switch c {
		case '{':
			if len(stack) >= 96 {
				return ""
			}
			stack = append(stack, st)
		case '}':
			if len(stack) == 0 {
				return ""
			}
			st = stack[len(stack)-1]
			stack = stack[:len(stack)-1]
			fallback = 0
		case '\r', '\n':
		case '\\':
			i++
			if i >= len(s) {
				break
			}
			switch s[i] {
			case '*':
				st.skip = true
			case '\'':
				if i+2 < len(s) {
					n, e := strconv.ParseUint(s[i+1:i+3], 16, 8)
					if e == nil {
						high(byte(n))
					}
					i += 2
				}
			case '\\', '{', '}':
				emit(rune(s[i]))
			case '~':
				emit(' ')
			case '\n', '\r':
				emit('\n')
			default:
				j := i
				for j < len(s) && ((s[j] >= 'a' && s[j] <= 'z') || (s[j] >= 'A' && s[j] <= 'Z')) {
					j++
				}
				if j == i {
					continue
				}
				cmd := s[i:j]
				k := j
				if k < len(s) && s[k] == '-' {
					k++
				}
				for k < len(s) && s[k] >= '0' && s[k] <= '9' {
					k++
				}
				n := docInt(s[j:k])
				if k < len(s) && s[k] == ' ' {
					k++
				}
				i = k - 1
				switch cmd {
				case "fonttbl", "colortbl", "stylesheet", "info", "pict", "object", "header", "footer", "fldinst", "annotation", "deleted", "listtable", "listoverridetable", "generator", "filetbl", "datastore", "themedata", "shppict", "nonshppict":
					st.skip = true
				case "bin":
					i += min(len(s), max(0, n))
				case "ansicpg":
					st.cp, base = n, n
				case "f":
					font = n
					if cp := fonts[n]; cp != 0 && !st.skip {
						st.cp = cp
					} else if !st.skip {
						st.cp = base
					}
				case "fcharset":
					if n == 134 && len(fonts) < 4096 {
						fonts[font] = 936
					}
				case "uc":
					st.uc = min(64, max(n, 0))
				case "u":
					fallback = 0
					emit(rune(uint16(n)))
					fallback = st.uc
				case "par", "line", "row":
					emit('\n')
				case "tab", "cell":
					emit('\t')
				case "emdash":
					emit('—')
				case "endash":
					emit('–')
				case "bullet":
					emit('•')
				}
			}
		default:
			if lead != 0 || c >= 0x80 {
				high(c)
			} else {
				emit(rune(c))
			}
		}
	}
	return strings.TrimSpace(string(utf16.Decode(u)))
}
