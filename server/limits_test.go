package main

import (
	"bytes"
	"context"
	"crypto"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"os"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/coder/websocket"
	"github.com/coreos/go-oidc/v3/oidc"

	"kuis/internal/game"
	"kuis/internal/library"
	"kuis/internal/login"
)

const (
	school = "203.0.113.7"
	home   = "198.51.100.9"
)

func catchLog(t *testing.T) *bytes.Buffer {
	var out bytes.Buffer
	log.SetOutput(&out)
	t.Cleanup(func() { log.SetOutput(os.Stderr) })
	return &out
}

func TestLimiterRefusesAFloodAndRecovers(t *testing.T) {
	catchLog(t)
	synctest.Test(t, func(t *testing.T) {
		l := newLimiter("tests", rate{100, time.Second / 10})
		flood, other := netip.MustParseAddr(school), netip.MustParseAddr(home)
		allowed := func(a netip.Addr) (n int) {
			var mu sync.Mutex
			var all sync.WaitGroup
			for range 300 {
				all.Go(func() {
					if l.take(a) {
						mu.Lock()
						n++
						mu.Unlock()
					}
				})
			}
			all.Wait()
			return n
		}
		if n := allowed(flood); n != 100 {
			t.Errorf("%d at once, want 100", n)
		}
		if l.allows(flood) || !l.allows(other) || allowed(other) != 100 {
			t.Error("the flood must be refused, and nobody else")
		}
		time.Sleep(time.Second)
		if n := allowed(flood); n != 10 { // what was refused did not count
			t.Errorf("%d after a second, want 10", n)
		}
		time.Sleep(time.Hour)
		if n := allowed(flood); n != 100 {
			t.Errorf("%d after an hour, want 100", n)
		}
		for range 2 * allowed(netip.Addr{}) {
			if !l.take(netip.Addr{}) {
				t.Fatal("an unknown address was limited")
			}
		}
	})
}

func TestLimiterForgetsAddresses(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		l := newLimiter("tests", rate{2, time.Second})
		l.max = 100
		address := func(i int) netip.Addr { return netip.AddrFrom4([4]byte{10, 0, byte(i >> 8), byte(i)}) }
		for i := range 5000 {
			if !l.take(address(i)) {
				t.Fatalf("new address %d was refused because of the others", i)
			}
			if len(l.full) > l.max {
				t.Fatalf("%d addresses in memory, want at most %d", len(l.full), l.max)
			}
		}
		time.Sleep(sweepEvery)
		if l.take(address(1)); len(l.full) != 1 {
			t.Errorf("%d addresses after a pause, want 1", len(l.full))
		}
	})
}

