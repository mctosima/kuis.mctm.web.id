package images

import (
	"context"
	"net/http"
	"strconv"
	"sync"
)

const maxMemory = 50_000_000 // bytes; the oldest images do not make room, because a quiz may use them

// Memory keeps images until the server stops, for development without a database. It also serves them.
type Memory struct {
	mu     sync.Mutex
	total  int
	hosts  map[int64]int
	images map[string]memoryImage
}

type memoryImage struct {
	Image
	raw  []byte
	host int64
}

func NewMemory() *Memory {
	return &Memory{hosts: map[int64]int{}, images: map[string]memoryImage{}}
}

func (m *Memory) Add(_ context.Context, host int64, img Image, raw []byte) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := MayAdd(m.hosts[host], int64(m.total), img); err != nil {
		return err
	}
	if m.total+img.Bytes > maxMemory {
		return ErrStorageFull
	}
	m.total += img.Bytes
	m.hosts[host]++
	m.images[img.Key] = memoryImage{img, raw, host}
	return nil
}

func (m *Memory) OwnImages(_ context.Context, host int64, keys []string) (own []string, err error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	for _, key := range keys {
		if img, ok := m.images[key]; ok && img.host == host {
			own = append(own, key)
		}
	}
	return own, nil
}

// URL is an address on this server.
func (m *Memory) URL(key string) string { return "/media/" + key }

// ServeHTTP answers GET /media/{key}.
func (m *Memory) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	m.mu.Lock()
	img, ok := m.images[r.PathValue("key")]
	m.mu.Unlock()
	if !ok {
		http.NotFound(w, r)
		return
	}
	h := w.Header()
	h.Set("Content-Type", img.Type)
	h.Set("Content-Length", strconv.Itoa(img.Bytes))
	h.Set("Cache-Control", cacheControl)
	_, _ = w.Write(img.raw)
}
