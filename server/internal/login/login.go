// Package login signs hosts in with Google and keeps their sessions.
//
// Google sends the ID token to the /masuk page of the site, in the part of the
// address after "#" that no server sees. The page hands it to this package, so
// no client secret is needed.
package login

import (
	"context"
	crand "crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"fmt"
	"maps"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/coreos/go-oidc/v3/oidc"
)

const (
	issuer   = "https://accounts.google.com"
	authPage = "https://accounts.google.com/o/oauth2/v2/auth"
	keysURL  = "https://www.googleapis.com/oauth2/v3/certs"

	sessionFor  = 14 * 24 * time.Hour
	attemptFor  = 10 * time.Minute // from the button to coming back from Google
	keysTimeout = 5 * time.Second
	maxText     = 200
)

// Role decides what an account may do.
type Role string

const (
	Player Role = "player" // logged in, but not allowed to host
	Host   Role = "host"
	Admin  Role = "admin"
)

type User struct {
	ID    int64  `json:"-"`
	Email string `json:"email"`
	Name  string `json:"name"`
	Role  Role   `json:"role"`
}

func (u User) MayHost() bool { return u.Role == Host || u.Role == Admin }

// Profile is what Google says about an account. Sub never changes; the email can.
type Profile struct {
	Sub, Email, Name string
}

// Accounts stores users and sessions. Sessions are known only by a hash.
type Accounts interface {
	// SignIn creates or updates the user and opens a session.
	SignIn(ctx context.Context, p Profile, tokenHash []byte, lasts time.Duration) (User, error)
	// Session returns ErrNoSession when it does not exist or has ended.
	Session(ctx context.Context, tokenHash []byte) (User, error)
	SignOut(ctx context.Context, tokenHash []byte) error
	Requests
}

var (
	ErrNoSession  = errors.New("no session")
	ErrAttempt    = errors.New("this login was not started in this browser, or it took too long")
	ErrUnverified = errors.New("the email address is not verified")
	ErrToken      = errors.New("the answer from Google is not valid")
)

type Config struct {
	ClientID   string
	AdminEmail string
	Site       string      // address of the front end, without a path
	Keys       oidc.KeySet // nil means the keys of Google; tests use their own
}

type Login struct {
	cfg      Config
	accounts Accounts
	verifier *oidc.IDTokenVerifier

	started time.Time // answers from before this are refused: they may have been used

	mu   sync.Mutex
	used map[string]time.Time // attempts that count no more, until their token is too old
}

func New(cfg Config, accounts Accounts) *Login {
	if cfg.Keys == nil {
		cfg.Keys = remoteKeys(keysURL)
	}
	started := time.Now().Truncate(time.Second) // as exact as the time in a token
	return &Login{started: started, cfg: cfg, accounts: accounts, verifier: oidc.NewVerifier(issuer, cfg.Keys, &oidc.Config{ClientID: cfg.ClientID}), used: map[string]time.Time{}}
}

// cookie names a cookie for this server only. Over HTTPS, the __Host- prefix keeps
// other sites under the same domain from setting it.
func (l *Login) cookie(name, value string, lasts time.Duration) *http.Cookie {
	secure := strings.HasPrefix(l.cfg.Site, "https://")
	c := &http.Cookie{
		Name: "kuis_" + name, Value: value, Path: "/", MaxAge: int(lasts.Seconds()),
		HttpOnly: true, Secure: secure, SameSite: http.SameSiteLaxMode,
	}
	if secure {
		c.Name = "__Host-" + c.Name
	}
	if value == "" {
		c.MaxAge = -1
	}
	return c
}

func (l *Login) read(r *http.Request, name string) string {
	c, err := r.Cookie(l.cookie(name, "", 0).Name)
	if err != nil {
		return ""
	}
	return c.Value
}

// derive gives values that can travel through the browser's address bar without
// revealing the secret in the cookie.
func derive(purpose, secret string) string {
	sum := sha256.Sum256([]byte(purpose + ":" + secret))
	return hex.EncodeToString(sum[:])
}

func hash(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}