func TestVisitor(t *testing.T) {
	out := catchLog(t)
	for _, c := range []struct {
		what       string
		cloudflare bool
		peer       string
		sent       []string
		want       string // empty: not known, so not limited
		log        string // empty: nothing may be logged
	}{
		{"through the tunnel", true, "172.17.0.1:5000", []string{school}, school, ""},
		{"through a tunnel on this computer", true, "127.0.0.1:5000", []string{school}, school, ""},
		{"through a tunnel in a shared range", true, "100.64.3.4:5000", []string{school}, school, ""},
		{"one IPv6 network", true, "172.17.0.1:5000", []string{"2001:db8:1:2:aaaa::1"}, "2001:db8:1:2::", ""},
		{"IPv4 written as IPv6", true, "[::ffff:172.17.0.1]:5000", []string{"::ffff:" + school}, school, ""},
		{"no header", true, "172.17.0.1:5000", nil, "", "without Cf-Connecting-Ip"},
		{"a wrong header", true, "172.17.0.1:5000", []string{"x"}, "", "wrong Cf-Connecting-Ip"},
		{"two headers", true, "172.17.0.1:5000", []string{home, school}, "", "without Cf-Connecting-Ip"},
		{"forged from the internet", true, home + ":5000", []string{school}, home, "all visitors from there share one limit"},
		{"from the internet, without a header", true, home + ":5000", nil, home, "all visitors from there share one limit"},
		{"forged on the Wi-Fi, without Cloudflare", false, "192.168.1.9:5000", []string{school}, "192.168.1.9", ""},
		{"this computer", false, "127.0.0.1:5000", []string{school}, "", ""},
	} {
		r := httptest.NewRequest("GET", "/ws", nil)
		r.RemoteAddr = c.peer
		r.Header["Cf-Connecting-Ip"] = c.sent
		r.Header.Set("X-Forwarded-For", "192.0.2.1") // a visitor can write this one
		out.Reset()
		l := newLimits(defaultRates, c.cloudflare)
		got := l.visitor(r)
		l.visitor(r) // a second one at once is not logged
		if (c.want == "") == got.IsValid() || got.IsValid() && got.String() != c.want {
			t.Errorf("%s: %v, want %q", c.what, got, c.want)
		}
		line := out.String()
		if c.log == "" && line != "" || c.log != "" && (strings.Count(line, "\n") != 1 || !strings.Contains(line, c.log)) {
			t.Errorf("%s: the log has %q, want one line with %q", c.what, line, c.log)
		}
		if strings.Contains(line, home) || strings.Contains(line, school) {
			t.Errorf("%s: the log has an address: %s", c.what, line)
		}
	}
}

// behindTunnel is a server that hears the address of a visitor from Cloudflare.
func behindTunnel(t *testing.T, r rates) (srv *httptest.Server, code string) {
	t.Helper()
	accounts := login.New(login.Config{ClientID: "client", AdminEmail: "a@example.com", Site: testSite}, login.NewMemory())
	hub := game.NewHub(game.DefaultLimits, nil)
	s := &server{hub: hub, quizFile: "sample-quiz.json", quizzes: library.NewMemory(), publicURL: testSite, port: "0", login: accounts, limits: newLimits(r, true)}
	srv = httptest.NewServer(s.routes(t.TempDir()))
	t.Cleanup(srv.Close)
	quiz, err := s.sample()
	if err != nil {
		t.Fatal(err)
	}
	if code, _, err = hub.Create(t.Context(), quiz, 0); err != nil {
		t.Fatal(err)
	}
	return srv, code
}

// hello connects as a phone at an address and returns the first answer.
func hello(t *testing.T, srv *httptest.Server, from string, message map[string]string) (*websocket.Conn, map[string]any, error) {
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancel()
	c, res, err := websocket.Dial(ctx, srv.URL+"/ws", &websocket.DialOptions{HTTPHeader: http.Header{"Cf-Connecting-Ip": {from}}})
	if err != nil {
		if res != nil && res.StatusCode != http.StatusTooManyRequests {
			err = fmt.Errorf("status %d: %w", res.StatusCode, err)
		}
		return nil, nil, err
	}
	c.SetReadLimit(1 << 20)
	raw, _ := json.Marshal(message)
	if err := c.Write(ctx, websocket.MessageText, raw); err != nil {
		return nil, nil, err
	}
	_, raw, err = c.Read(ctx)
	if err != nil {
		return nil, nil, err
	}
	var answer map[string]any
	return c, answer, json.Unmarshal(raw, &answer)
}

// A full class behind one address mistypes the code, joins, and loses its Wi-Fi a few times, all
// within seconds. Nobody may be refused, with the numbers that the server really uses.
func TestAClassSharesOneAddress(t *testing.T) {
	srv, code := behindTunnel(t, defaultRates)
	const phones = 120 // the most that the server takes
	var class sync.WaitGroup
	for i := range phones {
		class.Go(func() {
			name := fmt.Sprintf("Siswa %d", i)
			for range 2 {
				c, m, err := hello(t, srv, school, map[string]string{"type": "join", "code": "000000", "name": name})
				if err != nil || m["error"] != "not_found" {
					t.Errorf("%s mistypes: %v %v", name, m, err)
					return
				}
				c.CloseNow()
			}
			seat := map[string]string{"type": "join", "code": code, "name": name}
			for range 4 {
				c, m, err := hello(t, srv, school, seat)
				if err != nil || m["type"] != "joined" {
					t.Errorf("%s: %v %v", name, m, err)
					return
				}
				seat = map[string]string{"type": "join", "code": code, "token": m["token"].(string)}
				c.CloseNow()
			}
		})
	}
	class.Wait()
}

