package main

import (
	"bytes"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"maps"
	"net"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/coreos/go-oidc/v3/oidc"

	"kuis/internal/game"
	"kuis/internal/library"
	"kuis/internal/login"
)

const testSite = "https://kuis.test"

// fakeGoogle signs tokens the way Google does.
type fakeGoogle struct{ key *rsa.PrivateKey }

func (g fakeGoogle) sign(t *testing.T, claims map[string]any) string {
	t.Helper()
	body, err := json.Marshal(claims)
	if err != nil {
		t.Fatal(err)
	}
	text := base64.RawURLEncoding.EncodeToString([]byte(`{"alg":"RS256"}`)) + "." + base64.RawURLEncoding.EncodeToString(body)
	sum := sha256.Sum256([]byte(text))
	signature, err := rsa.SignPKCS1v15(rand.Reader, g.key, crypto.SHA256, sum[:])
	if err != nil {
		t.Fatal(err)
	}
	return text + "." + base64.RawURLEncoding.EncodeToString(signature)
}

func newFakeGoogle(t *testing.T) fakeGoogle {
	key, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	return fakeGoogle{key}
}

// loginServer runs with Google login on, over HTTPS as in a release.
func loginServer(t *testing.T, quizFile ...string) (*httptest.Server, fakeGoogle) {
	return loginServerFor(t, login.NewMemory(), quizFile...)
}

func loginServerFor(t *testing.T, accounts login.Accounts, quizFile ...string) (*httptest.Server, fakeGoogle) {
	return mailServer(t, accounts, nil, quizFile...)
}

func mailServer(t *testing.T, accounts login.Accounts, mail mailer, quizFile ...string) (*httptest.Server, fakeGoogle) {
	google := newFakeGoogle(t)
	l := login.New(login.Config{
		ClientID: "client", AdminEmail: "Admin@example.com", Site: testSite,
		Keys: &oidc.StaticKeySet{PublicKeys: []crypto.PublicKey{google.key.Public()}},
	}, accounts)
	s := &server{hub: game.NewHub(game.DefaultLimits, nil), quizFile: append(quizFile, "sample-quiz.json")[0], quizzes: library.NewMemory(), publicURL: testSite, port: "0", login: l, mail: mail}
	srv := httptest.NewTLSServer(s.routes(t.TempDir()))
	t.Cleanup(srv.Close)
	return srv, google
}

// teacher is one browser with its own cookies, on the site's page.
type teacher struct {
	t   *testing.T
	srv *httptest.Server
	c   *http.Client
}

func newTeacher(t *testing.T, srv *httptest.Server) *teacher {
	jar, _ := cookiejar.New(nil)
	return &teacher{t, srv, &http.Client{Transport: srv.Client().Transport, Jar: jar}}
}

func (b *teacher) do(method, path string, body any) (int, string, http.Header) {
	b.t.Helper()
	raw, _ := json.Marshal(body)
	req, _ := http.NewRequest(method, b.srv.URL+path, bytes.NewReader(raw))
	req.Header.Set("Origin", testSite)
	res, err := b.c.Do(req)
	if err != nil {
		b.t.Fatal(err)
	}
	defer res.Body.Close()
	var out bytes.Buffer
	_, _ = out.ReadFrom(res.Body)
	return res.StatusCode, out.String(), res.Header
}

func (b *teacher) want(method, path string, status int, part string) {
	b.t.Helper()
	if got, body, _ := b.do(method, path, nil); got != status || !strings.Contains(body, part) {
		b.t.Errorf("%s %s: %d %s, want %d with %s", method, path, got, body, status, part)
	}
}

// start presses the button and returns what the page sends to Google.
func (b *teacher) start() url.Values {
	b.t.Helper()
	_, body, _ := b.do("POST", "/api/login/start", nil)
	var answer struct{ URL string }
	if err := json.Unmarshal([]byte(body), &answer); err != nil {
		b.t.Fatal(err)
	}
	u, err := url.Parse(answer.URL)
	if err != nil || u.Host != "accounts.google.com" {
		b.t.Fatalf("login address %q", answer.URL)
	}
	return u.Query()
}

func claimsFor(q url.Values, email string) map[string]any {
	return map[string]any{
		"iss": "https://accounts.google.com", "aud": "client", "sub": "id-" + email, "nonce": q.Get("nonce"),
		"iat": time.Now().Unix(), "exp": time.Now().Add(time.Hour).Unix(), "email": email, "email_verified": true, "name": "Guru",
	}
}

func (b *teacher) logIn(g fakeGoogle, email string) {
	b.t.Helper()
	q := b.start()
	if status, body, _ := b.do("POST", "/api/login", map[string]string{"id_token": g.sign(b.t, claimsFor(q, email)), "state": q.Get("state")}); status != 200 {
		b.t.Fatalf("login: %d %s", status, body)
	}
}

