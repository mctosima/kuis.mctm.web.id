// Package mail sends a few short messages through Resend. Nothing depends on them: what they say is also on a page.
package mail

import (
	"bytes"
	"context"
	crand "crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"sync"
	"time"
)

const (
	resend = "https://api.resend.com/emails"
	// MaxPerDay leaves most of the free 100 a day to the other projects that use the same Resend account.
	MaxPerDay = 30
	// MaxNotices are for messages that anyone can cause. The rest of MaxPerDay stays free for the others.
	MaxNotices  = 20
	sendTimeout = 10 * time.Second
)

// pauses are the waits before trying again.
var pauses = []time.Duration{5 * time.Second, time.Minute, 10 * time.Minute}

// errRefused means that trying again would not help.
var errRefused = errors.New("refused")

type Sender struct {
	key, from string
	client    *http.Client

	mu   sync.Mutex
	sent []time.Time // in the last 24 hours, notices too
}

func New(key, from string) *Sender {
	return &Sender{key: key, from: from, client: &http.Client{Timeout: sendTimeout}}
}

// Send returns at once and tries a few times. The log never names the recipient.
func (s *Sender) Send(to, subject, text string) { s.send(MaxPerDay, to, subject, text) }

// Notice is Send for a message that anyone can cause.
func (s *Sender) Notice(to, subject, text string) { s.send(MaxNotices, to, subject, text) }

func (s *Sender) send(limit int, to, subject, text string) {
	if !s.take(time.Now(), limit) {
		log.Printf("mail: %d messages in 24 hours is the limit; %q was not sent", limit, subject)
		return
	}
	body, err := json.Marshal(map[string]any{"from": s.from, "to": []string{to}, "subject": subject, "text": text})
	if err != nil {
		log.Printf("mail: %v", err)
		return
	}
	go s.deliver(subject, body)
}

func (s *Sender) take(now time.Time, limit int) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	for len(s.sent) > 0 && now.Sub(s.sent[0]) >= 24*time.Hour {
		s.sent = s.sent[1:]
	}
	if len(s.sent) >= limit {
		return false
	}
	s.sent = append(s.sent, now)
	return true
}

func (s *Sender) deliver(subject string, body []byte) {
	once := crand.Text() // Resend sends a message with the same key only once
	for try := 0; ; try++ {
		err := s.post(body, once)
		if err == nil {
			return
		}
		if errors.Is(err, errRefused) || try == len(pauses) {
			log.Printf("mail: %q was not sent: %v", subject, err)
			return
		}
		time.Sleep(pauses[try])
	}
}

func (s *Sender) post(body []byte, once string) error {
	r, err := http.NewRequestWithContext(context.Background(), http.MethodPost, resend, bytes.NewReader(body))
	if err != nil {
		return err
	}
	r.Header.Set("Authorization", "Bearer "+s.key)
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("Idempotency-Key", once)
	res, err := s.client.Do(r)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(res.Body, 64<<10)) // it may repeat the address, so it is not logged
	switch {
	case res.StatusCode < 300:
		return nil
	case res.StatusCode == http.StatusTooManyRequests || res.StatusCode >= 500:
		return fmt.Errorf("resend answered %d", res.StatusCode)
	}
	return fmt.Errorf("%w: resend answered %d", errRefused, res.StatusCode)
}