func TestFloodOfConnections(t *testing.T) {
	out := catchLog(t)
	srv, code := behindTunnel(t, rates{connections: rate{5, 200 * time.Millisecond}, codes: rate{100, time.Second}, accounts: rate{5, time.Hour}})
	join := map[string]string{"type": "join", "code": code, "name": "Ani"}
	_, m, err := hello(t, srv, school, join)
	if err != nil {
		t.Fatal(err)
	}
	refused := 0
	for range 30 {
		if _, _, err := hello(t, srv, school, map[string]string{"type": "host", "code": code, "token": "made up"}); err != nil {
			refused++
		}
	}
	if refused == 0 {
		t.Error("the flood was not refused")
	}
	if _, m, err := hello(t, srv, home, map[string]string{"type": "join", "code": code, "name": "Budi"}); err != nil || m["type"] != "joined" {
		t.Errorf("another address: %v %v", m, err)
	}
	time.Sleep(time.Second)
	if _, m, err := hello(t, srv, school, map[string]string{"type": "join", "code": code, "token": m["token"].(string)}); err != nil || m["type"] != "joined" {
		t.Errorf("the seat after a pause: %v %v", m, err)
	}
	if lines := strings.Count(out.String(), "\n"); lines != 1 || strings.Contains(out.String(), school) {
		t.Errorf("the log has %d lines, want 1 without the address: %s", lines, out)
	}
}

// Requests that cannot become a connection must not use up the limit: any website that
// somebody at a school has open could send them.
func TestOnlyRealConnectionsCount(t *testing.T) {
	catchLog(t)
	srv, code := behindTunnel(t, rates{connections: rate{2, time.Hour}, codes: rate{5, time.Hour}})
	upgrade := map[string]string{
		"Connection": "Upgrade", "Upgrade": "websocket", "Sec-WebSocket-Version": "13", "Sec-WebSocket-Key": "AAAAAAAAAAAAAAAAAAAAAA==",
	}
	ask := func(origin string, headers map[string]string) *http.Response {
		t.Helper()
		req, _ := http.NewRequest("GET", srv.URL+"/ws", nil)
		req.Header.Set("Cf-Connecting-Ip", school)
		req.Header.Set("Origin", origin)
		for name, value := range headers {
			req.Header.Set(name, value)
		}
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { res.Body.Close() })
		return res
	}
	for range 5 {
		for _, c := range []struct {
			what, origin string
			headers      map[string]string
			want         int
		}{
			{"no WebSocket", testSite, nil, http.StatusUpgradeRequired},
			{"another website", "https://evil.example", upgrade, http.StatusForbidden},
			{"a page without an address", "null", upgrade, http.StatusForbidden},
		} {
			if got := ask(c.origin, c.headers).StatusCode; got != c.want {
				t.Errorf("%s: %d, want %d", c.what, got, c.want)
			}
		}
	}
	for _, name := range []string{"Ani", "Budi"} {
		if _, m, err := hello(t, srv, school, map[string]string{"type": "join", "code": code, "name": name}); err != nil || m["type"] != "joined" {
			t.Errorf("%s: %v %v", name, m, err)
		}
	}
	res := ask(testSite, upgrade) // the third real one
	body, _ := io.ReadAll(res.Body)
	if res.StatusCode != http.StatusTooManyRequests || strings.TrimSpace(string(body)) != `{"error":"failed"}` || res.Header.Get("Upgrade") != "" || res.Header.Get("Sec-WebSocket-Accept") != "" {
		t.Errorf("above the limit: %d %v %q", res.StatusCode, res.Header, body)
	}
}