func TestAdminLogsInAndOut(t *testing.T) {
	srv, google := loginServer(t)
	b := newTeacher(t, srv)
	b.want("GET", "/api/me", 200, `{"login":true}`)
	b.want("GET", "/api/quizzes", 401, "login_required")
	b.want("POST", "/api/games", 401, "login_required")

	if q := b.start(); q.Get("redirect_uri") != testSite+"/masuk" || q.Get("response_type") != "id_token" || q.Get("client_id") != "client" || q.Get("hl") != "id" {
		t.Errorf("sent to Google: %v", q)
	}
	b.logIn(google, "admin@example.com")
	b.want("GET", "/api/me", 200, `"role":"admin"`)
	b.want("GET", "/api/quizzes", 200, "title")
	b.want("POST", "/api/games", 201, "code")

	u, _ := url.Parse(srv.URL)
	old := b.c.Jar.Cookies(u)
	b.want("POST", "/api/logout", 200, "ok")
	b.want("POST", "/api/games", 401, "login_required")
	b.c.Jar.SetCookies(u, old) // a copied cookie is useless after logging out
	b.want("GET", "/api/me", 200, `{"login":true}`)
}

func TestOtherAccountsCannotHost(t *testing.T) {
	srv, google := loginServer(t)
	b := newTeacher(t, srv)
	b.logIn(google, "someone@example.com")
	b.want("GET", "/api/me", 200, `"may_host":false`)
	b.want("GET", "/api/quizzes", 403, "not_host")
	b.want("POST", "/api/games", 403, "not_host")
}

func TestLoginRefusesWrongTokens(t *testing.T) {
	srv, google := loginServer(t)
	for name, c := range map[string]struct {
		change map[string]any
		signer fakeGoogle
		state  string
		want   string
	}{
		"unverified email":        {change: map[string]any{"email_verified": false}, want: "email_unverified"},
		"no word on verification": {change: map[string]any{"email_verified": nil}, want: "email_unverified"},
		"no email":                {change: map[string]any{"email": ""}, want: "email_unverified"},
		"for another app":         {change: map[string]any{"aud": "other"}, want: "login_failed"},
		"from another issuer":     {change: map[string]any{"iss": "https://evil.example"}, want: "login_failed"},
		"too old":                 {change: map[string]any{"exp": time.Now().Add(-time.Hour).Unix()}, want: "login_failed"},
		"signed long ago":         {change: map[string]any{"iat": time.Now().Add(-11 * time.Minute).Unix()}, want: "login_expired"},
		"from before a restart":   {change: map[string]any{"iat": time.Now().Add(-5 * time.Second).Unix()}, want: "login_expired"},
		"no time of signing":      {change: map[string]any{"iat": 0}, want: "login_expired"},
		"not signed by Google":    {signer: newFakeGoogle(t), want: "login_failed"},
		"another nonce":           {change: map[string]any{"nonce": "x"}, want: "login_expired"},
		"another state":           {state: "x", want: "login_expired"},
	} {
		t.Run(name, func(t *testing.T) {
			b := newTeacher(t, srv)
			q := b.start()
			claims := claimsFor(q, "admin@example.com")
			maps.Copy(claims, c.change)
			if c.signer.key == nil {
				c.signer = google
			}
			if c.state == "" {
				c.state = q.Get("state")
			}
			status, body, _ := b.do("POST", "/api/login", map[string]string{"id_token": c.signer.sign(t, claims), "state": c.state})
			if status < 400 || !strings.Contains(body, c.want) {
				t.Errorf("%d %s, want %s", status, body, c.want)
			}
			b.want("GET", "/api/me", 200, `{"login":true}`)
		})
	}
}

// Someone else's answer from Google, or the same one twice, must not log this browser in.
func TestLoginBelongsToOneBrowserAndOneAttempt(t *testing.T) {
	srv, google := loginServer(t)
	a, other := newTeacher(t, srv), newTeacher(t, srv)
	q := a.start()
	answer := map[string]string{"id_token": google.sign(t, claimsFor(q, "admin@example.com")), "state": q.Get("state")}
	other.start()
	if status, body, _ := other.do("POST", "/api/login", answer); status != 400 || !strings.Contains(body, "login_expired") {
		t.Errorf("another browser: %d %s", status, body)
	}
	u, _ := url.Parse(srv.URL)
	attempt := a.c.Jar.Cookies(u)
	if status, _, _ := a.do("POST", "/api/login", answer); status != 200 {
		t.Errorf("first use: %d", status)
	}
	a.c.Jar.SetCookies(u, attempt) // a script that ignores the order to forget the attempt
	if status, _, _ := a.do("POST", "/api/login", answer); status != 400 {
		t.Errorf("second use: %d", status)
	}
}

func TestSessionCookieIsProtected(t *testing.T) {
	srv, google := loginServer(t)
	b := newTeacher(t, srv)
	q := b.start()
	_, _, h := b.do("POST", "/api/login", map[string]string{"id_token": google.sign(t, claimsFor(q, "admin@example.com")), "state": q.Get("state")})
	found := false
	for _, line := range h.Values("Set-Cookie") {
		if !strings.HasPrefix(line, "__Host-kuis_session=") {
			continue
		}
		found = true
		for _, part := range []string{"Path=/", "HttpOnly", "Secure", "SameSite=Lax"} {
			if !strings.Contains(line, part) {
				t.Errorf("no %s", part)
			}
		}
	}
	if !found {
		t.Error("no session cookie")
	}
}

