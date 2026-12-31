package mail

import (
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"os"
	"strings"
	"testing"
	"testing/synctest"
	"time"
)

// fakeResend answers with one status after the other, and then keeps repeating the last one.
type fakeResend struct {
	statuses []int // 0 is a lost connection
	keys     []string
	last     map[string]any
}

func (f *fakeResend) RoundTrip(r *http.Request) (*http.Response, error) {
	f.keys = append(f.keys, r.Header.Get("Idempotency-Key"))
	raw, _ := io.ReadAll(r.Body)
	_ = json.Unmarshal(raw, &f.last)
	status := f.statuses[min(len(f.keys), len(f.statuses))-1]
	if status == 0 {
		return nil, errors.New("no network")
	}
	return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader("ani@example.com"))}, nil
}

func TestSend(t *testing.T) {
	for _, c := range []struct {
		name     string
		statuses []int
		tries    int
		logged   bool
	}{
		{"at once", []int{200}, 1, false},
		{"after trouble", []int{0, 429, 500, 200}, 4, false},
		{"never", []int{503}, 4, true},
		{"refused", []int{403}, 1, true},
	} {
		t.Run(c.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				var out bytes.Buffer
				log.SetOutput(&out)
				defer log.SetOutput(os.Stderr)
				f := &fakeResend{statuses: c.statuses}
				s := New("secret-key", "Khuizzz <a@b.test>")
				s.client.Transport = f
				s.Send("ani@example.com", "Judul", "Isi")
				time.Sleep(time.Hour)
				synctest.Wait()
				if len(f.keys) != c.tries {
					t.Errorf("%d tries, want %d", len(f.keys), c.tries)
				}
				for _, k := range f.keys {
					if k == "" || k != f.keys[0] {
						t.Errorf("the tries have different keys, so the message can arrive twice: %q", f.keys)
					}
				}
				if f.last["subject"] != "Judul" || f.last["text"] != "Isi" || f.last["from"] != "Khuizzz <a@b.test>" {
					t.Errorf("sent %v", f.last)
				}
				if got := out.String(); (got != "") != c.logged || strings.Contains(got, "ani@") || strings.Contains(got, "secret") {
					t.Errorf("log: %q", got)
				}
			})
		})
	}
}

func TestDailyLimit(t *testing.T) {
	s, now := New("", ""), time.Now()
	take := func(what string, after time.Duration, notice, want bool) {
		t.Helper()
		if got := s.take(now.Add(after), notice); got != want {
			t.Errorf("%s: %v, want %v", what, got, want)
		}
	}
	const others = MaxPerDay - MaxNotices
	for i := range others {
		take("another message", time.Duration(i)*time.Second, false, true)
	}
	for i := range MaxNotices { // the others did not take their places
		take("a notice", time.Minute+time.Duration(i)*time.Second, true, true)
	}
	take("over the total", 23*time.Hour, false, false)
	take("a day after the first", 24*time.Hour, true, false) // there is room, but not for a notice
	take("a day after the first", 24*time.Hour, false, true)
	take("only one place was free", 24*time.Hour, false, false)
	take("a day after the first notice", 24*time.Hour+time.Minute, true, true)
}