// Codes that arrive together must not all pass before the first wrong one counts.
func TestCodesAtTheSameMoment(t *testing.T) {
	catchLog(t)
	l := newLimits(rates{codes: rate{10, time.Hour}}, true)
	from := netip.MustParseAddr(school)
	together := func(answer error) map[error]int {
		got := map[error]int{}
		var mu sync.Mutex
		var all sync.WaitGroup
		for range 40 {
			all.Go(func() {
				err := l.tryCode(from, func() error { time.Sleep(time.Millisecond); return answer })
				mu.Lock()
				defer mu.Unlock()
				got[err]++
			})
		}
		all.Wait()
		return got
	}
	for range 9 {
		l.codes.take(from)
	}
	if got := together(nil); got[nil] != 40 {
		t.Errorf("right codes with one wrong code left: %v, want all 40 to join", got)
	}
	if got := together(game.ErrNotFound); got[game.ErrNotFound] != 1 || got[errTooManyCodes] != 39 {
		t.Errorf("wrong codes with one left: %v, want 1 answer", got)
	}
}

func TestSearchingForCodes(t *testing.T) {
	catchLog(t)
	srv, code := behindTunnel(t, rates{connections: rate{1000, time.Second}, codes: rate{3, time.Hour}, accounts: rate{5, time.Hour}})
	want := func(from, part string, message map[string]string) map[string]any {
		t.Helper()
		_, m, err := hello(t, srv, from, message)
		if err != nil || m["error"] != part && m["type"] != part {
			t.Errorf("%v: %v %v, want %s", message, m, err, part)
		}
		return m
	}
	ani := want(school, "joined", map[string]string{"type": "join", "code": code, "name": "Ani"})
	for range 3 {
		want(school, "not_found", map[string]string{"type": "join", "code": "000000", "name": "X"})
	}
	// Also a right code is refused now, or the search would simply go on.
	want(school, "too_many_codes", map[string]string{"type": "join", "code": "000000", "name": "X"})
	want(school, "too_many_codes", map[string]string{"type": "join", "code": code, "name": "X"})
	want(school, "joined", map[string]string{"type": "join", "code": code, "token": ani["token"].(string)})
	want(home, "joined", map[string]string{"type": "join", "code": code, "name": "Budi"})
}

func TestFloodOfLogins(t *testing.T) {
	out := catchLog(t)
	srv, _ := behindTunnel(t, rates{accounts: rate{4, time.Hour}})
	ask := func(from, method, path, session string) int {
		t.Helper()
		req, _ := http.NewRequest(method, srv.URL+path, strings.NewReader("{}"))
		req.Header.Set("Cf-Connecting-Ip", from)
		req.Header.Set("Origin", testSite)
		if session != "" {
			req.AddCookie(&http.Cookie{Name: "__Host-kuis_session", Value: session})
		}
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		res.Body.Close()
		if res.Header.Get("Access-Control-Allow-Origin") != testSite {
			t.Errorf("%s %s: the page cannot read the answer", method, path)
		}
		return res.StatusCode
	}
	for i, c := range []struct {
		from, method, path, session string
		want                        int
	}{
		{school, "POST", "/api/login/start", "", 200},
		{school, "POST", "/api/login", "", 400},
		{school, "GET", "/api/me", "made up", 200},
		{school, "GET", "/api/quizzes", "made up", 401},
		{school, "POST", "/api/login/start", "", 429},
		{school, "POST", "/api/login", "", 429},
		{school, "GET", "/api/me", "made up", 429},
		{school, "GET", "/api/quizzes", "made up", 429},
		{school, "GET", "/api/me", "", 200}, // the page itself still opens
		{school, "POST", "/api/logout", "made up", 200},
		{home, "POST", "/api/login/start", "", 200},
	} {
		if got := ask(c.from, c.method, c.path, c.session); got != c.want {
			t.Errorf("%d: %s %s: %d, want %d", i, c.method, c.path, got, c.want)
		}
	}
	if lines := strings.Count(out.String(), "\n"); lines != 1 {
		t.Errorf("the log has %d lines, want 1: %s", lines, out)
	}
}

