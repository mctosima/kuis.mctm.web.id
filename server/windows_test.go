package main

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"

	"kuis/internal/login"
)

// hosts lets every account host, except the ones named player…. checked runs after a session was found and before the
// server hears about it.
type hosts struct {
	*login.Memory
	checked func()
}

func (h *hosts) Session(ctx context.Context, tokenHash []byte) (login.User, error) {
	u, err := h.Memory.Session(ctx, tokenHash)
	if err == nil && !strings.HasPrefix(u.Email, "player") {
		u.Role = login.Host
	}
	if h.checked != nil {
		h.checked()
	}
	return u, err
}

type room struct{ Code, Token string }

func (b *teacher) openGame() (g room) {
	b.t.Helper()
	status, body, _ := b.do("POST", "/api/games", map[string]any{})
	if err := json.Unmarshal([]byte(body), &g); err != nil || status != 201 {
		b.t.Fatalf("open a game: %d %s", status, body)
	}
	return g
}

func (b *teacher) check(g room, want string) {
	b.t.Helper()
	if status, body, _ := b.do("POST", "/api/games/check", g); status != 200 || strings.TrimSpace(body) != want {
		b.t.Errorf("check: %d %s, want %s", status, body, want)
	}
}

// window connects as the teacher's page does, with the cookies that the browser has now.
func (b *teacher) window(g room) *websocket.Conn {
	b.t.Helper()
	ws, _, err := websocket.Dial(b.t.Context(), b.srv.URL+"/ws", &websocket.DialOptions{HTTPClient: b.c, HTTPHeader: http.Header{"Origin": {testSite}}})
	if err != nil {
		b.t.Fatal(err)
	}
	b.t.Cleanup(func() { ws.CloseNow() })
	ws.SetReadLimit(1 << 20)
	hello, _ := json.Marshal(map[string]string{"type": "host", "code": g.Code, "token": g.Token})
	if err := ws.Write(b.t.Context(), websocket.MessageText, hello); err != nil {
		b.t.Fatal(err)
	}
	return ws
}

// hears reads until a message has the text, or the connection closes with it as the reason.
func hears(t *testing.T, ws *websocket.Conn, part string) {
	t.Helper()
	ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
	defer cancel()
	for {
		_, raw, err := ws.Read(ctx)
		var closed websocket.CloseError
		if errors.As(err, &closed) && closed.Reason == part || err == nil && strings.Contains(string(raw), part) {
			return
		}
		if err != nil {
			t.Errorf("want %s, got %v", part, err)
			return
		}
	}
}

const inGame, running, others, over = `"phase":"lobby"`, `{"running":true}`, `{"other":true,"running":false}`, `{"running":false}`

// On a shared laptop, the browser still has the game of the teacher before.
func TestNextTeacherCannotContinueAGame(t *testing.T) {
	srv, google := loginServerFor(t, &hosts{Memory: login.NewMemory()})
	b := newTeacher(t, srv)
	b.logIn(google, "a@example.com")
	g := b.openGame()
	b.check(g, running)
	first := b.window(g)
	hears(t, first, inGame)

	b.want("POST", "/api/logout", 200, "ok")
	hears(t, first, "logged_out")
	b.want("POST", "/api/games/check", 401, "login_required")
	hears(t, b.window(g), "login_required")

	b.logIn(google, "b@example.com")
	b.check(g, others)
	b.check(room{g.Code, "wrong"}, over)
	hears(t, b.window(g), "not_yours")
	b.want("POST", "/api/logout", 200, "ok")
	b.logIn(google, "player@example.com")
	hears(t, b.window(g), "not_host")
	b.want("POST", "/api/logout", 200, "ok")

	b.logIn(google, "a@example.com") // nothing was lost
	b.check(g, running)
	hears(t, b.window(g), inGame)
}

func TestLogoutEndsOnlyItsOwnWindows(t *testing.T) {
	srv, google := loginServerFor(t, &hosts{Memory: login.NewMemory()})
	laptop, other := newTeacher(t, srv), newTeacher(t, srv)
	laptop.logIn(google, "a@example.com")
	other.logIn(google, "a@example.com") // the same teacher
	one, two := laptop.window(laptop.openGame()), other.window(other.openGame())
	hears(t, one, inGame)
	hears(t, two, inGame)

	laptop.want("POST", "/api/logout", 200, "ok")
	hears(t, one, "logged_out")
	if err := two.Write(t.Context(), websocket.MessageText, []byte(`{"type":"lock","locked":true}`)); err != nil {
		t.Fatal(err)
	}
	hears(t, two, `"locked":true`)

	// Somebody else logs in without logging out first: the old session ends as well.
	other.logIn(google, "b@example.com")
	hears(t, two, "logged_out")
}

