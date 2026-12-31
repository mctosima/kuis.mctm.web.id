package main

import (
	"cmp"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"strings"
	"time"

	"kuis/internal/login"
	"kuis/internal/mail"
)

// mailer sends a message sometime soon, or gives up and logs it. Notice is for messages that anyone can cause.
type mailer interface {
	Send(to, subject, text string)
	Notice(to, subject, text string)
}

// openMail returns nil without a key. Requests then only show on the Admin page.
func openMail() mailer {
	key := strings.TrimSpace(os.Getenv("RESEND_API_KEY"))
	if key == "" {
		log.Print("RESEND_API_KEY is empty: no mail is sent")
		return nil
	}
	return mail.New(key, cmp.Or(strings.TrimSpace(os.Getenv("MAIL_FROM")), "Khuizzz <khuizzz@mctm.web.id>"))
}

// answerRequest says why nothing was stored, or that something went wrong.
func answerRequest(w http.ResponseWriter, what string, err error, more map[string]any) {
	for _, known := range []struct {
		err    error
		status int
		name   string
	}{
		{login.ErrClosed, http.StatusForbidden, "requests_closed"},
		{login.ErrIsHost, http.StatusConflict, "already_host"},
		{login.ErrWaiting, http.StatusConflict, "request_waiting"},
		{login.ErrTooSoon, http.StatusConflict, "request_too_soon"},
		{login.ErrFull, http.StatusConflict, "requests_full"},
		{login.ErrName, http.StatusBadRequest, "name_invalid"},
		{login.ErrInstitution, http.StatusBadRequest, "institution_invalid"},
		{login.ErrNoApplicant, http.StatusNotFound, "account_not_found"},
		{login.ErrDecision, http.StatusConflict, "request_changed"},
	} {
		if errors.Is(err, known.err) {
			answer := map[string]any{"error": known.name}
			for k, v := range more {
				answer[k] = v
			}
			reply(w, known.status, answer)
			return
		}
	}
	unavailable(w, what, err)
}

// hostRequest tells an account where its own request stands, and whether it can send one.
func (s *server) hostRequest(w http.ResponseWriter, r *http.Request, u login.User) {
	open, err := s.login.Requests().RequestsOpen(r.Context())
	var last login.Request
	if err == nil {
		last, err = s.login.Requests().HostRequest(r.Context(), u.ID)
	}
	if err != nil {
		unavailable(w, "read a request to host", err)
		return
	}
	again := last.AskAgain()
	if again != nil && !time.Now().Before(*again) {
		again = nil // so that no page has to trust the clock of its device
	}
	reply(w, http.StatusOK, map[string]any{"open": open, "request": last, "again_at": again, "answer_max": login.MaxAnswer, "mail": s.mail != nil})
}

func (s *server) askToHost(w http.ResponseWriter, r *http.Request, u login.User) {
	var ask struct {
		Name        string `json:"name"`
		Institution string `json:"institution"`
	}
	if !readBody(w, r, &ask) {
		return
	}
	name, err := login.CleanAnswer(ask.Name, login.ErrName)
	var institution string
	if err == nil {
		institution, err = login.CleanAnswer(ask.Institution, login.ErrInstitution)
	}
	var now login.Request
	if err == nil {
		if u.MayHost() { // the admin has no role in the database
			err = login.ErrIsHost
		} else {
			now, err = s.login.Requests().Ask(r.Context(), u.ID, name, institution)
		}
	}
	if err != nil {
		answerRequest(w, "ask to host", err, map[string]any{"again_at": now.AskAgain()})
		return
	}
	if s.mail != nil {
		s.mail.Notice(s.login.AdminEmail(), "Ada permintaan jadi host di Khuizzz", fmt.Sprintf(
			"Ada yang ingin membuka kuis di Khuizzz.\n\nNama: %s\nInstitusi: %s\nAkun Google: %s\n\nSetujui atau tolak di halaman Admin:\n%s/admin\n",
			name, institution, u.Email, loginSite(s.publicURL, s.port)))
	}
	reply(w, http.StatusCreated, map[string]any{"open": true, "request": now, "again_at": nil, "answer_max": login.MaxAnswer, "mail": s.mail != nil})
}

func (s *server) listApplicants(w http.ResponseWriter, r *http.Request, _ login.User) {
	open, err := s.login.Requests().RequestsOpen(r.Context())
	var list []login.Applicant
	if err == nil {
		list, err = s.login.Requests().Applicants(r.Context())
	}
	if err != nil {
		unavailable(w, "list requests to host", err)
		return
	}
	reply(w, http.StatusOK, map[string]any{"open": open, "accounts": list, "mail": s.mail != nil})
}

func (s *server) openRequests(w http.ResponseWriter, r *http.Request, _ login.User) {
	var ask struct {
		Open *bool `json:"open"`
	}
	if !readBody(w, r, &ask) {
		return
	}
	if ask.Open == nil {
		reply(w, http.StatusBadRequest, map[string]string{"error": "bad_request"})
		return
	}
	if err := s.login.Requests().OpenRequests(r.Context(), *ask.Open); err != nil {
		unavailable(w, "open or close requests to host", err)
		return
	}
	reply(w, http.StatusOK, map[string]bool{"open": *ask.Open})
}

func (s *server) decideRequest(w http.ResponseWriter, r *http.Request, _ login.User) {
	id, err := quizID(r)
	if err != nil {
		answerRequest(w, "", login.ErrNoApplicant, nil)
		return
	}
	var ask struct {
		Decision login.Decision `json:"decision"`
		Version  *int           `json:"version"` // of the request that the page shows
	}
	if !readBody(w, r, &ask) {
		return
	}
	known := ask.Decision == login.Approve || ask.Decision == login.Refuse || ask.Decision == login.Revoke
	if !known || ask.Version == nil {
		reply(w, http.StatusBadRequest, map[string]string{"error": "bad_request"})
		return
	}
	a, changed, err := s.login.Requests().Decide(r.Context(), id, *ask.Version, ask.Decision)
	if err != nil {
		answerRequest(w, "decide about a request to host", err, nil)
		return
	}
	if changed && a.Status == login.Approved && s.mail != nil {
		s.mail.Send(a.Email, "Kamu sudah bisa membuka kuis di Khuizzz", fmt.Sprintf(
			"Permintaanmu untuk jadi host di Khuizzz sudah disetujui.\n\nMasuk dengan akun Google ini, lalu buat kuis pertamamu:\n%s/host\n",
			loginSite(s.publicURL, s.port)))
	}
	reply(w, http.StatusOK, a)
}