func TestOnlyTheSiteMayCallTheServer(t *testing.T) {
	srv, google := loginServer(t)
	b := newTeacher(t, srv)
	b.logIn(google, "admin@example.com")
	for origin, allowed := range map[string]bool{
		testSite: true, "http://kuis.test": false, "https://other.kuis.test": false, "https://evil.example": false, "null": false,
	} {
		for _, method := range []string{"OPTIONS", "POST"} {
			req, _ := http.NewRequest(method, srv.URL+"/api/games", nil)
			req.Header.Set("Origin", origin)
			res, err := b.c.Do(req)
			if err != nil {
				t.Fatal(err)
			}
			res.Body.Close()
			header := res.Header.Get("Access-Control-Allow-Origin")
			if allowed != (header == testSite) || allowed != (res.Header.Get("Access-Control-Allow-Credentials") == "true") {
				t.Errorf("%s from %s: allowed origin %q", method, origin, header)
			}
			if method == "POST" && (res.StatusCode == 201) != allowed {
				t.Errorf("POST from %s: %d", origin, res.StatusCode)
			}
		}
	}
}

func TestLoginOff(t *testing.T) {
	b := newTeacher(t, testServer(t))
	b.want("GET", "/api/me", 200, `{"login":false}`)
}

func TestLoginSettings(t *testing.T) {
	for _, c := range []struct {
		client, admin string
		on, ok        bool
	}{{"", "", false, true}, {"id", "a@example.com", true, true}, {"id", "", false, false}, {"", "a@example.com", false, false}} {
		t.Setenv("GOOGLE_CLIENT_ID", c.client)
		t.Setenv("ADMIN_EMAIL", c.admin)
		l, err := openLogin("http://localhost:3109", nil)
		if (l != nil) != c.on || (err == nil) != c.ok {
			t.Errorf("%q and %q: on %v, %v", c.client, c.admin, l != nil, err)
		}
	}
	for public, want := range map[string]string{
		"": "http://localhost:3109", "http://192.168.1.5:3109": "http://localhost:3109", "https://kuis.test/": "https://kuis.test",
	} {
		if got := loginSite(public, "3109"); got != want {
			t.Errorf("site for %q: %q, want %q", public, got, want)
		}
	}
}

// Anyone may connect, so a request that never ends must not keep its connection.
// An open game must.
func TestSlowRequestsAreCutOff(t *testing.T) {
	const limit = 200 * time.Millisecond
	s := &server{hub: game.NewHub(game.DefaultLimits, nil), quizFile: "sample-quiz.json", quizzes: library.NewMemory(), port: "0"}
	srv := httptest.NewUnstartedServer(nil)
	srv.Config = httpServer(s.routes(t.TempDir()), limit)
	srv.Start()
	t.Cleanup(srv.Close)

	ws, _, err := websocket.Dial(t.Context(), srv.URL+"/ws", nil)
	if err != nil {
		t.Fatal(err)
	}
	defer ws.CloseNow()
	for _, line := range []string{"POST /api/games", "OPTIONS /api/games", "GET /version"} {
		c, err := net.Dial("tcp", srv.Listener.Addr().String())
		if err != nil {
			t.Fatal(err)
		}
		defer c.Close()
		fmt.Fprintf(c, "%s HTTP/1.1\r\nHost: x\r\nContent-Length: 1000\r\n\r\n{", line)
		_ = c.SetReadDeadline(time.Now().Add(3 * time.Second))
		if _, err := io.ReadAll(c); err != nil {
			t.Errorf("%s is still open: %v", line, err)
		}
	}
	time.Sleep(2 * limit)
	if err := ws.Write(t.Context(), websocket.MessageText, []byte(`{"type":"join","code":"000000","name":"X"}`)); err != nil {
		t.Fatal(err)
	}
	if _, raw, err := ws.Read(t.Context()); err != nil || !strings.Contains(string(raw), "not_found") {
		t.Errorf("the socket was cut off too: %s, %v", raw, err)
	}
}

func TestLoginStartsOnlyWhereGoogleComesBack(t *testing.T) {
	s := &server{port: "3109", login: login.New(login.Config{ClientID: "client", AdminEmail: "a@example.com", Site: "http://localhost:3109"}, login.NewMemory())}
	for origin, want := range map[string]int{
		"http://localhost:3109": 200, "http://localhost:5173": 200, "http://127.0.0.1:3109": 400, "http://192.168.1.5:3109": 400,
	} {
		req := httptest.NewRequest("POST", "/api/login/start", nil)
		req.Header.Set("Origin", origin)
		rec := httptest.NewRecorder()
		if s.startLogin(rec, req); rec.Code != want || want == 400 && !strings.Contains(rec.Body.String(), "http://localhost:3109/host") {
			t.Errorf("%s: %d %s, want %d", origin, rec.Code, rec.Body, want)
		}
	}
}
