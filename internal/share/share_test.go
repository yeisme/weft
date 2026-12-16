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

func TestChunkRoundTripRejectsSwapDropAndTamper(t *testing.T) {
	key := []byte("0123456789abcdef0123456789abcdef")
	objectID := "00112233445566778899aabbccddeeff"
	chunks := [][]byte{[]byte("first"), []byte("second"), []byte{}}
	sealed := make([][]byte, len(chunks))
	for i, plain := range chunks {
		var err error
		sealed[i], err = EncryptChunk(key, objectID, uint64(i), uint64(len(chunks)), plain)
		if err != nil {
			t.Fatal(err)
		}
		got, err := DecryptChunk(key, objectID, uint64(i), uint64(len(chunks)), sealed[i])
		if err != nil || string(got) != string(plain) {
			t.Fatalf("chunk %d decrypt = %q, %v", i, got, err)
		}
	}
	if _, err := DecryptChunk(key, objectID, 1, uint64(len(chunks)), sealed[0]); err == nil {
		t.Fatal("swapped chunk accepted")
	}
	if _, err := DecryptChunk(key, objectID, 0, uint64(len(chunks)), sealed[0][:len(sealed[0])-1]); err == nil {
		t.Fatal("truncated chunk accepted")
	}
	sealed[1][0] ^= 1
	if _, err := DecryptChunk(key, objectID, 1, uint64(len(chunks)), sealed[1]); err == nil {
		t.Fatal("tampered chunk accepted")
	}
}

func TestPackIDValidation(t *testing.T) {
	if _, err := packBytes("0123456789abcdef0123456789abcdeg"); err == nil {
		t.Fatal("non-hex pack id accepted")
	}
}
