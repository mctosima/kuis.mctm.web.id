package main

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"net/url"
	"os"
	"strings"

	"kuis/internal/login"
	"kuis/internal/store"
)

const maxLoginBody = 16 << 10

// openLogin turns on Google login. Without its settings, only the computer that
// runs the server is the teacher; half of the settings is a mistake.
func openLogin(site string, db *store.Store) (*login.Login, error) {
	cfg := login.Config{ClientID: os.Getenv("GOOGLE_CLIENT_ID"), AdminEmail: strings.TrimSpace(os.Getenv("ADMIN_EMAIL")), Site: site}
	if cfg.ClientID == "" && cfg.AdminEmail == "" {
		log.Print("GOOGLE_CLIENT_ID is empty: only this computer can open the teacher page")
		return nil, nil
	}
	if cfg.ClientID == "" || cfg.AdminEmail == "" {
		return nil, errors.New("GOOGLE_CLIENT_ID and ADMIN_EMAIL are needed together")
	}
	var accounts login.Accounts = login.NewMemory()
	if db != nil {
		accounts = db
	}
	log.Printf("Google login is on; Google must know the address %s/masuk", site)
	return login.New(cfg, accounts), nil
}

// loginSite is where Google sends the browser back to. Google accepts only HTTPS,
// or localhost, so an address on the Wi-Fi cannot be used.
func loginSite(publicURL, port string) string {
	if u, err := url.Parse(publicURL); err == nil && u.Scheme == "https" && u.Host != "" {
		return "https://" + u.Host
	}
	return "http://localhost:" + port
}

// siteOrigin is the front end's origin, or empty when this server also serves it.
func (s *server) siteOrigin() string {
	if u, err := url.Parse(s.publicURL); err == nil && u.Host != "" {
		return u.Scheme + "://" + u.Host
	}
	return ""
}

// api lets the site call this server from its own address, with the session
// cookie, and refuses changes that another website asks for.
func (s *server) api(next http.Handler) http.Handler {
	site := s.siteOrigin()
	guard := http.NewCrossOriginProtection()
	if site != "" {
		if err := guard.AddTrustedOrigin(site); err != nil {
			log.Fatalf("-public-url: %v", err)
		}
	}
	guard.SetDenyHandler(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		reply(w, http.StatusForbidden, map[string]string{"error": "wrong_site"})
	}))
	guarded := guard.Handler(next)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Add("Vary", "Origin")
		if site != "" && r.Header.Get("Origin") == site {
			h.Set("Access-Control-Allow-Origin", site)
			h.Set("Access-Control-Allow-Credentials", "true")
			if r.Method == http.MethodOptions {
				h.Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE")
				h.Set("Access-Control-Allow-Headers", "Content-Type")
				h.Set("Access-Control-Max-Age", "600")
				w.WriteHeader(http.StatusNoContent)
				return
			}
		}
		ctx, cancel := context.WithTimeout(r.Context(), requestTimeout)
		defer cancel()
		guarded.ServeHTTP(w, r.WithContext(ctx))
	})
}

type hostHandler func(w http.ResponseWriter, r *http.Request, host int64)

// hostOnly lets through accounts that may host. Without login it is the computer
// that runs the server, and host is 0.
func (s *server) hostOnly(next hostHandler) http.HandlerFunc {
	if s.login == nil {
		return teacherOnly(func(w http.ResponseWriter, r *http.Request) { next(w, r, 0) })
	}
	return s.accountOnly("not_host", login.User.MayHost, func(w http.ResponseWriter, r *http.Request, u login.User) { next(w, r, u.ID) })
}

type accountHandler func(w http.ResponseWriter, r *http.Request, u login.User)

// adminOnly is for ADMIN_EMAIL. It needs login to be on.
func (s *server) adminOnly(next accountHandler) http.HandlerFunc {
	return s.accountOnly("not_admin", func(u login.User) bool { return u.Role == login.Admin }, next)
}

// anyAccount is for everyone who is logged in. Such a request can reach the database, so it counts per address like a login.
func (s *server) anyAccount(next accountHandler) http.HandlerFunc {
	return s.limitLogin(s.accountOnly("", anyone, next))
}

