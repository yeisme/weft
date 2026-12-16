package share

import (
	"encoding/hex"
	"encoding/json"
	"os"
	"testing"
)

func TestGoldenChunkVector(t *testing.T) {
	raw, err := os.ReadFile("testdata/vectors.json")
	if err != nil {
		t.Fatal(err)
	}
	var vector struct {
		Chunk struct {
			KeyHex        string `json:"key_hex"`
			ObjectID      string `json:"object_id"`
			Index         uint64 `json:"index"`
			Count         uint64 `json:"count"`
			Plaintext     string `json:"plaintext"`
			CiphertextHex string `json:"ciphertext_hex"`
		} `json:"chunk"`
	}
	if err := json.Unmarshal(raw, &vector); err != nil {
		t.Fatal(err)
	}
	key, err := hex.DecodeString(vector.Chunk.KeyHex)
	if err != nil {
		t.Fatal(err)
	}
	got, err := EncryptChunk(key, vector.Chunk.ObjectID, vector.Chunk.Index, vector.Chunk.Count, []byte(vector.Chunk.Plaintext))
	if err != nil {
		t.Fatal(err)
	}
	want, err := hex.DecodeString(vector.Chunk.CiphertextHex)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != string(want) {
		t.Fatalf("golden ciphertext = %x, want %x", got, want)
	}
}
