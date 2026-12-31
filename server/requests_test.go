package main

import (
	"context"
	"encoding/json"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"

	"kuis/internal/login"
)

type message struct{ to, subject, text string }

type fakeMail struct {
	mu   sync.Mutex
	sent []message
}

func (f *fakeMail) Send(to, subject, text string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.sent = append(f.sent, message{to, subject, text})
}

func (f *fakeMail) Notice(to, subject, text string) { f.Send(to, "notice: "+subject, text) }

// take returns what was sent since the last time.
func (f *fakeMail) take() []message {
	f.mu.Lock()
	defer f.mu.Unlock()
	sent := f.sent
	f.sent = nil
	return sent
}

func (b *teacher) wantBody(method, path string, body any, status int, part string) string {
	b.t.Helper()
	got, answer, _ := b.do(method, path, body)
	if got != status || !strings.Contains(answer, part) {
		b.t.Errorf("%s %s %v: %d %s, want %d with %s", method, path, body, got, answer, status, part)
	}
	return answer
}

type applicants struct {
	Open     bool
	Mail     bool
	Accounts []login.Applicant
}

func (b *teacher) applicants() (a applicants) {
	b.t.Helper()
	if err := json.Unmarshal([]byte(b.wantBody("GET", "/api/admin/hosts", nil, 200, "accounts")), &a); err != nil {
		b.t.Fatal(err)
	}
	return a
}

func TestAskingToHost(t *testing.T) {
	mails := &fakeMail{}
	srv, google := mailServer(t, login.NewMemory(), mails)
	admin, ani := newTeacher(t, srv), newTeacher(t, srv)
	admin.logIn(google, "admin@example.com")
	ani.logIn(google, "ani@example.com")
	const mine, all = "/api/host-request", "/api/admin/hosts"
	form := map[string]string{"name": "  Ani\n Lestari ", "institution": "SMA 1\u202e Uji"}

	ani.wantBody("GET", mine, nil, 200, `"open":false`)
	ani.wantBody("POST", mine, form, 403, "requests_closed")
	admin.wantBody("PATCH", all, map[string]any{}, 400, "bad_request")
	admin.wantBody("PATCH", all, map[string]bool{"open": true}, 200, `"open":true`)

	ani.wantBody("GET", mine, nil, 200, `"open":true`)
	ani.wantBody("POST", mine, map[string]string{"institution": "SMA 1"}, 400, "name_invalid")
	ani.wantBody("POST", mine, map[string]string{"name": "Ani", "institution": strings.Repeat("a", login.MaxAnswer+1)}, 400, "institution_invalid")
	admin.wantBody("POST", mine, form, 409, "already_host")
	if sent := mails.take(); len(sent) != 0 {
		t.Errorf("mail without a request: %v", sent)
	}

	ani.wantBody("POST", mine, form, 201, `"status":"waiting"`)
	ani.wantBody("POST", mine, form, 409, "request_waiting")
	if sent := mails.take(); len(sent) != 1 || sent[0].to != "Admin@example.com" || !strings.HasPrefix(sent[0].subject, "notice: ") ||
		!strings.Contains(sent[0].text, "Nama: Ani Lestari\nInstitusi: SMA 1 Uji\nAkun Google: ani@example.com\n") || !strings.Contains(sent[0].text, testSite+"/admin") {
		t.Errorf("mail to the admin: %+v", sent)
	}

	list := admin.applicants()
	if len(list.Accounts) != 1 || !list.Open || !list.Mail || list.Accounts[0].Status != login.Waiting || list.Accounts[0].Name != "Ani Lestari" {
		t.Fatalf("the admin sees %+v", list)
	}
	one := all + "/" + jsonOf(list.Accounts[0].User)
	decide := func(d string, status int, part string) {
		t.Helper()
		seen := admin.applicants().Accounts[0].Version
		admin.wantBody("POST", one, map[string]any{"decision": d, "version": seen}, status, part)
	}
	admin.wantBody("POST", one, map[string]string{"decision": "approve"}, 400, "bad_request") // which request?
	decide("make admin", 400, "bad_request")
	decide("revoke", 409, "request_changed")
	ani.want("GET", "/api/quizzes", 403, "not_host")

	decide("refuse", 200, `"status":"refused"`)
	ani.wantBody("GET", mine, nil, 200, `"again_at":"`)
	ani.wantBody("POST", mine, form, 409, `"again_at":"`)
	if sent := mails.take(); len(sent) != 0 {
		t.Errorf("mail about a refusal: %v", sent)
	}

	// The admin changes their mind. The account can host at once, in the window that is already open.
	decide("approve", 200, `"status":"approved"`)
	decide("approve", 200, `"status":"approved"`)
	decide("refuse", 409, "request_changed")
	if sent := mails.take(); len(sent) != 1 || sent[0].to != "ani@example.com" || strings.HasPrefix(sent[0].subject, "notice: ") || !strings.Contains(sent[0].text, testSite+"/host") {
		t.Errorf("mail about the approval: %+v", sent)
	}
	ani.want("GET", "/api/me", 200, `"may_host":true`)
	ani.want("GET", "/api/quizzes", 200, "quizzes")
	ani.wantBody("POST", mine, form, 409, "already_host")

	g := ani.openGame()
	window := ani.window(g)
	hears(t, window, inGame)
	old := admin.applicants().Accounts[0].Version
	decide("revoke", 200, `"status":"revoked"`)
	// A page of the admin that still shows a host cannot give the access back.
	admin.wantBody("POST", one, map[string]any{"decision": "approve", "version": old}, 409, "request_changed")
	admin.wantBody("POST", one, map[string]any{"decision": "revoke", "version": old}, 200, "revoked") // the same again is no mistake
	ani.want("GET", "/api/quizzes", 403, "not_host")
	ani.want("POST", "/api/games", 403, "not_host")
	// The class goes on, also when the connection drops.
	if err := window.Write(t.Context(), websocket.MessageText, []byte(`{"type":"lock","locked":true}`)); err != nil {
		t.Fatal(err)
	}
	hears(t, window, `"locked":true`)
	ani.check(g, running)
	ani.check(room{g.Code, "wrong"}, over)
	hears(t, ani.window(g), inGame)
	hears(t, ani.window(room{g.Code, "wrong"}), "not_host")
}

