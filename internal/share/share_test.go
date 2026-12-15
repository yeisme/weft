package share

import "testing"

func TestCodeRoundTripAndAmbiguity(t *testing.T) {
	raw := make([]byte, 16)
	for i := range raw {
		raw[i] = byte(i * 17)
	}
	formatted := FormatCode(raw)
	parsed, err := ParseCode(formatted)
	if err != nil {
		t.Fatal(err)
	}
	for i := range raw {
		if parsed[i] != raw[i] {
			t.Fatalf("byte %d = %x, want %x", i, parsed[i], raw[i])
		}
	}
	withSeparators := formatted[:4] + " " + formatted[5:]
	if _, err := ParseCode(withSeparators); err != nil {
		t.Fatal(err)
	}
	if _, err := ParseCode("00000000000000000000000000"); err != nil {
		t.Fatal(err)
	}
}

func TestCryptoRoundTripAndTamper(t *testing.T) {
	cek := []byte("01234567890123456789012345678901")
	packID := "0123456789abcdef0123456789abcdef"
	plain := []byte("sealed manifest")
	ciphertext, err := EncryptContent(cek, packID, 3, plain)
	if err != nil {
		t.Fatal(err)
	}
	got, err := DecryptContent(cek, packID, 3, ciphertext)
	if err != nil || string(got) != string(plain) {
		t.Fatalf("decrypt = %q, %v", got, err)
	}
	ciphertext[len(ciphertext)-1] ^= 1
	if _, err := DecryptContent(cek, packID, 3, ciphertext); err == nil {
		t.Fatal("tampered content decrypted")
	}
	code := []byte("1234567890abcdef")
	wrapped, err := WrapContentKey(code, packID, 3, cek)
	if err != nil {
		t.Fatal(err)
	}
	if got, err := UnwrapContentKey(code, packID, 3, wrapped); err != nil || string(got) != string(cek) {
		t.Fatalf("unwrap = %x, %v", got, err)
	}
	if _, err := UnwrapContentKey([]byte("wrong-code-00000"), packID, 3, wrapped); err == nil {
		t.Fatal("wrong code accepted")
	}
}
