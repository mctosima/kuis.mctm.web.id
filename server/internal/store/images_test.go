package store

import (
	"context"
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"kuis/internal/game"
	"kuis/internal/images"
	"kuis/internal/settings"
)

func TestImageLimits(t *testing.T) {
	s, db := testStore(t)
	defer closeStore(t, s)
	if one[bool](t, db, `select exists (select from kuis.images)`) {
		t.Skip("this database has images, which are not for a test to delete")
	}
	clean := func() {
		_, _ = db.Exec(context.Background(), `delete from kuis.images; delete from kuis.users where google_sub like 'images-%'`)
	}
	defer clean()
	user := func(sub string) int64 {
		return one[int64](t, db, `insert into kuis.users (google_sub, email, name) values ($1, $1, $1) returning id`, sub)
	}
	host, other := user("images-a"), user("images-b")
	fill := func(owner int64, n, bytes int) {
		t.Helper()
		if _, err := db.Exec(t.Context(), `insert into kuis.images (key, host_id, type, bytes, width, height)
			select gen_random_uuid()::text, nullif($1::bigint, 0), 'image/png', $3, 1, 1 from generate_series(1, $2)`, owner, n, bytes); err != nil {
			t.Fatal(err)
		}
	}
	image := func(key string) images.Image {
		return images.Image{Key: key, Type: "image/png", Bytes: 100, Width: 4, Height: 3}
	}
	// race adds many at the same moment and returns how many got in.
	race := func(owner int64, name string, full error) (added int) {
		var wg sync.WaitGroup
		var mu sync.Mutex
		for i := range 20 {
			wg.Go(func() {
				err := s.ReserveImage(t.Context(), owner, image(fmt.Sprint(name, i)))
				mu.Lock()
				defer mu.Unlock()
				if err == nil {
					added++
				} else if err != full {
					t.Errorf("%s: %v, want %v", name, err, full)
				}
			})
		}
		wg.Wait()
		return added
	}

	for _, owner := range []int64{host, 0} { // 0 is when login is off
		fill(owner, images.MaxPerHost-3, 1)
		if n := race(owner, fmt.Sprint("host", owner, "-"), images.ErrHostFull); n != 3 {
			t.Errorf("host %d: %d added, want 3", owner, n)
		}
	}
	if err := s.ReserveImage(t.Context(), other, image("other")); err != nil {
		t.Errorf("another host: %v", err)
	}
	if !one[bool](t, db, `select host_id = $1 and type = 'image/png' and bytes = 100 and width = 4 and height = 3 and stored_at is null from kuis.images where key = 'other'`, other) {
		t.Error("not stored as sent")
	}
	if err := s.ImageStored(t.Context(), "other"); err != nil || !one[bool](t, db, `select stored_at is not null from kuis.images where key = 'other'`) {
		t.Errorf("not marked as stored: %v", err)
	}
	if err := s.ReserveImage(t.Context(), other, image("halfway")); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(t.Context(), `insert into kuis.images (key, type, bytes, width, height, stored_at) values ('nobody', 'image/png', 1, 1, 1, now())`); err != nil {
		t.Fatal(err)
	}
	for owner, want := range map[int64]string{other: "other", host: "", 0: "nobody"} { // never one that did not arrive
		if got, err := s.OwnImages(t.Context(), owner, []string{"other", "halfway", "nobody", "made up"}); err != nil || strings.Join(got, " ") != want {
			t.Errorf("host %d may use %q, %v, want %q", owner, got, err, want)
		}
	}
	if err := s.ForgetImage(t.Context(), "other"); err != nil || one[bool](t, db, `select exists (select from kuis.images where key = 'other')`) {
		t.Errorf("not forgotten: %v", err)
	}
	if s.ImageStored(t.Context(), "other") == nil {
		t.Error("an image without a row was marked as stored")
	}

	used := one[int](t, db, `select sum(bytes)::int from kuis.images`)
	fill(other, 1, images.MaxTotal-used-250)
	if n := race(other, "total-", images.ErrStorageFull); n != 2 {
		t.Errorf("%d added in the last 250 bytes, want 2", n)
	}
	// The files of a deleted account are still in the bucket, so their rows must stay.
	if _, err := db.Exec(t.Context(), `delete from kuis.users where id = $1`, other); err != nil {
		t.Fatal(err)
	}
	if !one[bool](t, db, `select host_id is null from kuis.images where key like 'total-%' limit 1`) {
		t.Error("the images went with the account")
	}
}

