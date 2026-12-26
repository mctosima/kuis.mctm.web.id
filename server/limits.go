package main

import (
	"errors"
	"fmt"
	"log"
	"net/http"
	"net/netip"
	"sync"
	"time"

	"kuis/internal/game"
	"kuis/internal/login"
)

// rate allows burst requests at once, and then one more after every interval.
type rate struct {
	burst int
	every time.Duration
}

// rates protect the server from one address that floods it. They are server configuration,
// not host settings, and loose: a whole school can share one address. The arithmetic is in
// docs/06-technical.md, "Limits per address".
type rates struct {
	connections rate // WebSocket connections
	codes       rate // wrong game codes
	accounts    rate // starting and finishing a login, and sessions that do not exist
}

var defaultRates = rates{
	connections: rate{1200, time.Second / 50},
	codes:       rate{1200, time.Second / 10},
	accounts:    rate{600, time.Second / 5},
}

const (
	maxAddresses = 10_000 // that one limiter remembers
	sweepEvery   = time.Minute
	logEvery     = 10 * time.Second
	maxLogLine   = 300
)

// limiter counts per address. For each one it keeps only the time at which its whole burst is back.
type limiter struct {
	rate
	what string
	max  int

	mu    sync.Mutex
	full  map[netip.Addr]time.Time
	swept time.Time
	log   quietLog
}

func newLimiter(what string, r rate) *limiter {
	return &limiter{what: what, rate: r, max: maxAddresses, full: map[netip.Addr]time.Time{}, swept: time.Now()}
}

// allows reports whether an address has something left, without using it. An unknown
// address is never limited: everyone would share its limit.
func (l *limiter) allows(a netip.Addr) bool { return l.ask(a, false) }

// take uses one, unless nothing is left. What is refused does not count, so waiting always helps.
func (l *limiter) take(a netip.Addr) bool { return l.ask(a, true) }

func (l *limiter) ask(a netip.Addr, use bool) bool {
	if !a.IsValid() {
		return true
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	full, known := l.full[a]
	if !known || full.Before(now) {
		full = now
	}
	full = full.Add(l.every)
	if full.Sub(now) > time.Duration(l.burst)*l.every {
		l.log.printf("too many %s from one address: refused", l.what)
		return false
	}
	if use {
		if !known {
			l.makeRoom(now)
		}
		l.full[a] = full
	}
	return true
}

// makeRoom forgets addresses that have their whole burst back. When there are still too many, any
// one goes: that only gives it a new burst, so nobody is refused because of the others.
func (l *limiter) makeRoom(now time.Time) {
	crowded := len(l.full) >= l.max
	if since := now.Sub(l.swept); since >= sweepEvery || crowded && since >= time.Second {
		l.swept = now
		for a, full := range l.full {
			if !full.After(now) {
				delete(l.full, a)
			}
		}
	}
	if len(l.full) >= l.max {
		for a := range l.full {
			delete(l.full, a)
			break
		}
	}
}

// quietLog writes at most one line per logEvery, so that a flood cannot push everything else out of the log.
type quietLog struct {
	mu      sync.Mutex
	last    time.Time
	skipped int
}

func (q *quietLog) printf(format string, args ...any) {
	q.mu.Lock()
	defer q.mu.Unlock()
	now := time.Now()
	if !q.last.IsZero() && now.Sub(q.last) < logEvery {
		q.skipped++
		return
	}
	line := fmt.Sprintf(format, args...)
	if len(line) > maxLogLine { // it may quote what the browser sent
		line = line[:maxLogLine] + "…"
	}
	if q.skipped > 0 {
		line += fmt.Sprintf(" (and %d more since the last line)", q.skipped)
	}
	q.last, q.skipped = now, 0
	log.Print(line)
}

// limits is what the server refuses per address, and how it knows the address.
type limits struct {
	cloudflare                    bool // see visitor
	connections, codes, accounts  *limiter
	trying                        sync.Mutex // see tryCode
	noAddress, noTunnel, badLogin quietLog
}

func newLimits(r rates, cloudflare bool) *limits {
	return &limits{
		cloudflare:  cloudflare,
		connections: newLimiter("connections", r.connections),
		codes:       newLimiter("wrong codes", r.codes),
		accounts:    newLimiter("login requests or unknown sessions", r.accounts),
	}
}

// shared is the range for carrier-grade NAT, which private networks and VPNs also use.
var shared = netip.MustParsePrefix("100.64.0.0/10")

// visitor is the address that sent a request, or the zero Addr when it is not known; that one
// is never limited. IPv6 counts per /64, because one device can use all addresses in it.
//
// Behind the Cloudflare Tunnel every request comes from the tunnel, and Cloudflare writes the
// visitor's address in Cf-Connecting-Ip, over anything that the visitor sent. The header counts only
// with -behind-cloudflare and from a neighbor on a private network. Anyone else could have made it up, so
// then the address of the connection counts. The log says so, because everybody may be sharing that one.
func (l *limits) visitor(r *http.Request) netip.Addr {
	peer, err := netip.ParseAddrPort(r.RemoteAddr)
	if err != nil {
		return netip.Addr{}
	}
	a := peer.Addr().Unmap()
	near := a.IsLoopback() || a.IsPrivate() || a.IsLinkLocalUnicast() || shared.Contains(a)
	switch {
	case l.cloudflare && near:
		sent := r.Header.Values("Cf-Connecting-Ip")
		if len(sent) != 1 {
			l.noAddress.printf("a request without Cf-Connecting-Ip: it is not limited per address")
			return netip.Addr{}
		}
		if a, err = netip.ParseAddr(sent[0]); err != nil {
			l.noAddress.printf("a request with a wrong Cf-Connecting-Ip: it is not limited per address")
			return netip.Addr{}
		}
		a = a.Unmap()
	case l.cloudflare:
		l.noTunnel.printf("a request from outside the private network: Cf-Connecting-Ip is ignored, and all visitors from there share one limit")
	case a.IsLoopback():
		return netip.Addr{} // this computer, or a proxy on it that nobody told us about
	}
	if a.Is6() {
		group, _ := a.Prefix(64)
		return group.Addr()
	}
	return a
}

const errTooManyCodes game.Error = "too_many_codes"

// tryCode lets a new player join, unless the address has no wrong codes left. New players take turns, so that
// codes sent at the same moment cannot all pass before the first wrong one counts. Joining is
// short and one at a time anyway, and a right code uses nothing.
func (l *limits) tryCode(from netip.Addr, join func() error) error {
	l.trying.Lock()
	defer l.trying.Unlock()
	if !l.codes.allows(from) {
		return errTooManyCodes
	}
	err := join()
	if err == game.ErrNotFound {
		l.codes.take(from)
	}
	return err
}

func tooMany(w http.ResponseWriter) {
	// The pages already know "failed": try again in a moment, and nothing is lost.
	reply(w, http.StatusTooManyRequests, map[string]string{"error": "failed"})
}

// limitLogin is for starting and finishing a login. Logging out is never refused.
func (s *server) limitLogin(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !s.limits.accounts.take(s.limits.visitor(r)) {
			tooMany(w)
			return
		}
		next(w, r)
	}
}

var errTooMany = errors.New("too many unknown sessions")

// user is login.User, but counts sessions that do not exist. A real session always
// works, so somebody else on the same Wi-Fi cannot lock a teacher out.
func (s *server) user(r *http.Request) (login.User, error) {
	u, err := s.login.User(r)
	if errors.Is(err, login.ErrNoSession) && s.login.HasSession(r) && !s.limits.accounts.take(s.limits.visitor(r)) {
		return u, errTooMany
	}
	return u, err
}
