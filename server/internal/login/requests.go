package login

import (
	"context"
	"errors"
	"strings"
	"time"
	"unicode"
)

const (
	// AskAgainAfter is how long an account waits after the admin refused it or took its access away.
	AskAgainAfter = 7 * 24 * time.Hour
	// MaxWaiting protects the admin and the database from a flood of made-up accounts.
	MaxWaiting = 100
	// MaxAnswer is the number of characters of a name or an institution.
	MaxAnswer = 100
	// MaxApplicants is how many the admin sees at once.
	MaxApplicants = 500
)

// Status is where a request to host stands. Empty means that there is none.
type Status string

const (
	Waiting  Status = "waiting"
	Approved Status = "approved"
	Refused  Status = "refused"
	Revoked  Status = "revoked" // was a host
)

// Request is what an account asked, and what became of it.
type Request struct {
	Status      Status     `json:"status,omitempty"`
	Name        string     `json:"name"`
	Institution string     `json:"institution"`
	AskedAt     *time.Time `json:"asked_at,omitempty"`
	DecidedAt   *time.Time `json:"decided_at,omitempty"`
	Version     int        `json:"version"` // goes up with every change; 0 when the account never asked
}

// Applicant is an account that asked to host, or that is a host.
type Applicant struct {
	User int64 `json:"id"`
	Request
	Email  string `json:"email"`
	Google string `json:"google_name"` // the name of the Google account; Name can be anything
}

// AsApplicant fills in what is missing for a host who never asked, because the role was given by hand.
func AsApplicant(a Applicant) Applicant {
	if a.Status == "" {
		a.Status, a.Name = Approved, a.Google
	}
	return a
}

// Decision is what the admin does with an account.
type Decision string

const (
	Approve Decision = "approve"
	Refuse  Decision = "refuse"
	Revoke  Decision = "revoke"
)

var (
	ErrClosed      = errors.New("nobody can ask to host now")
	ErrWaiting     = errors.New("this account already asked")
	ErrTooSoon     = errors.New("this account asked not long ago")
	ErrFull        = errors.New("too many requests are waiting")
	ErrIsHost      = errors.New("this account may already host")
	ErrName        = errors.New("the name is empty or too long")
	ErrInstitution = errors.New("the institution is empty or too long")
	ErrNoApplicant = errors.New("no such account")
	ErrDecision    = errors.New("this decision does not fit the request anymore")
)

// Requests stores who asked to host. The caller checks who may decide.
type Requests interface {
	// HostRequest returns an empty one when the account never asked.
	HostRequest(ctx context.Context, user int64) (Request, error)
	// Ask stores a request, unless MayAsk refuses it.
	Ask(ctx context.Context, user int64, name, institution string) (Request, error)
	// Applicants lists those who wait first, then the hosts, then the rest. The latest come first.
	Applicants(ctx context.Context) ([]Applicant, error)
	// Decide also gives or takes the role, and reports whether anything changed. seen is the version that the admin decided about.
	Decide(ctx context.Context, user int64, seen int, d Decision) (a Applicant, changed bool, err error)
	RequestsOpen(ctx context.Context) (bool, error)
	OpenRequests(ctx context.Context, open bool) error
}

// CleanAnswer makes one line of what somebody typed, because it ends up in an email and in a list.
func CleanAnswer(text string, wrong error) (string, error) {
	text = strings.Map(func(r rune) rune {
		switch {
		case unicode.IsSpace(r):
			return ' '
		case !unicode.IsPrint(r): // also marks that turn the direction of a text around
			return -1
		}
		return r
	}, text)
	text = strings.Join(strings.Fields(text), " ")
	if n := len([]rune(text)); n == 0 || n > MaxAnswer {
		return "", wrong
	}
	return text, nil
}

// AskAgain is when an account can ask again, or nil when there is nothing to wait for.
func (r Request) AskAgain() *time.Time {
	if r.DecidedAt == nil || r.Status != Refused && r.Status != Revoked {
		return nil
	}
	again := r.DecidedAt.Add(AskAgainAfter)
	return &again
}

// MayAsk decides whether an account can send a request now. last is its last one, and waiting how many there are of all accounts.
func MayAsk(open bool, role Role, last Request, waiting int, now time.Time) error {
	switch again := last.AskAgain(); {
	case role != Player:
		return ErrIsHost
	case !open:
		return ErrClosed
	case last.Status == Waiting:
		return ErrWaiting
	case again != nil && now.Before(*again):
		return ErrTooSoon
	case waiting >= MaxWaiting:
		return ErrFull
	}
	return nil
}

// On is the status that a decision leads to. A page that shows an older version cannot change anything, but the same decision
// again is no mistake, so it can be repeated when its answer got lost.
func (d Decision) On(role Role, now Request, seen int) (next Status, changed bool, err error) {
	next, changed, err = d.after(role, now.Status)
	if changed && seen != now.Version {
		return "", false, ErrDecision
	}
	return next, changed, err
}

// after does not look at the version. The admin can always change their mind, but only a request that waits can be refused, and
// only a host can lose access.
func (d Decision) after(role Role, now Status) (next Status, changed bool, err error) {
	switch {
	case d == Approve && role == Host:
		return Approved, false, nil
	case d == Approve && now != "":
		return Approved, true, nil
	case d == Refuse && role == Player && now == Waiting:
		return Refused, true, nil
	case d == Refuse && role == Player && now == Refused:
		return Refused, false, nil
	case d == Revoke && role == Host:
		return Revoked, true, nil
	case d == Revoke && now == Revoked:
		return Revoked, false, nil
	}
	return "", false, ErrDecision
}
