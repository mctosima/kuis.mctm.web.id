package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"sync"
	"time"

	"github.com/coder/websocket"

	"kuis/internal/game"
)

const (
	maxMessage   = 2048
	sendBuffer   = 32
	writeTimeout = 5 * time.Second
	helloTimeout = 10 * time.Second
	pingEvery    = 15 * time.Second
)

const errTooManyCodes game.Error = "too_many_codes"

// link is one browser connection. Messages queue up and a slow browser is
// dropped rather than slowing the class; it reconnects and gets a snapshot.
type link struct {
	ws     *websocket.Conn
	out    chan []byte
	once   sync.Once
	done   chan struct{}
	reason string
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
					l.ws.Close(websocket.StatusCode(4000), l.reason)
					return
				}
			}
		}
	}
}

// socket accepts connections only from its own address and from the site in
// -public-url, which has another address than the server in a release. The first
// message says who is connecting; everything after it goes to the hub.
func (s *server) socket(w http.ResponseWriter, r *http.Request) {
	from := s.limits.visitor(r)
	if !s.limits.connections.take(from) {
		tooMany(w) // the page sees a lost connection, keeps the seat, and tries again by itself
		return
	}
	var site []string
	if origin := s.siteOrigin(); origin != "" {
		site = []string{origin}
	}
	ws, err := websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: site})
	if err != nil {
		return
	}
	ws.SetReadLimit(maxMessage)
	l := &link{ws: ws, out: make(chan []byte, sendBuffer), done: make(chan struct{})}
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
		session, err = s.hub.Host(hello, l)
		// The laptop may be on another network than when the game was opened.
		if address := s.address(); err == nil && address != "" {
			l.Send(map[string]string{"type": "address", "join_url": address})
		}
	case "join":
		// Only a player without a token can search for codes. A phone with a seat always comes back.
		if hello.Token == "" && !s.limits.codes.allows(from) {
			err = errTooManyCodes
			break
		}
		if session, err = s.hub.Join(hello, l); err == game.ErrNotFound {
			s.limits.codes.take(from)
		}
	default:
		return
	}
	if err != nil {
		var code game.Error
		if errors.As(err, &code) {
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
		s.hub.Handle(session, m)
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
