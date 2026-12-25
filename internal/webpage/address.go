package webpage

import (
	"cmp"
	"net"
	"net/netip"
	"net/url"
	"slices"
	"strconv"
	"strings"

	"golang.org/x/net/idna"

	"github.com/yeisme/weft/internal/domain"
)

// Normalize returns the form of an address that Weft opens: http or https, a lower-case host, no default port and none of
// the parameters that only count visitors. A fragment stays only when it is a route (#! or #/). An address that points
// inside a computer or a private network is refused, however it is written.
func Normalize(raw string) (string, error) {
	u, err := parseAddress(raw)
	if err != nil {
		return "", err
	}
	u.RawQuery = queryOf(u, isCounter)
	u.ForceQuery = false
	return u.String(), nil
}

// Key is the form in which two addresses are compared. On top of Normalize it leaves out what a site needs to open a page
// but which does not say which page it is (share_token, xsec_*), puts the other parameters in one order and writes percent
// escapes one way. Something that is not an address Weft would open is its own key.
func Key(raw string) string {
	u, err := parseAddress(raw)
	if err != nil {
		return strings.TrimSpace(raw)
	}
	var pairs [][2]string
	for _, part := range strings.Split(queryOf(u, func(name string) bool { return isCounter(name) || isShare(name) }), "&") {
		if part == "" {
			continue
		}
		name, value, hasValue := strings.Cut(part, "=")
		if hasValue {
			value = "=" + url.QueryEscape(unescapeQuery(value))
		}
		pairs = append(pairs, [2]string{url.QueryEscape(unescapeQuery(name)), value})
	}
	slices.SortStableFunc(pairs, func(a, b [2]string) int { return cmp.Or(cmp.Compare(a[0], b[0]), cmp.Compare(a[1], b[1])) })
	key := u.Scheme + "://" + u.Host + oneEscaping(u.EscapedPath())
	for i, p := range pairs {
		key += map[bool]string{true: "?", false: "&"}[i == 0] + p[0] + p[1]
	}
	if u.Fragment != "" {
		key += "#" + u.EscapedFragment()
	}
	return key
}

func invalidAddress(message string) error {
	return domain.NewError(domain.ErrInvalidArgument, message)
}

func forbiddenAddress() error {
	return domain.NewError(domain.ErrForbiddenOrigin, "blocked private or loopback network target")
}

func parseAddress(raw string) (*url.URL, error) {
	s := strings.TrimSpace(raw)
	if s == "" || strings.ContainsFunc(s, func(r rune) bool { return r < 0x20 || r == 0x7f }) {
		return nil, invalidAddress("that is not a web address")
	}
	u, err := url.Parse(s)
	if err != nil {
		return nil, invalidAddress("that is not a web address")
	}
	switch u.Scheme { // url.Parse has made it lower case
	case "http", "https":
	case "":
		return nil, invalidAddress("a web address starts with http:// or https://")
	default:
		return nil, domain.NewError(domain.ErrForbiddenOrigin, "only http and https addresses can be opened")
	}
	if u.Opaque != "" || u.Host == "" {
		return nil, invalidAddress("that is not a web address")
	}
	if u.User != nil {
		return nil, invalidAddress("an address with a user name or password in it is not opened")
	}
	host, err := canonicalHost(u.Hostname())
	if err != nil {
		return nil, err
	}
	port := u.Port()
	if port != "" {
		n, err := strconv.Atoi(port)
		if err != nil || n < 1 || n > 65535 {
			return nil, invalidAddress("that is not a web address")
		}
		if u.Scheme == "http" && n == 80 || u.Scheme == "https" && n == 443 {
			port = ""
		}
	}
	switch {
	case port != "":
		u.Host = net.JoinHostPort(host, port)
	case strings.Contains(host, ":"):
		u.Host = "[" + host + "]"
	default:
		u.Host = host
	}
	if u.Path == "" {
		u.Path = "/"
	}
	if !strings.HasPrefix(u.Fragment, "!") && !strings.HasPrefix(u.Fragment, "/") {
		u.Fragment, u.RawFragment = "", ""
	}
	return u, nil
}

// canonicalHost writes a host the way it will be dialled, so that what is checked is what is opened.
func canonicalHost(host string) (string, error) {
	if strings.Contains(host, ":") {
		a, err := netip.ParseAddr(host)
		if err != nil || a.Zone() != "" {
			return "", invalidAddress("that is not a web address")
		}
		if !publicAddr(a) {
			return "", forbiddenAddress()
		}
		return a.String(), nil
	}
	if strings.ContainsFunc(host, func(r rune) bool { return r >= 0x80 }) {
		ascii, err := idna.Lookup.ToASCII(host) // full-width letters and digits become plain ones, as when dialling
		if err != nil {
			return "", invalidAddress("that is not a web address")
		}
		host = ascii
	}
	host = strings.ToLower(strings.TrimRight(host, "."))
	if endsInNumber(host) {
		a, ok := parseIPv4(host)
		if !ok {
			return "", invalidAddress("that is not a web address")
		}
		if !publicAddr(a) {
			return "", forbiddenAddress()
		}
		return a.String(), nil
	}
	if host == "" || strings.ContainsFunc(host, func(r rune) bool {
		return !(r >= 'a' && r <= 'z' || r >= '0' && r <= '9' || r == '-' || r == '.' || r == '_')
	}) {
		return "", invalidAddress("that is not a web address")
	}
	for _, name := range []string{"localhost", "local", "internal", "home.arpa", "ip6-localhost", "ip6-loopback"} {
		if host == name || strings.HasSuffix(host, "."+name) {
			return "", forbiddenAddress()
		}
	}
	return host, nil
}

