package main

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net/http"
	"sync"
	"time"

	"golang.org/x/sync/semaphore"
)

// These keep whole quizzes from filling the memory of the server. They are server
// configuration, not host settings.
const (
	// A full quiz takes many times its size while it is decoded, checked, and stored.
	// The database works on two at a time, so more slots than this only hold more memory:
	// two in the database, and one that is being decoded.
	quizSlots = 3
	// One fewer for one host, so that nobody's requests keep all the others waiting.
	quizSlotsPerHost = quizSlots - 1
	// Bodies that are on their way in or out, or wait for a slot. They are counted in
	// bytes, so ordinary quizzes, which are far smaller than the limit, hardly count.
	maxMoving = 8 * (maxQuestionsBody + 1)
	// A quarter of that for one host, so that nobody's slow connections hold up the others.
	maxMovingPerHost = maxMoving / 4
	// As long as the editor waits for an answer.
	answerTimeout = 3 * requestTimeout
)

// quizMemory shares the memory above between requests. Its zero value is ready to use.
type quizMemory struct {
	once   sync.Once
	slots  *semaphore.Weighted
	moving *semaphore.Weighted

	mu    sync.Mutex
	hosts map[int64]*hostMemory // stays small, because few accounts may host
}

// hostMemory is the most that one host may use of each.
type hostMemory struct{ slots, moving *semaphore.Weighted }

func (m *quizMemory) init() {
	m.slots = semaphore.NewWeighted(quizSlots)
	m.moving = semaphore.NewWeighted(maxMoving)
	m.hosts = map[int64]*hostMemory{}
}

func (m *quizMemory) of(host int64) *hostMemory {
	m.once.Do(m.init)
	m.mu.Lock()
	defer m.mu.Unlock()
	own := m.hosts[host]
	if own == nil {
		own = &hostMemory{slots: semaphore.NewWeighted(quizSlotsPerHost), moving: semaphore.NewWeighted(maxMovingPerHost)}
		m.hosts[host] = own
	}
	return own
}

// slot waits until this request may handle a whole quiz. The host's own limit comes
// first, so whoever waits for it takes nothing from the others.
func (m *quizMemory) slot(ctx context.Context, host int64) (release func(), err error) {
	own := m.of(host)
	if err := own.slots.Acquire(ctx, 1); err != nil {
		return nil, err
	}
	if err := m.slots.Acquire(ctx, 1); err != nil {
		own.slots.Release(1)
		return nil, err
	}
	return func() {
		m.slots.Release(1)
		own.slots.Release(1)
	}, nil
}

// reserve waits until n more bytes may be in memory for this host. keep gives back
// everything above the given number.
func (m *quizMemory) reserve(ctx context.Context, host, n int64) (keep func(int64), err error) {
	if n == 0 {
		return func(int64) {}, nil // not behind the ones that wait
	}
	own := m.of(host)
	if err := own.moving.Acquire(ctx, n); err != nil {
		return nil, err
	}
	if err := m.moving.Acquire(ctx, n); err != nil {
		own.moving.Release(n)
		return nil, err
	}
	return func(left int64) {
		if left < n {
			m.moving.Release(n - left)
			own.moving.Release(n - left)
			n = left
		}
	}, nil
}

// bounded is for every request that reads or writes a whole quiz, and for every save that
// a page makes by itself, such as the small one of the settings. next gets a body
// that has arrived, and its answer is sent after it is done, so it holds a slot only
// while the server and the database work, never while a browser is slow. Reserving
// comes before the slot, so nobody holds a slot while waiting for the other.
//
// A request that waits gives up when its time is over (requestTimeout), or when the
// browser leaves. Only a save (PUT) that has arrived is finished without the browser: a
// teacher who closes the editor must not lose the last edits. A new game or a copy would
// be something that nobody asked to keep.
func (s *server) bounded(maxBody, maxAnswer int64, next hostHandler) hostHandler {
	return func(w http.ResponseWriter, r *http.Request, host int64) {
		size := maxBody + 1 // one more shows next that it is too large
		if r.ContentLength >= 0 {
			size = min(size, r.ContentLength)
		}
		keep, err := s.memory.reserve(r.Context(), host, max(size, maxAnswer))
		if err != nil {
			unavailable(w, "too many quizzes at once", err)
			return
		}
		defer keep(0)
		body := bytes.NewBuffer(make([]byte, 0, size+bytes.MinRead)) // never grows
		if _, err := body.ReadFrom(io.LimitReader(r.Body, maxBody+1)); err != nil {
			unavailable(w, "read a request", err) // not the fault of the quiz, so the editor tries again
			return
		}
		tooLarge := int64(body.Len()) > maxBody
		if r.Method == http.MethodPut {
			ctx, cancel := withoutBrowser(r.Context())
			defer cancel()
			r = r.WithContext(ctx)
		}
		answer := &heldAnswer{header: w.Header(), status: http.StatusOK}
		if err := s.inSlot(r, body, answer, host, next); err != nil {
			unavailable(w, "too many quizzes at once", err)
			return
		}
		body = nil
		keep(int64(answer.body.Len()))
		if tooLarge {
			// A browser that is cut off while it still sends reports a lost connection instead of this answer.
			_, _ = io.Copy(io.Discard, io.LimitReader(r.Body, 4*maxBody))
		}
		_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(answerTimeout))
		w.WriteHeader(answer.status)
		_, _ = answer.body.WriteTo(w)
	}
}

// withoutBrowser keeps the time limit of a request, but not its end when the browser leaves.
func withoutBrowser(ctx context.Context) (context.Context, context.CancelFunc) {
	end, ok := ctx.Deadline()
	if !ok {
		end = time.Now().Add(requestTimeout)
	}
	return context.WithDeadline(context.WithoutCancel(ctx), end)
}

func (s *server) inSlot(r *http.Request, body io.Reader, answer *heldAnswer, host int64, next hostHandler) error {
	release, err := s.memory.slot(r.Context(), host)
	if err != nil {
		return fmt.Errorf("no slot: %w", err)
	}
	defer release()
	held := *r
	held.Body = io.NopCloser(body)
	next(answer, &held, host)
	return nil
}

// heldAnswer keeps an answer in memory until the slot is free again.
type heldAnswer struct {
	header http.Header
	status int
	body   bytes.Buffer
}

func (a *heldAnswer) Header() http.Header         { return a.header }
func (a *heldAnswer) WriteHeader(status int)      { a.status = status }
func (a *heldAnswer) Write(p []byte) (int, error) { return a.body.Write(p) }
