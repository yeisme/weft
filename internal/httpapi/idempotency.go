package httpapi

import (
	"crypto/sha256"
	"encoding/hex"
	"sync"
	"time"
)

const (
	maxIdempotencyEntries = 512
	idempotencyTTL        = 15 * time.Minute
)

type idempotencyRecord struct {
	requestHash string
	status      int
	etag        string
	body        []byte
	expiresAt   time.Time
}

type idempotencyStore struct {
	mu      sync.Mutex
	entries map[string]idempotencyRecord
}

func newIdempotencyStore() *idempotencyStore {
	return &idempotencyStore{
		entries: make(map[string]idempotencyRecord),
	}
}

func hashRequestBody(b []byte) string {
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

func (s *idempotencyStore) lookup(key string) (idempotencyRecord, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	rec, ok := s.entries[key]
	if !ok {
		return idempotencyRecord{}, false
	}
	if now.After(rec.expiresAt) {
		delete(s.entries, key)
		return idempotencyRecord{}, false
	}
	return rec, true
}

func (s *idempotencyStore) store(key string, rec idempotencyRecord) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	if len(s.entries) >= maxIdempotencyEntries {
		for k, v := range s.entries {
			if now.After(v.expiresAt) {
				delete(s.entries, k)
			}
		}
		if len(s.entries) >= maxIdempotencyEntries {
			// Evict oldest entry when still at cap.
			var oldestKey string
			var oldestExp time.Time
			for k, v := range s.entries {
				if oldestKey == "" || v.expiresAt.Before(oldestExp) {
					oldestKey = k
					oldestExp = v.expiresAt
				}
			}
			if oldestKey != "" {
				delete(s.entries, oldestKey)
			}
		}
	}
	rec.expiresAt = now.Add(idempotencyTTL)
	s.entries[key] = rec
}