// fromSchool adds what Cloudflare adds.
type fromSchool struct{ next http.RoundTripper }

func (f fromSchool) RoundTrip(r *http.Request) (*http.Response, error) {
	r = r.Clone(r.Context())
	r.Header.Set("Cf-Connecting-Ip", school)
	return f.next.RoundTrip(r)
}

// A teacher who is logged in keeps working while somebody on the same Wi-Fi sends made-up sessions.
func TestRealSessionsAreNeverRefused(t *testing.T) {
	catchLog(t)
	google := newFakeGoogle(t)
	l := login.New(login.Config{
		ClientID: "client", AdminEmail: "admin@example.com", Site: testSite,
		Keys: &oidc.StaticKeySet{PublicKeys: []crypto.PublicKey{google.key.Public()}},
	}, login.NewMemory())
	s := &server{hub: game.NewHub(game.DefaultLimits, nil), quizFile: "sample-quiz.json", quizzes: library.NewMemory(), publicURL: testSite, port: "0", login: l, limits: newLimits(rates{accounts: rate{2, time.Hour}}, true)}
	srv := httptest.NewTLSServer(s.routes(t.TempDir()))
	t.Cleanup(srv.Close)
	b := newTeacher(t, srv)
	b.c.Transport = fromSchool{b.c.Transport}
	b.logIn(google, "admin@example.com") // starting and finishing uses everything
	b.want("POST", "/api/login/start", 429, "failed")
	for range 5 {
		b.want("GET", "/api/quizzes", 200, "")
		b.want("GET", "/api/me", 200, "admin")
	}
}

func TestLogStaysShort(t *testing.T) {
	out := catchLog(t)
	synctest.Test(t, func(t *testing.T) {
		var q quietLog
		for range 1000 {
			q.printf("login: %s", strings.Repeat("x", 16<<10))
		}
		time.Sleep(logEvery)
		q.printf("again")
	})
	if lines := strings.Split(strings.TrimSpace(out.String()), "\n"); len(lines) != 2 || len(lines[0]) > 400 || !strings.Contains(lines[1], "again (and 999 more") {
		t.Errorf("%d lines: %.500s", len(lines), out)
	}
}

// A browser that is refused, and then begins a message that it never ends, must not stay connected.
func TestRefusedConnectionsEnd(t *testing.T) {
	t.Parallel() // it waits for closeTimeout
	s := &server{hub: game.NewHub(game.DefaultLimits, nil), port: "0"}
	srv := httptest.NewServer(s.routes(t.TempDir()))
	defer srv.Close()
	conn, err := net.Dial("tcp", srv.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	// Browsers mask what they send. This mask is zero, so the text stays readable.
	join := `{"type":"join","code":"000000","name":"Ani"}`
	message := append([]byte{0x81, 0x80 | byte(len(join)), 0, 0, 0, 0}, join...)
	unfinished := []byte{0x81, 0x80 | 100, 0, 0, 0, 0}
	fmt.Fprint(conn, "GET /ws HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n"+
		"Sec-WebSocket-Version: 13\r\nSec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==\r\n\r\n")
	_, _ = conn.Write(append(message, unfinished...))
	_ = conn.SetReadDeadline(time.Now().Add(closeTimeout + 5*time.Second))
	got, err := io.ReadAll(conn)
	if !strings.Contains(string(got), string(game.ErrNotFound)) {
		t.Errorf("not refused: %q", got)
	}
	if errors.Is(err, os.ErrDeadlineExceeded) {
		t.Error("still connected")
	}
}
