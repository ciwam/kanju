package main

import (
	"crypto/rand"
	"encoding/base64"
	"sync"
	"time"
)

// Server-wide configuration constants. Mirrors the original Spring Boot application.properties.
const (
	DefaultPort   = "28088"
	DefaultDBPath = "data/kanju.db"
	DefaultStatic = "web-react/dist"

	// TokenExpiry is how long a login token stays valid (720h = 30 days).
	TokenExpiry = 720 * time.Hour

	// Douban / scraping timeouts.
	fetchConnectTimeout = 10 * time.Second
	fetchReadTimeout    = 15 * time.Second
)

// tokenEntry is a cached session token.
type tokenEntry struct {
	userID    int64
	role      string
	expiresAt time.Time
}

// TokenCache is an in-memory, concurrency-safe cache of valid session tokens.
type TokenCache struct {
	mu sync.RWMutex
	m  map[string]tokenEntry
}

func newTokenCache() *TokenCache {
	return &TokenCache{m: make(map[string]tokenEntry)}
}

func (c *TokenCache) get(token string) (tokenEntry, bool) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	e, ok := c.m[token]
	if !ok {
		return tokenEntry{}, false
	}
	if time.Now().After(e.expiresAt) {
		return tokenEntry{}, false
	}
	return e, true
}

func (c *TokenCache) put(token string, e tokenEntry) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.m[token] = e
}

func (c *TokenCache) delete(token string) {
	c.mu.Lock()
	defer c.mu.Unlock()
	delete(c.m, token)
}

// generateSalt returns a random 16-byte Base64 salt.
func generateSalt() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	return base64.StdEncoding.EncodeToString(b)
}
