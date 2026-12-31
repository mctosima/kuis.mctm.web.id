package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"sync"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"

	"kuis/internal/game"
	"kuis/internal/login"
)

const (
	maxMessage   = 2048
	sendBuffer   = 32
	writeTimeout = 5 * time.Second
	helloTimeout = 10 * time.Second
	pingEvery    = 15 * time.Second
	closeTimeout = 5 * time.Second
)

// link is one browser connection. Messages queue up and a slow browser is
// dropped rather than slowing the class; it reconnects and gets a snapshot.
type link struct {
	ws     *websocket.Conn
	conn   net.Conn // under ws
	out    chan []byte
	once   sync.Once
	done   chan struct{}
	reason string
	// The login that this window belongs to has ended. Not the same as done, because the connection may have been closed
	// for another reason before, and a message on its way to a slow browser keeps it open for some seconds.
	loggedOut atomic.Bool
}

func (l *link) Send(v any) {
	raw, err := json.Marshal(v)
	if err != nil {
		return
	}
	select {
	case l.out <- raw:
	default:
		l.Close("slow")
	}
}

func (l *link) Close(reason string) {
	l.once.Do(func() {
		l.reason = reason
		close(l.done)
	})
}

// write runs until the link closes, then flushes what is queued.
func (l *link) write() {
	send := func(raw []byte) error {
		ctx, cancel := context.WithTimeout(context.Background(), writeTimeout)
		defer cancel()
		return l.ws.Write(ctx, websocket.MessageText, raw)
	}
	ping := time.NewTicker(pingEvery)
	defer ping.Stop()
	for {
		select {
		case raw := <-l.out:
			if send(raw) != nil {
				l.ws.CloseNow()
				return
			}
		case <-ping.C:
			ctx, cancel := context.WithTimeout(context.Background(), writeTimeout)
			err := l.ws.Ping(ctx)
			cancel()
			if err != nil {
				l.ws.CloseNow()
				return
			}
		case <-l.done:
			for {
				select {
				case raw := <-l.out:
					if send(raw) != nil {
						l.ws.CloseNow()
						return
					}
				default:
					// Close waits for the browser, and without this forever for one that
					// began another message and never ends it.
					_ = l.conn.SetDeadline(time.Now().Add(closeTimeout))
					l.ws.Close(websocket.StatusCode(4000), l.reason)
					return
				}
			}
		}
	}
}

// openWriter remembers the connection that becomes a WebSocket. It asks allow only when
// websocket.Accept has checked the request and says yes to it. So what Accept refuses, such as
// another website, cannot use up the limit of an address.
type openWriter struct {
	http.ResponseWriter
	allow   func() bool
	refused bool
	conn    net.Conn
}

func (w *openWriter) WriteHeader(status int) {
	switch {
	case w.refused: // answered already
	case status == http.StatusSwitchingProtocols && !w.allow():
		w.refused = true
		for _, name := range []string{"Upgrade", "Connection", "Sec-WebSocket-Accept"} {
			w.Header().Del(name)
		}
		tooMany(w.ResponseWriter) // the page sees a lost connection, keeps the seat, and tries again by itself
	default:
		w.ResponseWriter.WriteHeader(status)
	}
}

func (w *openWriter) Write(b []byte) (int, error) {
	if w.refused {
		return len(b), nil
	}
	return w.ResponseWriter.Write(b)
}

func (w *openWriter) Hijack() (net.Conn, *bufio.ReadWriter, error) {
	if w.refused {
		return nil, nil, errors.New("too many connections")
	}
	conn, buf, err := http.NewResponseController(w.ResponseWriter).Hijack()
	w.conn = conn
	return conn, buf, err
}

