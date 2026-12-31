package game

import (
	"context"
	crand "crypto/rand"
	"crypto/subtle"
	"fmt"
	"maps"
	"math/big"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode"
)

// Limits protect the server. They are server configuration, not host settings.
type Limits struct {
	MaxPlayers     int           // across all games
	SeatHold       time.Duration // how long a disconnected player keeps a seat
	HostHold       time.Duration // how long a game waits for its teacher
	KeepFinished   time.Duration
	ResumeWithin   time.Duration // how old a game may be to continue after a restart
	ReconnectGrace time.Duration
	MaxNameLength  int
	MaxIDLength    int // of an ID number
}

var DefaultLimits = Limits{
	MaxPlayers: 120, SeatHold: 5 * time.Minute, HostHold: 30 * time.Minute,
	KeepFinished: 30 * time.Minute, ResumeWithin: 6 * time.Hour, ReconnectGrace: 8 * time.Second, MaxNameLength: 20, MaxIDLength: 40,
}

// Message is anything a browser sends.
type Message struct {
	Type  string `json:"type"`
	Code  string `json:"code"`
	Token string `json:"token"`
	Name  string `json:"name"`
	// StudentID is nil when the phone does not know yet that the quiz asks for it, and empty when the player left it empty.
	StudentID *string `json:"student_id"`
	PhaseID   int     `json:"phase_id"`
	Option    int     `json:"option"`
	Level     *int    `json:"level"`
	Locked    bool    `json:"locked"`
	PlayerID  string  `json:"player_id"`
}

// Error is sent to the browser as a code; the UI owns the wording.
type Error string

func (e Error) Error() string { return string(e) }

const (
	ErrNotFound    Error = "not_found"
	ErrExpired     Error = "session_expired"
	ErrNotYours    Error = "not_yours" // for the teacher's page: another account opened this game
	ErrLocked      Error = "locked"
	ErrLate        Error = "late_blocked"
	ErrFinished    Error = "finished"
	ErrServerFull  Error = "server_full"
	ErrGameFull    Error = "game_full"
	ErrNameInvalid Error = "name_invalid"
	ErrNameTaken   Error = "name_taken"
	// These come in an AskID.
	ErrIDNeeded  Error = "student_id_needed" // it was not sent
	ErrIDMissing Error = "student_id_missing"
	ErrIDTooLong Error = "student_id_too_long"
)

// AskID refuses a player who can join once their ID number is right, and tells the phone how to ask for it.
// It never repeats what was typed.
type AskID struct {
	Type     string `json:"type"` // "error", like every refusal
	Code     Error  `json:"error"`
	Required bool   `json:"required"`
	Label    string `json:"label"`
	Hint     string `json:"hint"`
	Max      int    `json:"max"` // characters
}

func (a *AskID) Error() string { return string(a.Code) }

// Hub holds all running games. One mutex is enough for 120 players.
type Hub struct {
	mu      sync.Mutex
	games   map[string]*Game
	opening map[string]bool // codes of games that are being recorded
	limits  Limits
	rec     Recorder
	now     func() time.Time
	images  string // see ShowImages
}

// NewHub starts without games. A nil recorder keeps them in memory only.
func NewHub(l Limits, rec Recorder) *Hub {
	return &Hub{games: map[string]*Game{}, opening: map[string]bool{}, limits: l, rec: rec, now: time.Now}
}

// ShowImages gives the address of all images, which goes in front of the key of each. Without it, games show none.
// Call it before Restore.
func (h *Hub) ShowImages(base string) { h.images = base }

// Session ties one connection to a game; player is nil for the teacher.
type Session struct {
	g      *Game
	player *player
	conn   Conn
}

