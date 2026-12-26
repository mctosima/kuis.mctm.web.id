package main

import (
	"crypto"
	"net/http"
	"os"
	"testing"

	"github.com/coreos/go-oidc/v3/oidc"

	"kuis/internal/game"
	"kuis/internal/library"
	"kuis/internal/login"
)

// TestServeLoginForBrowsers is not a test by itself: .claude/skills/verify/main-masuk.mjs starts it to try the pages with
// login on. It stands in for Google, and lets every account host. It is a test so that none of this is in the real server.
func TestServeLoginForBrowsers(t *testing.T) {
	port := os.Getenv("KUIS_LOGIN_TEST_PORT")
	if port == "" {
		t.Skip("KUIS_LOGIN_TEST_PORT is not set")
	}
	google := newFakeGoogle(t)
	site := "http://localhost:" + port
	l := login.New(login.Config{
		ClientID: "client", AdminEmail: "admin@example.com", Site: site,
		Keys: &oidc.StaticKeySet{PublicKeys: []crypto.PublicKey{google.key.Public()}},
	}, &hosts{Memory: login.NewMemory()})
	s := &server{hub: game.NewHub(game.DefaultLimits, nil), quizFile: "sample-quiz.json", quizzes: library.NewMemory(), publicURL: site, port: port, login: l}
	pages := s.routes("../web/dist")
	mux := http.NewServeMux()
	mux.Handle("/", pages)
	mux.HandleFunc("GET /test/google", func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(google.sign(t, claimsFor(r.URL.Query(), r.URL.Query().Get("email")))))
	})
	t.Fatal(http.ListenAndServe("127.0.0.1:"+port, mux))
}