// endsInNumber is the test browsers use: such a host is an IPv4 address, in whatever base it is written.
func endsInNumber(host string) bool {
	last := host[strings.LastIndexByte(host, '.')+1:]
	if last == "" {
		return false
	}
	if rest, ok := strings.CutPrefix(last, "0x"); ok {
		return strings.Trim(rest, "0123456789abcdef") == ""
	}
	return strings.Trim(last, "0123456789") == ""
}

// parseIPv4 reads the forms inet_aton accepts: 127.1, 2130706433, 0x7f.0.0.1, 0177.0.0.1.
func parseIPv4(host string) (netip.Addr, bool) {
	parts := strings.Split(host, ".")
	if len(parts) > 4 {
		return netip.Addr{}, false
	}
	var total uint64
	for i, part := range parts {
		base := 10
		switch {
		case strings.HasPrefix(part, "0x"):
			base, part = 16, part[2:]
		case len(part) > 1 && part[0] == '0':
			base, part = 8, part[1:]
		}
		var n uint64
		if part != "" {
			var err error
			if n, err = strconv.ParseUint(part, base, 64); err != nil {
				return netip.Addr{}, false
			}
		} else if base == 10 {
			return netip.Addr{}, false
		}
		if i < len(parts)-1 {
			if n > 255 {
				return netip.Addr{}, false
			}
			total |= n << (8 * (3 - i))
			continue
		}
		if n >= 1<<(8*(4-i)) {
			return netip.Addr{}, false
		}
		total |= n
	}
	return netip.AddrFrom4([4]byte{byte(total >> 24), byte(total >> 16), byte(total >> 8), byte(total)}), true
}

// What is not a public address. 198.18.0.0/15 is left out on purpose: proxy tools answer DNS with it for every site.
var privateRanges = func() (out []netip.Prefix) {
	for _, s := range []string{
		"0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24",
		"192.0.2.0/24", "192.168.0.0/16", "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/4", "240.0.0.0/4",
		"::/128", "::1/128", "64:ff9b:1::/48", "100::/64", "2001:db8::/32", "fc00::/7", "fe80::/10", "fec0::/10", "ff00::/8",
	} {
		out = append(out, netip.MustParsePrefix(s))
	}
	return out
}()

// PublicIP says whether Weft may connect to this address.
func PublicIP(ip net.IP) bool {
	a, ok := netip.AddrFromSlice(ip)
	return ok && publicAddr(a)
}

func publicAddr(a netip.Addr) bool {
	a = a.Unmap()
	if !a.IsValid() || slices.ContainsFunc(privateRanges, func(p netip.Prefix) bool { return p.Contains(a) }) {
		return false
	}
	// Some IPv6 addresses carry an IPv4 address and are routed to it.
	if a.Is6() {
		b := a.As16()
		switch {
		case netip.MustParsePrefix("64:ff9b::/96").Contains(a), netip.MustParsePrefix("::/96").Contains(a):
			return publicAddr(netip.AddrFrom4([4]byte(b[12:16])))
		case netip.MustParsePrefix("2002::/16").Contains(a):
			return publicAddr(netip.AddrFrom4([4]byte(b[2:6])))
		}
	}
	return true
}

func isCounter(name string) bool {
	return strings.HasPrefix(name, "utm_") || strings.HasPrefix(name, "mc_") || name == "fbclid" || name == "gclid" || name == "spm"
}

func isShare(name string) bool { return name == "share_token" || strings.HasPrefix(name, "xsec_") }

// queryOf rebuilds the query without the parameters drop names, keeping the order and the spelling of the rest.
func queryOf(u *url.URL, drop func(string) bool) string {
	var kept []string
	for _, part := range strings.Split(u.RawQuery, "&") {
		name, _, _ := strings.Cut(part, "=")
		if part == "" || drop(strings.ToLower(unescapeQuery(name))) {
			continue
		}
		var b strings.Builder
		for i := 0; i < len(part); i++ {
			if c := part[i]; c <= ' ' || c >= 0x7f {
				const hex = "0123456789ABCDEF"
				b.Write([]byte{'%', hex[c>>4], hex[c&15]})
			} else {
				b.WriteByte(c)
			}
		}
		kept = append(kept, b.String())
	}
	return strings.Join(kept, "&")
}

func unescapeQuery(s string) string {
	if out, err := url.QueryUnescape(s); err == nil {
		return out
	}
	return s
}

// oneEscaping writes escapes in upper case and leaves characters that need none unescaped.
func oneEscaping(path string) string {
	var b strings.Builder
	for i := 0; i < len(path); i++ {
		if path[i] != '%' || i+2 >= len(path) {
			b.WriteByte(path[i])
			continue
		}
		n, err := strconv.ParseUint(path[i+1:i+3], 16, 8)
		c := byte(n)
		if err == nil && (c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || strings.IndexByte("-._~", c) >= 0) {
			b.WriteByte(c)
		} else {
			b.WriteString(strings.ToUpper(path[i : i+3]))
		}
		i += 2
	}
	return b.String()
}
