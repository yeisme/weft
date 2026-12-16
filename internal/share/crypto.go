package share

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"errors"
)

func cryptoRandRead(p []byte) (int, error) { return rand.Read(p) }

func derive(secret, salt []byte, info string, n int) ([]byte, error) {
	return hkdf.Key(sha256.New, secret, salt, info, n)
}

func packBytes(packID string) ([]byte, error) {
	if len(packID) != 32 {
		return nil, errors.New("pack id must be 32 hex characters")
	}
	b, err := hex.DecodeString(packID)
	if err != nil {
		return nil, errors.New("pack id must be hexadecimal")
	}
	return b, nil
}

func versionAAD(label string, packID string, version uint32) ([]byte, error) {
	p, err := packBytes(packID)
	if err != nil {
		return nil, err
	}
	b := append([]byte(label), p...)
	var v [4]byte
	binary.BigEndian.PutUint32(v[:], version)
	return append(b, v[:]...), nil
}

const ShareChunkBytes = 4 * 1024 * 1024

func chunkNonce(index uint64) []byte {
	nonce := make([]byte, 12)
	binary.BigEndian.PutUint64(nonce, index)
	return nonce
}

func chunkAAD(objectID string, index, count uint64) ([]byte, error) {
	id, err := hex.DecodeString(objectID)
	if err != nil || len(id) != 16 {
		return nil, errors.New("object id must be 32 hex characters")
	}
	aad := append([]byte("weft.v3.chunk"), id...)
	var fields [16]byte
	binary.BigEndian.PutUint64(fields[:8], index)
	binary.BigEndian.PutUint64(fields[8:], count)
	return append(aad, fields[:]...), nil
}

// EncryptChunk seals one object chunk. The deterministic nonce is safe because
// object keys are unique and each key is used once per chunk index.
func EncryptChunk(objectKey []byte, objectID string, index, count uint64, plaintext []byte) ([]byte, error) {
	if count == 0 || index >= count {
		return nil, errors.New("invalid chunk index")
	}
	block, err := aes.NewCipher(objectKey)
	if err != nil {
		return nil, err
	}
	g, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	aad, err := chunkAAD(objectID, index, count)
	if err != nil {
		return nil, err
	}
	return g.Seal(nil, chunkNonce(index), plaintext, aad), nil
}

func DecryptChunk(objectKey []byte, objectID string, index, count uint64, ciphertext []byte) ([]byte, error) {
	if count == 0 || index >= count {
		return nil, errors.New("invalid chunk index")
	}
	block, err := aes.NewCipher(objectKey)
	if err != nil {
		return nil, err
	}
	g, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	if len(ciphertext) < g.Overhead() {
		return nil, errors.New("truncated chunk")
	}
	aad, err := chunkAAD(objectID, index, count)
	if err != nil {
		return nil, err
	}
	return g.Open(nil, chunkNonce(index), ciphertext, aad)
}

func EncryptContent(cek []byte, packID string, version uint32, plaintext []byte) ([]byte, error) {
	key, err := derive(cek, nil, "weft.v3.content", 32)
	if err != nil {
		return nil, err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	g, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, g.NonceSize())
	if _, err = rand.Read(nonce); err != nil {
		return nil, err
	}
	aad, err := versionAAD("weft.v3.content", packID, version)
	if err != nil {
		return nil, err
	}
	return g.Seal(nonce, nonce, plaintext, aad), nil
}

func DecryptContent(cek []byte, packID string, version uint32, ciphertext []byte) ([]byte, error) {
	key, err := derive(cek, nil, "weft.v3.content", 32)
	if err != nil {
		return nil, err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	g, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	if len(ciphertext) < g.NonceSize() {
		return nil, errors.New("truncated content")
	}
	aad, err := versionAAD("weft.v3.content", packID, version)
	if err != nil {
		return nil, err
	}
	return g.Open(nil, ciphertext[:g.NonceSize()], ciphertext[g.NonceSize():], aad)
}

func WrapContentKey(code []byte, packID string, version uint32, cek []byte) ([]byte, error) {
	p, err := packBytes(packID)
	if err != nil {
		return nil, err
	}
	key, err := derive(code, p, "weft.v3.kek", 32)
	if err != nil {
		return nil, err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	g, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, g.NonceSize())
	if _, err = rand.Read(nonce); err != nil {
		return nil, err
	}
	aad, err := versionAAD("weft.v3.wrap", packID, version)
	if err != nil {
		return nil, err
	}
	return g.Seal(nonce, nonce, cek, aad), nil
}

func UnwrapContentKey(code []byte, packID string, version uint32, wrapped []byte) ([]byte, error) {
	p, err := packBytes(packID)
	if err != nil {
		return nil, err
	}
	key, err := derive(code, p, "weft.v3.kek", 32)
	if err != nil {
		return nil, err
	}
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	g, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	if len(wrapped) < g.NonceSize() {
		return nil, errors.New("invalid or revoked share code")
	}
	aad, err := versionAAD("weft.v3.wrap", packID, version)
	if err != nil {
		return nil, err
	}
	cek, err := g.Open(nil, wrapped[:g.NonceSize()], wrapped[g.NonceSize():], aad)
	if err != nil {
		return nil, errors.New("invalid or revoked share code")
	}
	return cek, nil
}