func jsonOf(v any) string {
	raw, _ := json.Marshal(v)
	return string(raw)
}

func TestOnlyTheAdminDecides(t *testing.T) {
	accounts := login.NewMemory()
	srv, google := mailServer(t, accounts, nil) // without mail everything else works
	admin, ani, stranger := newTeacher(t, srv), newTeacher(t, srv), newTeacher(t, srv)
	admin.logIn(google, "admin@example.com")
	ani.logIn(google, "ani@example.com")
	admin.wantBody("PATCH", "/api/admin/hosts", map[string]bool{"open": true}, 200, "true")
	ani.wantBody("POST", "/api/host-request", map[string]string{"name": "Ani", "institution": "SMA 1"}, 201, "waiting")
	list := admin.applicants()
	if len(list.Accounts) != 1 || list.Mail {
		t.Fatalf("the admin sees %+v", list)
	}
	one := "/api/admin/hosts/" + jsonOf(list.Accounts[0].User)

	try := func(who *teacher, status int, part string) {
		t.Helper()
		who.wantBody("GET", "/api/admin/hosts", nil, status, part)
		who.wantBody("PATCH", "/api/admin/hosts", map[string]bool{"open": false}, status, part)
		who.wantBody("POST", one, map[string]any{"decision": "approve", "version": 1}, status, part)
	}
	try(ani, 403, "not_admin")
	try(stranger, 401, "login_required")
	stranger.want("GET", "/api/host-request", 401, "login_required")
	admin.wantBody("POST", one, map[string]any{"decision": "approve", "version": 1}, 200, "approved")
	try(ani, 403, "not_admin") // a host is no admin

	for _, id := range []string{"999", "x"} {
		admin.wantBody("POST", "/api/admin/hosts/"+id, map[string]any{"decision": "approve", "version": 1}, 404, "account_not_found")
	}
}

// These requests can reach the database, and everyone with a Google account can send them.
func TestRequestsCountPerAddress(t *testing.T) {
	catchLog(t)
	srv, _ := behindTunnel(t, rates{accounts: rate{2, time.Hour}})
	b := newTeacher(t, srv)
	b.c.Transport = fromSchool{srv.Client().Transport}
	b.want("GET", "/api/host-request", 401, "login_required")
	b.want("POST", "/api/host-request", 401, "login_required")
	b.want("GET", "/api/host-request", 429, "failed")
	b.want("POST", "/api/host-request", 429, "failed")
}

// refusedBefore answers as if a request was refused that long ago.
type refusedBefore struct {
	*login.Memory
	ago time.Duration
}

func (r *refusedBefore) HostRequest(context.Context, int64) (login.Request, error) {
	at := time.Now().Add(-r.ago)
	return login.Request{Status: login.Refused, AskedAt: &at, DecidedAt: &at}, nil
}

// The page shows the form as soon as again_at is null, and does not look at the clock of the device.
func TestWaitingEnds(t *testing.T) {
	last := &refusedBefore{login.NewMemory(), login.AskAgainAfter - time.Minute}
	srv, google := mailServer(t, last, &fakeMail{})
	ani := newTeacher(t, srv)
	ani.logIn(google, "ani@example.com")
	ani.wantBody("GET", "/api/host-request", nil, 200, `"again_at":"`)
	last.ago = login.AskAgainAfter + time.Minute
	ani.wantBody("GET", "/api/host-request", nil, 200, `"again_at":null`)
}