func TestUnusedImages(t *testing.T) {
	s, db := testStore(t)
	defer closeStore(t, s)
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := db.Exec(context.Background(), sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	const mine = `key like 'unused-test-%'`
	var quiz, played int64
	defer func() {
		exec(`delete from kuis.images where ` + mine)
		exec(`delete from kuis.quizzes where id = $1`, quiz)
		exec(`delete from kuis.games where id = $1`, played)
	}()
	for _, name := range []string{"quiz", "game", "none", "back"} {
		exec(`insert into kuis.images (key, type, bytes, width, height, stored_at, created_at) values ('unused-test-' || $1, 'image/png', 1, 1, 1, now() - interval '1 year', now() - interval '1 year')`, name)
	}
	exec(`insert into kuis.images (key, type, bytes, width, height, created_at) values
		('unused-test-halfway', 'image/png', 1, 1, 1, now() - interval '2 days'), ('unused-test-arriving', 'image/png', 1, 1, 1, now())`)
	quiz = one[int64](t, db, `insert into kuis.quizzes (title, settings) values ('Gambar', '{}') returning id`)
	question := func(position int, image string) {
		t.Helper()
		exec(`insert into kuis.questions (quiz_id, position, type, text, options, correct, explanation, settings, image) values ($1, $2, 'true_false', '', '[]', 1, '', '{}', $3)`, quiz, position, image)
	}
	question(1, "unused-test-quiz")
	items, err := json.Marshal([]game.ItemRecord{{Question: settings.Question{Text: "Tanpa gambar"}}, {Question: settings.Question{Image: "unused-test-game"}}})
	if err != nil {
		t.Fatal(err)
	}
	played = one[int64](t, db, `insert into kuis.games (code, host_token_hash, title, settings, items) values ('1', '', '', '{}', $1) returning id`, items)
	// check wants exactly these of the images above, after looking again.
	check := func(when string, want ...string) {
		t.Helper()
		keys, err := s.UnusedImages(t.Context())
		if err != nil {
			t.Fatal(err)
		}
		var got []string
		for _, key := range keys {
			if name, ok := strings.CutPrefix(key, "unused-test-"); ok {
				got = append(got, name)
			}
		}
		slices.Sort(got)
		if !slices.Equal(got, want) {
			t.Errorf("%s: %v, want %v", when, got, want)
		}
	}
	unused := func(name string) bool {
		t.Helper()
		return one[bool](t, db, `select unused_since is not null from kuis.images where key = 'unused-test-' || $1`, name)
	}
	later := func(days int) {
		t.Helper()
		exec(`update kuis.images set unused_since = unused_since - make_interval(days => $1) where `+mine, days)
	}

	// Old images too wait from the moment that they are first seen unused.
	check("at first", "halfway")
	if unused("quiz") || unused("game") || !unused("none") || !unused("back") {
		t.Error("wrong images are seen as unused")
	}
	later(6)
	check("after 6 days", "halfway")
	later(2)
	// Just before the time is up, a teacher saves a question with one of them.
	if own, err := s.OwnImages(t.Context(), 0, []string{"unused-test-back"}); err != nil || len(own) != 1 {
		t.Fatal(own, err)
	}
	check("after 8 days", "halfway", "none")
	check("again, because it was not deleted yet", "halfway", "none")
	if own, err := s.OwnImages(t.Context(), 0, []string{"unused-test-none"}); err != nil || len(own) != 0 {
		t.Errorf("a question may still use an image that is being deleted: %v, %v", own, err)
	}
	question(2, "unused-test-back")
	later(30)
	check("used again", "halfway", "none")
	if unused("back") {
		t.Error("an image that is used again is still seen as unused")
	}
	exec(`delete from kuis.quizzes where id = $1`, quiz)
	check("the quiz is gone", "halfway", "none")
	later(8)
	check("and the time is up, except for the game", "back", "halfway", "none", "quiz")
}

// A server that stops does not wait for a clean-up that is still reading the games.
func TestCloseStopsTheCleanUp(t *testing.T) {
	s, db := testStore(t)
	tx, err := db.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(t.Context(), `lock table kuis.games in access exclusive mode`); err != nil {
		t.Fatal(err)
	}
	ended := make(chan error, 1)
	go func() {
		_, err := s.UnusedImages(context.Background())
		ended <- err
	}()
	for s.desk.Stat().AcquiredConns() == 0 {
		time.Sleep(time.Millisecond)
	}
	start := time.Now()
	closeStore(t, s)
	if took := time.Since(start); took > 3*time.Second {
		t.Errorf("closing took %v", took)
	}
	if err := <-ended; err == nil {
		t.Error("the clean-up went on")
	}
}