// Start remembers this browser and returns the Google page to open.
func (l *Login) Start(w http.ResponseWriter) string {
	secret := crand.Text()
	http.SetCookie(w, l.cookie("login", secret, attemptFor))
	return authPage + "?" + url.Values{
		"client_id": {l.cfg.ClientID}, "redirect_uri": {l.cfg.Site + "/masuk"},
		"response_type": {"id_token"}, "scope": {"openid email profile"},
		"state": {derive("state", secret)}, "nonce": {derive("nonce", secret)},
		"prompt": {"select_account"}, // a classroom laptop may still know someone else's account
		"hl":     {"id"},             // Google's page in Indonesian, like the app
	}.Encode()
}

// Finish checks what Google sent back and opens a session. ErrToken also covers
// keys of Google that cannot be fetched. Other errors come from the accounts.
func (l *Login) Finish(w http.ResponseWriter, r *http.Request, idToken, state string) (User, error) {
	secret := l.read(r, "login")
	http.SetCookie(w, l.cookie("login", "", 0)) // each attempt counts once
	if secret == "" || !same(state, derive("state", secret)) {
		return User{}, ErrAttempt
	}
	token, err := l.verifier.Verify(r.Context(), idToken)
	if err != nil {
		return User{}, fmt.Errorf("%w: %w", ErrToken, err)
	}
	if !same(token.Nonce, derive("nonce", secret)) {
		return User{}, ErrAttempt
	}
	var claims struct {
		Email    string `json:"email"`
		Verified bool   `json:"email_verified"`
		Name     string `json:"name"`
	}
	if err := token.Claims(&claims); err != nil {
		return User{}, fmt.Errorf("%w: %w", ErrToken, err)
	}
	if !l.use(token) {
		return User{}, ErrAttempt
	}
	if claims.Email == "" || !claims.Verified {
		return User{}, ErrUnverified
	}
	if claims.Name == "" {
		claims.Name = claims.Email
	}
	old := l.read(r, "session")
	session := crand.Text()
	u, err := l.accounts.SignIn(r.Context(), Profile{Sub: token.Subject, Email: claims.Email, Name: short(claims.Name)}, hash(session), sessionFor)
	if err != nil {
		return User{}, err
	}
	if old != "" {
		_ = l.accounts.SignOut(r.Context(), hash(old)) // it would end by itself anyway
	}
	http.SetCookie(w, l.cookie("session", session, sessionFor))
	return l.withRole(u), nil
}

// use reports whether an answer from Google is recent and was not used before. The
// browser is told to forget each attempt, but a script need not listen.
func (l *Login) use(token *oidc.IDToken) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	maps.DeleteFunc(l.used, func(_ string, until time.Time) bool { return !now.Before(until) })
	until := token.IssuedAt.Add(attemptFor)
	if _, again := l.used[token.Nonce]; again || !now.Before(until) || token.IssuedAt.Before(l.started) {
		return false
	}
	l.used[token.Nonce] = until
	return true
}

// User returns who sent this request, or ErrNoSession.
func (l *Login) User(r *http.Request) (User, error) {
	token := l.read(r, "session")
	if token == "" {
		return User{}, ErrNoSession
	}
	u, err := l.accounts.Session(r.Context(), hash(token))
	return l.withRole(u), err
}

// Requests is where the requests to host are.
func (l *Login) Requests() Requests { return l.accounts }

// AdminEmail is where the admin gets mail.
func (l *Login) AdminEmail() string { return l.cfg.AdminEmail }

// HasSession reports whether the browser sent a session, real or not.
func (l *Login) HasSession(r *http.Request) bool { return l.read(r, "session") != "" }

// SessionKey names the session that the browser sent, real or not, without revealing it. Empty means none.
func (l *Login) SessionKey(r *http.Request) string {
	token := l.read(r, "session")
	if token == "" {
		return ""
	}
	return string(hash(token))
}

// End closes the session. When it cannot be removed, the browser keeps its cookie,
// so that nobody believes to be signed out while the session still works.
func (l *Login) End(w http.ResponseWriter, r *http.Request) error {
	if token := l.read(r, "session"); token != "" {
		if err := l.accounts.SignOut(r.Context(), hash(token)); err != nil {
			return err
		}
	}
	http.SetCookie(w, l.cookie("session", "", 0))
	return nil
}

func (l *Login) withRole(u User) User {
	if u.Email != "" && strings.EqualFold(u.Email, l.cfg.AdminEmail) {
		u.Role = Admin
	}
	return u
}

func same(a, b string) bool { return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1 }

func short(name string) string {
	if r := []rune(name); len(r) > maxText {
		return string(r[:maxText])
	}
	return name
}
