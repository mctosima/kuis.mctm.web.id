package login

import (
	"errors"
	"strings"
	"testing"
	"time"
)

func TestMayAsk(t *testing.T) {
	now := time.Now()
	ago := func(d time.Duration) *time.Time { at := now.Add(-d); return &at }
	short, long := ago(AskAgainAfter-time.Second), ago(AskAgainAfter)
	for _, c := range []struct {
		name    string
		open    bool
		role    Role
		last    Request
		waiting int
		want    error
	}{
		{"first time", true, Player, Request{}, 0, nil},
		{"closed", false, Player, Request{}, 0, ErrClosed},
		{"a host", true, Host, Request{Status: Approved, DecidedAt: long}, 0, ErrIsHost},
		{"already waiting", true, Player, Request{Status: Waiting}, 1, ErrWaiting},
		{"refused just now", true, Player, Request{Status: Refused, DecidedAt: short}, 0, ErrTooSoon},
		{"refused long ago", true, Player, Request{Status: Refused, DecidedAt: long}, 0, nil},
		{"revoked just now", true, Player, Request{Status: Revoked, DecidedAt: short}, 0, ErrTooSoon},
		{"revoked long ago", true, Player, Request{Status: Revoked, DecidedAt: long}, 0, nil},
		{"last place", true, Player, Request{}, MaxWaiting - 1, nil},
		{"full", true, Player, Request{}, MaxWaiting, ErrFull},
	} {
		if got := MayAsk(c.open, c.role, c.last, c.waiting, now); got != c.want {
			t.Errorf("%s: %v, want %v", c.name, got, c.want)
		}
	}
}

func TestDecisions(t *testing.T) {
	for _, c := range []struct {
		d       Decision
		role    Role
		now     Status
		next    Status
		changed bool
	}{
		{Approve, Player, Waiting, Approved, true},
		{Approve, Player, Refused, Approved, true},
		{Approve, Player, Revoked, Approved, true},
		{Approve, Host, Approved, Approved, false},
		{Approve, Host, "", Approved, false}, // the role was given by hand
		{Approve, Player, "", "", false},     // never asked
		{Refuse, Player, Waiting, Refused, true},
		{Refuse, Player, Refused, Refused, false},
		{Refuse, Player, Revoked, "", false},
		{Refuse, Host, Approved, "", false},
		{Revoke, Host, Approved, Revoked, true},
		{Revoke, Host, "", Revoked, true},
		{Revoke, Player, Revoked, Revoked, false},
		{Revoke, Player, Waiting, "", false},
		{"other", Player, Waiting, "", false},
	} {
		next, changed, err := c.d.On(c.role, Request{Status: c.now, Version: 3}, 3)
		if next != c.next || changed != c.changed || (c.next == "") != errors.Is(err, ErrDecision) {
			t.Errorf("%s a %s with %q: %q, %v, %v", c.d, c.role, c.now, next, changed, err)
		}
		// From a page that shows an older version, only what changes nothing is accepted.
		if _, changed, err := c.d.On(c.role, Request{Status: c.now, Version: 3}, 2); changed || (err == nil) != (c.next != "" && !c.changed) {
			t.Errorf("%s a %s with %q, seen too long ago: %v, %v", c.d, c.role, c.now, changed, err)
		}
	}
}

func TestCleanAnswer(t *testing.T) {
	long := strings.Repeat("é", MaxAnswer)
	for in, want := range map[string]string{
		"  Ani \t Lestari\r\n": "Ani Lestari", "Ani\nInstitusi: palsu": "Ani Institusi: palsu", "\u202eAni\x00\u200b": "Ani",
		long: long, long + "é": "", " \n": "", "": "", "\u200b": "",
	} {
		got, err := CleanAnswer(in, ErrName)
		if got != want || (want == "") != (err == ErrName) {
			t.Errorf("%q: %q, %v; want %q", in, got, err, want)
		}
	}
}