func TestLogoutWhileAWindowConnects(t *testing.T) {
	accounts := &hosts{Memory: login.NewMemory()}
	srv, google := loginServerFor(t, accounts)
	b := newTeacher(t, srv)
	b.logIn(google, "a@example.com")
	g := b.openGame()
	u, _ := url.Parse(srv.URL)
	session := b.c.Jar.Cookies(u)
	accounts.checked = func() { // the session was still there, and now it ends
		accounts.checked = nil
		same := newTeacher(t, srv)
		same.c.Jar.SetCookies(u, session)
		same.want("POST", "/api/logout", 200, "ok")
	}
	hears(t, b.window(g), "logged_out")
}

// slowNetwork accepts connections that take nothing more once stuck is set, until they are closed.
type slowNetwork struct {
	net.Listener
	stuck atomic.Bool
}

type slowConn struct {
	net.Conn
	network *slowNetwork
	once    sync.Once
	closed  chan struct{}
}

func (n *slowNetwork) Accept() (net.Conn, error) {
	c, err := n.Listener.Accept()
	return &slowConn{Conn: c, network: n, closed: make(chan struct{})}, err
}

func (c *slowConn) Write(b []byte) (int, error) {
	if c.network.stuck.Load() {
		<-c.closed
	}
	return c.Conn.Write(b)
}

func (c *slowConn) Close() error {
	c.once.Do(func() { close(c.closed) })
	return c.Conn.Close()
}

// While a message to a slow window is on its way, its connection cannot be closed yet, and the window can still send.
func TestLoggedOutWindowCannotSteer(t *testing.T) {
	srv, google := loginServerFor(t, &hosts{Memory: login.NewMemory()})
	b, other := newTeacher(t, srv), newTeacher(t, srv)
	b.logIn(google, "a@example.com")
	other.logIn(google, "a@example.com") // the same teacher
	g := b.openGame()

	slow := httptest.NewUnstartedServer(srv.Config.Handler) // the same games, over another network
	network := &slowNetwork{Listener: slow.Listener}
	slow.Listener = network
	slow.StartTLS()
	t.Cleanup(slow.Close)
	window := &teacher{t, slow, &http.Client{Transport: slow.Client().Transport, Jar: b.c.Jar}}
	ws := window.window(g)
	hears(t, ws, inGame)
	send := func(message string) {
		t.Helper()
		if err := ws.Write(t.Context(), websocket.MessageText, []byte(message)); err != nil {
			t.Fatal(err)
		}
	}
	network.stuck.Store(true)
	send(`{"type":"lock","locked":true}`) // its answer gets stuck
	time.Sleep(300 * time.Millisecond)

	b.want("POST", "/api/logout", 200, "ok")
	send(`{"type":"end"}`)
	time.Sleep(300 * time.Millisecond) // for the command, if it gets through wrongly
	other.check(g, running)
}

// A session that expires must not stop a class.
func TestExpiredSessionCountsOnlyWhenConnectingAgain(t *testing.T) {
	accounts := &hosts{Memory: login.NewMemory()}
	srv, google := loginServerFor(t, accounts)
	b := newTeacher(t, srv)
	b.logIn(google, "a@example.com")
	g := b.openGame()
	ws := b.window(g)
	hears(t, ws, inGame)
	accounts.Memory = login.NewMemory() // knows no sessions
	if err := ws.Write(t.Context(), websocket.MessageText, []byte(`{"type":"lock","locked":true}`)); err != nil {
		t.Fatal(err)
	}
	hears(t, ws, `"locked":true`)
	hears(t, b.window(g), "login_required")
}

func TestClosedWindowsAreForgotten(t *testing.T) {
	var w windows
	a, b := &link{done: make(chan struct{})}, &link{done: make(chan struct{})}
	removeA, removeB := w.add("x", a), w.add("x", b)
	removeA()
	w.cut("y")
	b.Close("slow") // already closing, but it may still send
	w.cut("x")
	removeB()
	if a.reason != "" || a.loggedOut.Load() || !b.loggedOut.Load() || len(w.open) != 0 {
		t.Errorf("%q, %q, %v", a.reason, b.reason, w.open)
	}
}
