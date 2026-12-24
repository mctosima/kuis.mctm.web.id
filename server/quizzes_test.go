package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"kuis/internal/game"
	"kuis/internal/library"
)

// send checks the answer and returns the id in it, if any.
func (b *teacher) send(method, path string, body any, status int, part string) int64 {
	b.t.Helper()
	got, text, _ := b.do(method, path, body)
	if got != status || !strings.Contains(text, part) {
		b.t.Errorf("%s %s %v: %d %s, want %d with %s", method, path, body, got, text, status, part)
	}
	var answer struct{ ID int64 }
	_ = json.Unmarshal([]byte(text), &answer)
	return answer.ID
}

type ask map[string]any

func TestHostManagesOwnQuizzes(t *testing.T) {
	srv, google := loginServer(t)
	b := newTeacher(t, srv)
	b.logIn(google, "admin@example.com")
	b.send("GET", "/api/quizzes", nil, 200, `"quizzes":[]`)
	b.send("GET", "/api/quizzes", nil, 200, `"sample":{"id":0,"title":"Dasar Algoritma","questions":5}`)

	empty := b.send("POST", "/api/quizzes", ask{"title": "  Baru  "}, 201, `"title":"Baru","questions":0`)
	copied := b.send("POST", "/api/quizzes", ask{"title": "Salinan", "from": 0}, 201, `"questions":5`)
	again := b.send("POST", "/api/quizzes", ask{"title": "Salinan kedua", "from": copied}, 201, `"questions":5`)
	b.send("GET", fmt.Sprint("/api/quizzes/", again), nil, 200, `"title":"Salinan kedua"`)
	b.send("PATCH", fmt.Sprint("/api/quizzes/", copied), ask{"title": "Ujian"}, 200, `"title":"Ujian"`)
	b.send("GET", fmt.Sprint("/api/quizzes/", copied), nil, 200, `"title":"Ujian"`)
	b.send("GET", fmt.Sprint("/api/quizzes/", again), nil, 200, `"title":"Salinan kedua"`)

	b.send("POST", "/api/games", ask{"quiz": copied}, 201, "code")
	b.send("POST", "/api/games", ask{"quiz": empty}, 422, "quiz_invalid")
	b.send("DELETE", fmt.Sprint("/api/quizzes/", copied), nil, 200, "ok")
	b.send("POST", "/api/games", ask{"quiz": copied}, 404, "quiz_not_found")
	b.send("GET", fmt.Sprint("/api/quizzes/", again), nil, 200, `"questions":5`)

	for _, title := range []string{"", "  ", strings.Repeat("x", library.MaxTitle+1)} {
		b.send("POST", "/api/quizzes", ask{"title": title}, 400, "title_invalid")
		b.send("PATCH", fmt.Sprint("/api/quizzes/", again), ask{"title": title}, 400, "title_invalid")
	}
	b.send("POST", "/api/quizzes", ask{"title": "x", "from": 999}, 404, "quiz_not_found")
	b.send("POST", "/api/quizzes", ask{"title": 5}, 400, "bad_request")
	b.send("GET", "/api/quizzes/abc", nil, 404, "quiz_not_found")
	// Everyone shares the sample, so nobody can change it.
	b.send("PATCH", "/api/quizzes/0", ask{"title": "x"}, 404, "quiz_not_found")
	b.send("DELETE", "/api/quizzes/0", nil, 404, "quiz_not_found")
}

func TestQuizzesNeedTheirHost(t *testing.T) {
	srv, google := loginServer(t)
	admin, player, nobody := newTeacher(t, srv), newTeacher(t, srv), newTeacher(t, srv)
	admin.logIn(google, "admin@example.com")
	player.logIn(google, "someone@example.com")
	id := admin.send("POST", "/api/quizzes", ask{"title": "Rahasia", "from": 0}, 201, "id")
	one := fmt.Sprint("/api/quizzes/", id)
	for _, c := range []struct{ method, path string }{
		{"GET", "/api/quizzes"}, {"POST", "/api/quizzes"}, {"GET", one}, {"PATCH", one}, {"DELETE", one},
	} {
		player.send(c.method, c.path, ask{"title": "x"}, 403, "not_host")
		nobody.send(c.method, c.path, ask{"title": "x"}, 401, "login_required")
	}

	// Two hosts: the admin's list is not the other host's list.
	s := &server{quizzes: library.NewMemory()}
	mine, err := s.quizzes.AddQuiz(t.Context(), 1, game.Quiz{Title: "Milik 1"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.quiz(t.Context(), 2, mine); err != library.ErrNotFound {
		t.Errorf("host 2 reads the quiz of host 1: %v", err)
	}
}

func TestOtherSitesCannotChangeQuizzes(t *testing.T) {
	srv, google := loginServer(t)
	b := newTeacher(t, srv)
	b.logIn(google, "admin@example.com")
	path := fmt.Sprint("/api/quizzes/", b.send("POST", "/api/quizzes", ask{"title": "Ada"}, 201, "id"))
	for _, method := range []string{"PATCH", "DELETE"} {
		for origin, want := range map[string]bool{"https://evil.example": false, testSite: true} {
			req, _ := http.NewRequest("OPTIONS", srv.URL+path, nil)
			req.Header.Set("Origin", origin)
			req.Header.Set("Access-Control-Request-Method", method)
			res, err := b.c.Do(req)
			if err != nil {
				t.Fatal(err)
			}
			res.Body.Close()
			if got := strings.Contains(res.Header.Get("Access-Control-Allow-Methods"), method); got != want {
				t.Errorf("%s from %s: allowed %v", method, origin, got)
			}
		}
		req, _ := http.NewRequest(method, srv.URL+path, strings.NewReader(`{"title":"Diganti"}`))
		req.Header.Set("Origin", "https://evil.example")
		res, err := b.c.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != 403 {
			t.Errorf("%s from another site: %d", method, res.StatusCode)
		}
	}
	b.send("GET", path, nil, 200, `"title":"Ada"`)
}

// A mistake in the quiz file must not hide the host's own quizzes.
func TestBrokenSample(t *testing.T) {
	file := filepath.Join(t.TempDir(), "rusak.json")
	if err := os.WriteFile(file, []byte(`{"title":"x","questions":[]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	srv, google := loginServer(t, file)
	b := newTeacher(t, srv)
	b.logIn(google, "admin@example.com")
	b.send("POST", "/api/quizzes", ask{"title": "Ada"}, 201, "id")
	b.send("GET", "/api/quizzes", nil, 200, `"sample_error":"quiz has no questions"`)
	b.send("GET", "/api/quizzes", nil, 200, `"title":"Ada"`)
	b.send("POST", "/api/games", ask{"quiz": 0}, 422, "quiz_invalid")
	b.send("POST", "/api/quizzes", ask{"title": "x", "from": 0}, 422, "quiz_invalid")
}
