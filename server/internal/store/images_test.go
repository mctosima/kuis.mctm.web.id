package store

import (
	"context"
	"fmt"
	"strings"
	"sync"
	"testing"

	"kuis/internal/images"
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