// socket accepts connections only from its own address and from the site in
// -public-url, which has another address than the server in a release. The first
// message says who is connecting; everything after it goes to the hub.
func (s *server) socket(w http.ResponseWriter, r *http.Request) {
	from := s.limits.visitor(r)
	var site []string
	if origin := s.siteOrigin(); origin != "" {
		site = []string{origin}
	}
	open := &openWriter{ResponseWriter: w, allow: func() bool { return s.limits.connections.take(from) }}
	ws, err := websocket.Accept(open, r, &websocket.AcceptOptions{OriginPatterns: site})
	if err != nil {
		return
	}
	ws.SetReadLimit(maxMessage)
	l := &link{ws: ws, conn: open.conn, out: make(chan []byte, sendBuffer), done: make(chan struct{})}
	go l.write()
	defer l.Close("bye")

	ctx, cancel := context.WithTimeout(context.Background(), helloTimeout)
	hello, err := read(ctx, ws)
	cancel()
	if err != nil {
		return
	}
	var session *game.Session
	switch hello.Type {
	case "host":
		if s.login != nil {
			// Known before the check, so a logout at the same moment is seen by one of the two.
			defer s.windows.add(s.login.SessionKey(r), l)()
		}
		session, err = s.host(r, hello, l)
		// The laptop may be on another network than when the game was opened.
		if address := s.address(); err == nil && address != "" {
			l.Send(map[string]string{"type": "address", "join_url": address})
		}
	case "join":
		join := func() error { session, err = s.hub.Join(hello, l); return err }
		// Only a player without a token can search for codes. A phone with a seat always comes back.
		if hello.Token == "" {
			err = s.limits.tryCode(from, join)
		} else {
			err = join()
		}
	default:
		return
	}
	if err != nil {
		var code game.Error
		var ask *game.AskID
		if errors.As(err, &ask) {
			l.Send(ask)
			l.Close("refused")
		} else if errors.As(err, &code) {
			l.Send(map[string]string{"type": "error", "error": string(code)})
			l.Close("refused")
		}
		return
	}
	defer s.hub.Leave(session)
	for {
		m, err := read(context.Background(), ws)
		if err != nil {
			return
		}
		if l.loggedOut.Load() {
			return
		}
		s.hub.Handle(session, m)
	}
}

const (
	errLoginRequired game.Error = "login_required"
	errNotHost       game.Error = "not_host"
)

// host attaches a teacher's window. The game's token is in the browser, also after logging out, so with login on the
// window must also be logged in as the account that opened the game.
func (s *server) host(r *http.Request, hello game.Message, l *link) (*game.Session, error) {
	if s.login == nil {
		return s.hub.Host(hello, 0, l)
	}
	u, err := s.user(r)
	switch {
	case errors.Is(err, login.ErrNoSession):
		return nil, errLoginRequired
	case err != nil:
		return nil, err // not an answer for the page, so it tries again by itself
	}
	// A teacher who lost access may finish the game that is running, also after a lost connection.
	game, err := s.hub.Host(hello, u.ID, l)
	if err != nil && !u.MayHost() {
		return nil, errNotHost
	}
	return game, err
}

// windows knows the teachers' connections of each login session, so that logging out ends them at once. A session that
// expires does not: a class goes on until the window has to connect again. Its zero value is ready to use.
type windows struct {
	mu   sync.Mutex
	open map[string]map[*link]bool // by login.SessionKey
}

func (w *windows) add(session string, l *link) (remove func()) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.open == nil {
		w.open = map[string]map[*link]bool{}
	}
	if w.open[session] == nil {
		w.open[session] = map[*link]bool{}
	}
	w.open[session][l] = true
	return func() {
		w.mu.Lock()
		defer w.mu.Unlock()
		if delete(w.open[session], l); len(w.open[session]) == 0 {
			delete(w.open, session)
		}
	}
}

// cut closes the connections of a session that has ended, and nothing they send from now on counts. The pages connect
// again and are told why they may not.
func (w *windows) cut(session string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	for l := range w.open[session] {
		l.loggedOut.Store(true)
		l.Close("logged_out")
	}
}

func read(ctx context.Context, ws *websocket.Conn) (game.Message, error) {
	var m game.Message
	_, raw, err := ws.Read(ctx)
	if err != nil {
		return m, err
	}
	return m, json.Unmarshal(raw, &m)
}
