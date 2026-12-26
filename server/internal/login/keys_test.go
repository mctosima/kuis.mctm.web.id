package login

import (
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
)

// googleKeys answers as the address with Google's keys does.
type googleKeys struct {
	keys    map[string]*rsa.PrivateKey
	broken  bool
	body    string // instead of the keys
	fetches int
}

func (g *googleKeys) RoundTrip(r *http.Request) (*http.Response, error) {
	g.fetches++
	if g.broken {
		return nil, errors.New("no network")
	}
	if g.body != "" {
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(g.body))}, nil
	}
	var list []string
	for kid, key := range g.keys {
		list = append(list, fmt.Sprintf(`{"kty":"RSA","alg":"RS256","use":"sig","kid":%q,"n":%q,"e":%q}`, kid,
			base64.RawURLEncoding.EncodeToString(key.N.Bytes()), base64.RawURLEncoding.EncodeToString(big.NewInt(int64(key.E)).Bytes())))
	}
	return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{"keys":[` + strings.Join(list, ",") + `]}`))}, nil
}

func signed(t *testing.T, kid string, key *rsa.PrivateKey) string {
	t.Helper()
	text := base64.RawURLEncoding.EncodeToString(fmt.Appendf(nil, `{"alg":"RS256","kid":%q}`, kid)) + "." + base64.RawURLEncoding.EncodeToString([]byte(`{}`))
	sum := sha256.Sum256([]byte(text))
	signature, err := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, sum[:])
	if err != nil {
		t.Fatal(err)
	}
	return text + "." + base64.RawURLEncoding.EncodeToString(signature)
}

// A made-up key must not make the server fetch each time, and a real new key must still arrive.
func TestKeysAreNotFetchedAgainAndAgain(t *testing.T) {
	var key [3]*rsa.PrivateKey
	for i := range key {
		var err error
		if key[i], err = rsa.GenerateKey(rand.Reader, 2048); err != nil {
			t.Fatal(err)
		}
	}
	synctest.Test(t, func(t *testing.T) {
		google := &googleKeys{keys: map[string]*rsa.PrivateKey{"one": key[0]}, broken: true}
		client := &http.Client{Transport: &keyFetch{next: google}}
		set := oidc.NewRemoteKeySet(oidc.ClientContext(t.Context(), client), "https://keys.test/")
		check := func(what, kid string, by *rsa.PrivateKey, works bool, fetches int) {
			t.Helper()
			_, err := set.VerifySignature(t.Context(), signed(t, kid, by))
			synctest.Wait()
			if (err == nil) != works || google.fetches != fetches {
				t.Errorf("%s: %v after %d fetches, want it to work %v after %d", what, err, google.fetches, works, fetches)
			}
		}
		check("no network", "one", key[0], false, 1)
		google.broken = false
		check("just after that", "one", key[0], false, 1)
		time.Sleep(keysFailed)
		check("the network is back", "one", key[0], true, 2)
		for range 50 {
			check("made-up key", "fake", key[2], false, 2)
		}
		google.keys["two"] = key[1]
		check("the known key", "one", key[0], true, 2)
		time.Sleep(keysFresh)
		check("a new key of Google", "two", key[1], true, 3)
		check("made-up key again", "fake", key[2], false, 3)

		google.broken = true
		time.Sleep(keysFresh)
		check("made-up key without a network", "fake", key[2], false, 4)
		check("known keys without a network", "two", key[1], true, 4)

		google.broken = false
		fetches := 4
		for _, google.body = range []string{
			`<html>`, `{}`, `{"keys":[]}`, `{"keys":[{}]}`, `{"keys":[{"kty":"RSA","kid":"two"}]}`,
			`{"keys":[{"kty":"RSA","kid":"two","alg":"RSA-OAEP","n":"` + base64.RawURLEncoding.EncodeToString(key[1].N.Bytes()) + `","e":"AQAB"}]}`,
		} {
			time.Sleep(keysFailed)
			fetches++
			check("made-up key and the answer "+google.body, "fake", key[2], false, fetches)
			check("known keys after the answer "+google.body, "two", key[1], true, fetches)
		}
		google.body = ""
		google.keys["three"] = key[2]
		time.Sleep(keysFailed)
		check("a new key after wrong answers", "three", key[2], true, fetches+1)
	})
}
