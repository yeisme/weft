package webpage_test

import (
	"testing"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/webpage"
)

func TestNormalize(t *testing.T) {
	cases := []struct{ in, want string }{
		{"  HTTPS://Example.COM  ", "https://example.com/"},
		{"http://example.com:80/a", "http://example.com/a"},
		{"https://example.com:443/a", "https://example.com/a"},
		{"https://example.com:8443/a", "https://example.com:8443/a"},
		{"http://example.com:443/", "http://example.com:443/"},
		{"https://example.com/a#section", "https://example.com/a"},
		{"https://example.com/app#/users/1", "https://example.com/app#/users/1"},
		{"https://example.com/#!/inbox", "https://example.com/#!/inbox"},
		{"https://example.com/a?utm_source=x&b=2&utm_medium=y&a=1", "https://example.com/a?b=2&a=1"},
		{"https://example.com/a?fbclid=1&gclid=2&mc_cid=3&mc_eid=4&spm=a1.b2", "https://example.com/a"},
		{"https://example.com/a?&UTM_Campaign=z", "https://example.com/a"},
		{"https://www.xiaohongshu.com/explore/abc?xsec_token=AB%3D&xsec_source=pc&share_token=s1", "https://www.xiaohongshu.com/explore/abc?xsec_token=AB%3D&xsec_source=pc&share_token=s1"},
		{"https://example.com/a?", "https://example.com/a"},
		{"https://example.com/a?q=a+b&r=c%20d", "https://example.com/a?q=a+b&r=c%20d"},
		{"https://example.com/s?q=中 文", "https://example.com/s?q=%E4%B8%AD%20%E6%96%87"},
		{"https://example.com./x", "https://example.com/x"},
		{"https://BÜCHER.example/", "https://xn--bcher-kva.example/"},
		{"https://[2001:4860:4860::8888]:443/", "https://[2001:4860:4860::8888]/"},
		{"http://0x08.0x08.0x08.0x08/", "http://8.8.8.8/"},
		{"https://example.com/中文/页面", "https://example.com/%E4%B8%AD%E6%96%87/%E9%A1%B5%E9%9D%A2"},
	}
	for _, c := range cases {
		got, err := webpage.Normalize(c.in)
		if err != nil || got != c.want {
			t.Errorf("Normalize(%q) = %q, %v; want %q", c.in, got, err, c.want)
		}
	}
}

// Every way of writing an address that points inside a computer or a network is refused, and refused as forbidden.
func TestNormalizeRefusesPrivateAddresses(t *testing.T) {
	for _, raw := range []string{
		"file:///etc/passwd", "ftp://example.com/x", "javascript:alert(1)", "data:text/html,x",
		"http://127.0.0.1/", "http://127.0.0.1:8080/admin", "http://localhost/", "http://LOCALHOST:3000/", "http://a.localhost/",
		"http://printer.local/", "http://metadata.google.internal/computeMetadata/v1/", "http://router.home.arpa/",
		"http://10.0.0.1/", "http://192.168.1.1/", "http://172.16.5.4/", "http://100.64.0.1/", "http://169.254.169.254/latest/meta-data/",
		"http://0.0.0.0/", "http://0/", "http://127.1/", "http://2130706433/", "http://0x7f000001/", "http://0177.0.0.1/",
		"http://127.0.0.1./", "http://224.0.0.1/", "http://255.255.255.255/",
		"http://[::1]/", "http://[::]/", "http://[fe80::1]/", "http://[fc00::1]/", "http://[fd12:3456::1]/",
		"http://[::ffff:127.0.0.1]/", "http://[::ffff:10.0.0.1]/", "http://[64:ff9b::7f00:1]/", "http://[2002:c0a8:101::]/",
		"http://１２７.０.０.１/", "http://ｌｏｃａｌｈｏｓｔ/", "http://①②⑦.0.0.1/",
	} {
		got, err := webpage.Normalize(raw)
		api, ok := domain.AsAPIError(err)
		if !ok || api.Code != domain.ErrForbiddenOrigin {
			t.Errorf("Normalize(%q) = %q, %v; want a forbidden address", raw, got, err)
		}
	}
}

func TestNormalizeRefusesWhatIsNotAnAddress(t *testing.T) {
	for _, raw := range []string{
		"", "   ", "example.com", "//example.com/x", "http://", "http:///path", "https://user:pw@example.com/",
		"http://example.com@127.0.0.1/", "http://a b.com/", "https://exa\nmple.com/", "http://[fe80::1%25en0]/",
		"http://999.999.999.999/", "http://1.2.3.4.5/", "http://example.com:99999/", "http://exa%41mple.com/",
	} {
		got, err := webpage.Normalize(raw)
		api, ok := domain.AsAPIError(err)
		if !ok || api.Code != domain.ErrInvalidArgument {
			t.Errorf("Normalize(%q) = %q, %v; want an invalid address", raw, got, err)
		}
	}
}

func TestKey(t *testing.T) {
	same := [][2]string{
		{"https://example.com/a?utm_source=x", "https://example.com/a"},
		{"https://example.com/a?share_token=1&xsec_token=2&id=5", "https://example.com/a?id=5"},
		{"https://example.com/a?b=2&a=1", "https://example.com/a?a=1&b=2"},
		{"https://example.com/a#part", "https://example.com/a"},
		{"HTTPS://EXAMPLE.com:443", "https://example.com/"},
		{"https://example.com/%e4%b8%ad", "https://example.com/中"},
		{"https://example.com/%41bc", "https://example.com/Abc"},
		{"https://example.com/a?q=c%20d", "https://example.com/a?q=c+d"},
		{"https://bücher.example/", "https://xn--bcher-kva.example/"},
	}
	for _, c := range same {
		if a, b := webpage.Key(c[0]), webpage.Key(c[1]); a != b || a == "" {
			t.Errorf("Key(%q) = %q, Key(%q) = %q; want the same", c[0], a, c[1], b)
		}
	}
	different := [][2]string{
		{"http://example.com/a", "https://example.com/a"},
		{"https://example.com/a", "https://example.com/a/"},
		{"https://example.com/a", "https://www.example.com/a"},
		{"https://example.com/a?id=1", "https://example.com/a?id=2"},
		{"https://example.com/#/one", "https://example.com/#/two"},
		{"https://example.com/a%2Fb", "https://example.com/a/b"},
		{"https://example.com/Abc", "https://example.com/abc"},
		{"not an address", "also not an address"},
	}
	for _, c := range different {
		if a, b := webpage.Key(c[0]), webpage.Key(c[1]); a == b {
			t.Errorf("Key(%q) and Key(%q) are both %q; want them apart", c[0], c[1], a)
		}
	}
}
