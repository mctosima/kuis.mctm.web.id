package login

import (
	"bytes"
	"context"
	"crypto/rsa"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"sync"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
	"github.com/go-jose/go-jose/v4"
)

const (
	// We assume that Google publishes a new key well before using it. If it does not, a login
	// with the new key can fail for at most this long.
	keysFresh  = time.Minute
	keysFailed = 5 * time.Second // after a fetch that failed
	maxKeys    = 1 << 20
)

// remoteKeys fetches the keys when the first token arrives, and again when a token names
// a key that is not known. Anyone can make up such a token, so keyFetch slows that down.
func remoteKeys(url string) oidc.KeySet {
	client := &http.Client{Timeout: keysTimeout, Transport: &keyFetch{next: http.DefaultTransport}}
	return oidc.NewRemoteKeySet(oidc.ClientContext(context.Background(), client), url)
}

// keyFetch asks Google at most once in a while, and in between repeats the last answer.
// The key set above it keeps using the keys it already has.
type keyFetch struct {
	next http.RoundTripper

	mu    sync.Mutex
	until time.Time // when the last answer is too old
	body  []byte
	err   error
}

func (k *keyFetch) RoundTrip(r *http.Request) (*http.Response, error) {
	k.mu.Lock()
	defer k.mu.Unlock()
	if !time.Now().Before(k.until) {
		k.body, k.err = k.fetch(r)
		lasts := keysFresh
		if k.err != nil {
			lasts = keysFailed
		}
		k.until = time.Now().Add(lasts)
	}
	if k.err != nil {
		return nil, k.err
	}
	return &http.Response{
		Status: "200 OK", StatusCode: http.StatusOK, Proto: "HTTP/1.1", ProtoMajor: 1, ProtoMinor: 1, Header: http.Header{},
		Body: io.NopCloser(bytes.NewReader(k.body)), ContentLength: int64(len(k.body)), Request: r,
	}, nil
}

func (k *keyFetch) fetch(r *http.Request) ([]byte, error) {
	res, err := k.next.RoundTrip(r)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("the keys of Google: %s", res.Status)
	}
	body, err := io.ReadAll(io.LimitReader(res.Body, maxKeys))
	if err == nil && !hasKey(body) {
		err = errors.New("the keys of Google: no usable key")
	}
	return body, err
}

// hasKey reports whether an answer has at least one key that can check a login. Without
// one, the key set would forget the good keys that it has.
func hasKey(body []byte) bool {
	var set struct {
		Keys []json.RawMessage `json:"keys"`
	}
	if json.Unmarshal(body, &set) != nil {
		return false
	}
	for _, raw := range set.Keys {
		var key jose.JSONWebKey
		if json.Unmarshal(raw, &key) != nil {
			continue // of a kind that we do not know
		}
		if _, ok := key.Key.(*rsa.PublicKey); ok && (key.Algorithm == "" || key.Algorithm == oidc.RS256) {
			return true
		}
	}
	return false
}
