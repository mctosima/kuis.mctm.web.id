package main

import (
	"context"
	"encoding/json"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"

	"kuis/internal/game"
	"kuis/internal/library"
	"kuis/internal/settings"
)

func testServer(t *testing.T) *httptest.Server {
	s := &server{hub: game.NewHub(game.DefaultLimits, nil), quizFile: "sample-quiz.json", quizzes: library.NewMemory(), publicURL: "http://join.test", port: "0"}
	srv := httptest.NewServer(s.routes(t.TempDir()))
	t.Cleanup(srv.Close)
	return srv
}

func TestOnlyTheTeacherPageOpensGames(t *testing.T) {
	srv := testServer(t)
	for origin, want := range map[string]int{"": 201, srv.URL: 201, "http://evil.example": 403} {
		req, _ := http.NewRequest("POST", srv.URL+"/api/games", nil)
		if origin != "" {
			req.Header.Set("Origin", origin)
		}
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.StatusCode != want {
			t.Errorf("origin %q: %d, want %d", origin, res.StatusCode, want)
		}
	}
	h := teacherOnly(func(w http.ResponseWriter, r *http.Request) {})
	for _, c := range [][2]string{{"192.168.1.9:5000", "localhost:3109"}, {"127.0.0.1:5000", "evil.example:3109"}} {
		req := httptest.NewRequest("POST", "/api/games", nil)
		req.RemoteAddr, req.Host = c[0], c[1]
		rec := httptest.NewRecorder()
		if h(rec, req); rec.Code != 403 {
			t.Errorf("%v was allowed", c)
		}
	}
}

func TestSocketRoundTrip(t *testing.T) {
	srv := testServer(t)
	res, err := http.Post(srv.URL+"/api/games", "application/json", nil)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	var g struct{ Code, Token string }
	if err := json.NewDecoder(res.Body).Decode(&g); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	dial := func(hello string) *websocket.Conn {
		c, _, err := websocket.Dial(ctx, srv.URL+"/ws", nil)
		if err != nil {
			t.Fatal(err)
		}
		if err := c.Write(ctx, websocket.MessageText, []byte(hello)); err != nil {
			t.Fatal(err)
		}
		return c
	}
	expect := func(c *websocket.Conn, part string) {
		t.Helper()
		_, raw, err := c.Read(ctx)
		if err != nil || !strings.Contains(string(raw), part) {
			t.Fatalf("want %s, got %s (%v)", part, raw, err)
		}
	}
	check := func(code, token, want string) {
		t.Helper()
		res, err := http.Post(srv.URL+"/api/games/check", "application/json", strings.NewReader(`{"code":"`+code+`","token":"`+token+`"}`))
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		if body, _ := io.ReadAll(res.Body); res.StatusCode != 200 || strings.TrimSpace(string(body)) != want {
			t.Errorf("check %s: %d %s, want %s", code, res.StatusCode, body, want)
		}
	}
	host := dial(`{"type":"host","code":"` + g.Code + `","token":"` + g.Token + `"}`)
	expect(host, `"phase":"lobby"`)
	expect(host, `"join_url":"http://join.test"`)
	// Only the holder of the token learns that the game exists, and the teacher's window keeps it.
	check(g.Code, g.Token, `{"running":true}`)
	check(g.Code, "bad", `{"running":false}`)
	check("000000", g.Token, `{"running":false}`)
	ani := dial(`{"type":"join","code":"` + g.Code + `","name":"Ani"}`)
	expect(ani, `"type":"joined"`)
	expect(ani, `"phase":"lobby"`)
	expect(host, `"name":"Ani"`)
	ani.CloseNow()
	expect(host, `"connected":false`)
	expect(dial(`{"type":"join","code":"000000","name":"X"}`), `"not_found"`)
	expect(dial(`{"type":"host","code":"`+g.Code+`","token":"bad"}`), `"session_expired"`)
}

func TestSocketAsksForAnIDNumber(t *testing.T) {
	out := catchLog(t)
	hub := game.NewHub(game.DefaultLimits, nil)
	s := &server{hub: hub, quizFile: "sample-quiz.json", quizzes: library.NewMemory(), publicURL: "http://join.test", port: "0", limits: newLimits(defaultRates, false)}
	srv := httptest.NewServer(s.routes(t.TempDir()))
	defer srv.Close()
	quiz, err := s.sample()
	if err != nil {
		t.Fatal(err)
	}
	quiz.Settings = settings.Values{"join.student_id": json.RawMessage(`"required"`), "join.student_id_label": json.RawMessage(`"NIM"`)}
	code, _, err := hub.Create(t.Context(), quiz, 0)
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		more map[string]string
		want string
	}{
		{nil, `{"type":"error","error":"student_id_needed","required":true,"label":"NIM","hint":"Misalnya NIM atau nomor induk siswa","max":40}`},
		{map[string]string{"student_id": " "}, `"error":"student_id_missing"`},
		{map[string]string{"student_id": "0012-RAHASIA"}, `"type":"joined"`},
	} {
		message := map[string]string{"type": "join", "code": code, "name": "Ani"}
		maps.Copy(message, c.more)
		conn, _, err := websocket.Dial(t.Context(), srv.URL+"/ws", nil)
		if err != nil {
			t.Fatal(err)
		}
		raw, _ := json.Marshal(message)
		if err := conn.Write(t.Context(), websocket.MessageText, raw); err != nil {
			t.Fatal(err)
		}
		if _, raw, err = conn.Read(t.Context()); err != nil || !strings.Contains(string(raw), c.want) {
			t.Errorf("%v: %s, %v, want %s", c.more, raw, err, c.want)
		}
		conn.CloseNow()
	}
	if strings.Contains(out.String(), "RAHASIA") {
		t.Error("the ID number is in the log")
	}
}

func TestSocketOrigins(t *testing.T) {
	srv := testServer(t)
	for origin, want := range map[string]bool{
		srv.URL: true, "http://join.test": true, "https://join.test": false, "http://evil.example": false, "http://join.test.evil.example": false,
	} {
		c, _, err := websocket.Dial(t.Context(), srv.URL+"/ws", &websocket.DialOptions{HTTPHeader: http.Header{"Origin": {origin}}})
		if err == nil {
			c.CloseNow()
		}
		if (err == nil) != want {
			t.Errorf("origin %q: %v, want accepted %v", origin, err, want)
		}
	}
}

func TestVersion(t *testing.T) {
	res, err := http.Get(testServer(t).URL + "/version")
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	// The update script on the VM compares the whole text.
	if body, _ := io.ReadAll(res.Body); string(body) != `{"commit":"dev"}` {
		t.Errorf("got %q", body)
	}
}