// Create opens a game for a host, or 0 when login is off. It is recorded first, without holding up running games.
func (h *Hub) Create(ctx context.Context, q Quiz, host int64) (code, token string, err error) {
	if code, err = h.reserveCode(); err != nil {
		return "", "", err
	}
	defer h.releaseCode(code)
	token = crand.Text()
	g, err := newGame(q, host, code, token, h.now())
	if err != nil {
		return "", "", err
	}
	g.images = h.images
	if h.rec != nil {
		if g.id, err = h.rec.CreateGame(ctx, g.record(q)); err != nil {
			return "", "", err
		}
		h.keepRecording(g)
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	h.games[code] = g
	return code, token, nil
}

func (h *Hub) keepRecording(g *Game) {
	g.rec = h.rec
	g.onSaved = func(p *player, a *answer) { h.saved(g, p, a) }
}

func (h *Hub) reserveCode() (string, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for {
		n, err := crand.Int(crand.Reader, big.NewInt(900000))
		if err != nil {
			return "", err
		}
		code := fmt.Sprint(n.Int64() + 100000)
		if h.games[code] == nil && !h.opening[code] {
			h.opening[code] = true
			return code, nil
		}
	}
}

func (h *Hub) releaseCode(code string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	delete(h.opening, code)
}

// saved tells the phone that its answer is stored.
func (h *Hub) saved(g *Game, p *player, a *answer) {
	h.mu.Lock()
	defer h.mu.Unlock()
	a.saved = true
	if p.conn != nil && slices.Contains(g.players, p) {
		p.conn.Send(g.playerState(p, h.now()))
	}
}

// hosted finds a game for whoever holds its host token and is logged in as the account that opened it. The
// token alone is not enough: the browser of a shared laptop still has it when the next teacher logs in.
func (h *Hub) hosted(code, token string, host int64) (*Game, error) {
	g := h.games[code]
	if g == nil || subtle.ConstantTimeCompare(g.hostTokenHash, hash(token)) != 1 {
		return nil, ErrExpired
	}
	if g.owner != host {
		return g, ErrNotYours
	}
	return g, nil
}

// Running tells whether a game can still go on, and if so, whether it is another account's. A wrong token gets the
// same answer as a game that does not exist.
func (h *Hub) Running(code, token string, host int64) (running, others bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	g, err := h.hosted(code, token, host)
	if g == nil || g.phase == finished {
		return false, false
	}
	return err == nil, err != nil
}

// Host attaches the laptop of the teacher who opened the game, replacing an older window. host is the account, or 0
// when login is off.
func (h *Hub) Host(m Message, host int64, c Conn) (*Session, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	g, err := h.hosted(m.Code, m.Token, host)
	if err != nil {
		return nil, err
	}
	if g.host != nil {
		g.host.Close("replaced")
	}
	g.host = c
	g.claim = max(h.now().UnixMilli(), g.claim+1) // the time, so it also rises after a restart
	c.Send(g.hostState(h.now()))
	return &Session{g: g, conn: c}, nil
}

// Join adds a player, or restores one when the token is known.
func (h *Hub) Join(m Message, c Conn) (*Session, error) {
	h.mu.Lock()
	defer h.mu.Unlock()
	now := h.now()
	g := h.games[m.Code]
	if g == nil {
		if m.Token != "" {
			return nil, ErrExpired
		}
		return nil, ErrNotFound
	}
	var p *player
	token := m.Token
	if token != "" {
		known := hash(token)
		for _, q := range g.players {
			if subtle.ConstantTimeCompare(q.tokenHash, known) == 1 {
				p = q
			}
		}
		if p == nil {
			return nil, ErrExpired
		}
		if g.phase != finished && !h.holdsSeat(p, now) && h.seats(now) >= h.limits.MaxPlayers {
			return nil, ErrServerFull
		}
		if p.conn != nil {
			p.conn.Close("replaced")
		}
	} else {
		name, err := h.admit(g, m.Name, now)
		if err != nil {
			return nil, err
		}
		studentID, err := h.studentID(g, m.StudentID)
		if err != nil {
			return nil, err
		}
		token = crand.Text()
		p = &player{id: crand.Text()[:10], tokenHash: hash(token), name: name, orders: map[*item][]int{}}
		g.players = append(g.players, p)
		if g.rec != nil {
			g.rec.AddPlayer(g.id, PlayerRecord{ID: p.id, TokenHash: p.tokenHash, Name: p.name, StudentID: studentID})
		}
	}
	p.conn, p.missing = c, false
	c.Send(map[string]string{"type": "joined", "code": g.code, "token": token})
	c.Send(g.playerState(p, now))
	g.sendHost(now)
	return &Session{g: g, player: p, conn: c}, nil
}

// studentID checks the ID number of a new player, and returns "" when the quiz does not ask for one. It only goes to the
// recorder: the game does not keep it, so no screen can show it. Two players may have the same one, because a refusal
// would tell who is in the class, and let anyone keep a classmate out.
func (h *Hub) studentID(g *Game, sent *string) (string, error) {
	if g.rules.StudentID == "off" {
		return "", nil
	}
	ask := &AskID{
		Type: "error", Required: g.rules.StudentID == "required",
		Label: g.rules.StudentIDLabel, Hint: g.rules.StudentIDHint, Max: h.limits.MaxIDLength,
	}
	if sent == nil {
		ask.Code = ErrIDNeeded
		return "", ask
	}
	id := visible(*sent)
	switch {
	case id == "" && ask.Required:
		ask.Code = ErrIDMissing
		return "", ask
	case len([]rune(id)) > ask.Max:
		ask.Code = ErrIDTooLong
		return "", ask
	}
	return id, nil
}

// visible removes what cannot be seen, and spaces that do not matter.
func visible(text string) string {
	return strings.Join(strings.Fields(strings.Map(func(r rune) rune {
		if unicode.IsPrint(r) || unicode.IsSpace(r) {
			return r
		}
		return -1
	}, text)), " ")
}

func (h *Hub) admit(g *Game, name string, now time.Time) (string, error) {
	name = visible(name)
	switch {
	case g.phase == finished:
		return "", ErrFinished
	case g.locked:
		return "", ErrLocked
	case g.phase != lobby && g.rules.JoinLate == "blocked":
		return "", ErrLate
	case name == "" || len([]rune(name)) > h.limits.MaxNameLength:
		return "", ErrNameInvalid
	case g.rules.JoinMaxPlayers != nil && len(g.players) >= *g.rules.JoinMaxPlayers:
		return "", ErrGameFull
	case h.seats(now) >= h.limits.MaxPlayers:
		return "", ErrServerFull
	}
	for _, p := range g.players {
		if strings.EqualFold(p.name, name) {
			return "", ErrNameTaken
		}
	}
	return name, nil
}

func (h *Hub) holdsSeat(p *player, now time.Time) bool {
	return p.conn != nil || now.Sub(p.lastSeen) < h.limits.SeatHold
}

func (h *Hub) seats(now time.Time) int {
	n := 0
	for _, g := range h.games {
		if g.phase == finished {
			continue
		}
		for _, p := range g.players {
			if h.holdsSeat(p, now) {
				n++
			}
		}
	}
	return n
}

// Handle runs one message from an attached browser.
func (h *Hub) Handle(s *Session, m Message) {
	h.mu.Lock()
	defer h.mu.Unlock()
	now := h.now()
	if s.player == nil {
		if s.g.host == s.conn && s.g.phase == lobby && m.Type == "end" {
			h.cancel(s.g, now)
			return
		}
		if s.g.host == s.conn && s.g.command(m, now) {
			s.g.recordProgress()
			s.g.broadcast(now)
		}
		return
	}
	if m.Type != "answer" || s.player.conn != s.conn {
		return
	}
	if s.g.answer(s.player, m, now) {
		s.g.sendHost(now)
	}
	// Always answer, so a rejected click falls back to the server's state.
	s.conn.Send(s.g.playerState(s.player, now))
}

// cancel closes a waiting room. Nothing was played, so nobody gets a final screen.
func (h *Hub) cancel(g *Game, now time.Time) {
	g.finish(now)
	g.recordProgress()
	for _, p := range g.players {
		if p.conn != nil {
			p.conn.Close("cancelled")
		}
	}
	g.host.Close("cancelled")
	delete(h.games, g.code)
}

// Leave is called when a connection is gone.
func (h *Hub) Leave(s *Session) {
	h.mu.Lock()
	defer h.mu.Unlock()
	now := h.now()
	if s.player == nil {
		if s.g.host == s.conn {
			s.g.host, s.g.hostLastSeen = nil, now
		}
		return
	}
	if s.player.conn == s.conn {
		s.player.conn, s.player.lastSeen = nil, now
		s.g.sendHost(now)
	}
}

// Tick advances every game. Call it a few times per second.
func (h *Hub) Tick() {
	h.mu.Lock()
	defer h.mu.Unlock()
	now := h.now()
	for code, g := range h.games {
		if g.tick(now, h.limits) {
			g.recordProgress()
			g.broadcast(now)
		}
		if g.phase == finished && now.Sub(g.finishedAt) >= h.limits.KeepFinished {
			for _, p := range g.players {
				if p.conn != nil {
					p.conn.Close("ended")
				}
			}
			if g.host != nil {
				g.host.Close("ended")
			}
			delete(h.games, code)
		}
	}
}

// Beat resends the clock, so browsers can correct drift and notice dead links.
// Laptops also get the address for players, unless it is empty (unknown).
func (h *Hub) Beat(joinURL string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	now := h.now()
	for _, g := range h.games {
		beat := map[string]any{"type": "beat", "phase_id": g.phaseID, "remaining_ms": g.remaining(now)}
		for _, p := range g.players {
			if p.conn != nil {
				p.conn.Send(beat)
			}
		}
		if g.host != nil {
			beat := maps.Clone(beat) // the phones' copy is already on its way
			if joinURL != "" {
				beat["join_url"] = joinURL
			}
			g.host.Send(beat)
		}
	}
}

func (g *Game) sendHost(now time.Time) {
	if g.host != nil {
		g.host.Send(g.hostState(now))
	}
}

func (g *Game) broadcast(now time.Time) {
	g.sendHost(now)
	for _, p := range g.players {
		if p.conn != nil {
			p.conn.Send(g.playerState(p, now))
		}
	}
}
