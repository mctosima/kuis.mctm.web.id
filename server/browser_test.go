package main

import (
	"crypto"
	"net/http"
	"os"
	"testing"

	"github.com/coreos/go-oidc/v3/oidc"

	"kuis/internal/game"
	"kuis/internal/images"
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
	limits := game.DefaultLimits
	limits.KeepFinished = 0 // but nothing ticks here by itself, see /test/tick
	pictures, quizzes := images.NewMemory(), library.NewMemory()
	quizzes.HasImage = pictures.Has
	s := &server{hub: game.NewHub(limits, nil), quizFile: "sample-quiz.json", quizzes: quizzes, images: pictures, publicURL: site, port: port, login: l}
	pages := s.routes("../web/dist")
	mux := http.NewServeMux()
	mux.Handle("/", pages)
	mux.HandleFunc("GET /test/google", func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(google.sign(t, claimsFor(r.URL.Query(), r.URL.Query().Get("email")))))
	})
	// What the real server does by itself 30 minutes after the end: it closes the finished games.
	mux.HandleFunc("GET /test/tick", func(http.ResponseWriter, *http.Request) { s.hub.Tick() })
	t.Fatal(http.ListenAndServe("127.0.0.1:"+port, mux))
}