func anyone(login.User) bool { return true }

// gameOwner also lets through an account that lost access, because it may finish its game. What it asks for is only told to the owner.
func (s *server) gameOwner(next hostHandler) http.HandlerFunc {
	if s.login == nil {
		return s.hostOnly(next)
	}
	return s.accountOnly("", anyone, func(w http.ResponseWriter, r *http.Request, u login.User) { next(w, r, u.ID) })
}

// accountOnly lets through accounts that may do this, and tells the others why not.
func (s *server) accountOnly(refusal string, may func(login.User) bool, next accountHandler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		u, err := s.user(r)
		switch {
		case errors.Is(err, login.ErrNoSession):
			reply(w, http.StatusUnauthorized, map[string]string{"error": "login_required"})
		case errors.Is(err, errTooMany):
			tooMany(w)
		case err != nil:
			unavailable(w, "check a session", err)
		case !may(u):
			reply(w, http.StatusForbidden, map[string]string{"error": refusal})
		default:
			next(w, r, u)
		}
	}
}

func unavailable(w http.ResponseWriter, what string, err error) {
	log.Printf("%s: %v", what, err)
	reply(w, http.StatusServiceUnavailable, map[string]string{"error": "failed"})
}

// me tells the teacher page whether login is on and who is logged in.
func (s *server) me(w http.ResponseWriter, r *http.Request) {
	if s.login == nil {
		reply(w, http.StatusOK, map[string]any{"login": false})
		return
	}
	u, err := s.user(r)
	if errors.Is(err, login.ErrNoSession) {
		reply(w, http.StatusOK, map[string]any{"login": true})
		return
	}
	if errors.Is(err, errTooMany) {
		tooMany(w)
		return
	}
	if err != nil {
		unavailable(w, "check a session", err)
		return
	}
	reply(w, http.StatusOK, map[string]any{"login": true, "user": u, "may_host": u.MayHost()})
}

func (s *server) startLogin(w http.ResponseWriter, r *http.Request) {
	// Google always sends the browser back to one address. The cookie of this attempt
	// would be missing there if the page was opened at another one, such as 127.0.0.1.
	site := loginSite(s.publicURL, s.port)
	here, err := url.Parse(r.Header.Get("Origin"))
	want, _ := url.Parse(site)
	if err != nil || here.Host != "" && here.Hostname() != want.Hostname() {
		reply(w, http.StatusBadRequest, map[string]string{"error": "wrong_address", "detail": site + "/host"})
		return
	}
	reply(w, http.StatusOK, map[string]string{"url": s.login.Start(w)})
}

func (s *server) finishLogin(w http.ResponseWriter, r *http.Request) {
	var answer struct {
		IDToken string `json:"id_token"`
		State   string `json:"state"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxLoginBody)).Decode(&answer); err != nil {
		reply(w, http.StatusBadRequest, map[string]string{"error": "login_failed"})
		return
	}
	_, err := s.login.Finish(w, r, answer.IDToken, answer.State)
	switch {
	case err == nil:
		reply(w, http.StatusOK, map[string]bool{"ok": true})
		// The old session has ended. The browser gets the new cookie first, so that a window of the same teacher comes back with it.
		_ = http.NewResponseController(w).Flush()
		s.windows.cut(s.login.SessionKey(r))
	case errors.Is(err, login.ErrUnverified):
		reply(w, http.StatusForbidden, map[string]string{"error": "email_unverified"})
	case errors.Is(err, login.ErrAttempt):
		reply(w, http.StatusBadRequest, map[string]string{"error": "login_expired"})
	case errors.Is(err, login.ErrToken):
		s.limits.badLogin.printf("login: %v", err)
		reply(w, http.StatusBadRequest, map[string]string{"error": "login_failed"})
	default:
		unavailable(w, "login", err)
	}
}

func (s *server) endLogin(w http.ResponseWriter, r *http.Request) {
	if err := s.login.End(w, r); err != nil {
		unavailable(w, "log out", err)
		return
	}
	s.windows.cut(s.login.SessionKey(r))
	reply(w, http.StatusOK, map[string]bool{"ok": true})
}
