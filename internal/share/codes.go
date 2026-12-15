package share

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"strings"
)

const crockfordAlphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

func GenerateCode() ([]byte, error) { b := make([]byte, 16); _, err := rand.Read(b); return b, err }

func FormatCode(raw []byte) string {
	if len(raw) != 16 {
		return ""
	}
	var out strings.Builder
	for i := 0; i < 26; i++ {
		var value byte
		for j := 0; j < 5; j++ {
			bit := i*5 + j - 2
			value <<= 1
			if bit >= 0 && bit < 128 && raw[bit/8]&(1<<uint(7-bit%8)) != 0 {
				value |= 1
			}
		}
		if i > 0 && i%4 == 0 {
			out.WriteByte('-')
		}
		out.WriteByte(crockfordAlphabet[value])
	}
	return out.String()
}

func ParseCode(value string) ([]byte, error) {
	s := strings.ToUpper(strings.ReplaceAll(strings.ReplaceAll(strings.TrimSpace(value), "-", ""), " ", ""))
	if len(s) != 26 {
		return nil, errors.New("share code must contain 26 characters")
	}
	// Decode the canonical 128-bit Crockford representation. The first two
	// bits are padding and must be zero.
	out := make([]byte, 16)
	for i, r := range s {
		if r == 'I' || r == 'L' {
			r = '1'
		}
		if r == 'O' {
			r = '0'
		}
		idx := strings.IndexRune(crockfordAlphabet, r)
		if idx < 0 {
			return nil, errors.New("invalid share code")
		}
		if i == 0 && idx > 7 {
			return nil, errors.New("invalid share code")
		}
		for j := 0; j < 5; j++ {
			bit := i*5 + j - 2
			if bit >= 0 && idx&(1<<(4-j)) != 0 {
				out[bit/8] |= 1 << uint(7-bit%8)
			}
		}
	}
	return out, nil
}

func CodeID(code []byte) string {
	h := sha256.New()
	h.Write([]byte("weft.v3.code-id"))
	h.Write([]byte{0})
	h.Write(code)
	return hex.EncodeToString(h.Sum(nil)[:8])
}
