package main

import (
	"cmp"
	"context"
	"errors"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"slices"
	"time"

	"kuis/internal/images"
	"kuis/internal/library"
	"kuis/internal/settings"
	"kuis/internal/store"
)

// openImages decides where images go. Without the R2 settings, a server with a database has none: they
// would be gone after a restart, while the quizzes stay.
func openImages(db *store.Store) (images.Store, error) {
	cfg := images.Config{
		AccountID: os.Getenv("R2_ACCOUNT_ID"), AccessKeyID: os.Getenv("R2_ACCESS_KEY_ID"), SecretAccessKey: os.Getenv("R2_SECRET_ACCESS_KEY"),
		PublicURL: cmp.Or(os.Getenv("R2_PUBLIC_URL"), "https://kuis-media.mctm.web.id"),
	}
	switch {
	case cfg.AccountID != "" || cfg.AccessKeyID != "" || cfg.SecretAccessKey != "":
		r2, err := images.NewR2(cfg, db)
		if err != nil {
			return nil, err
		}
		if db == nil {
			return nil, errors.New("R2 needs KUIS_DB_URL: nobody would know which images are in the bucket")
		}
		log.Print("images are stored in R2")
		return r2, nil
	case db != nil:
		log.Print("R2_ACCOUNT_ID is empty: images are off")
		return nil, nil
	}
	return images.NewMemory(), nil
}

// cleanImages deletes images that nothing uses anymore, soon after the start and then once a day.
func cleanImages(r2 *images.R2) {
	for wait := 10 * time.Minute; ; wait = 24 * time.Hour {
		time.Sleep(wait)
		n, err := r2.CleanUp(context.Background())
		if n > 0 {
			log.Printf("%d unused images deleted", n)
		}
		if err != nil {
			log.Printf("clean up images: %v", err)
		}
	}
}

// addImage stores the image in the body. It does not go through bounded: sending an image to R2 can take seconds, and
// would keep a slot from a quiz. Images have slots of their own instead, taken before the body is read, so
// at most quizSlots images are in memory, and quizSlotsPerHost of one host.
func (s *server) addImage(w http.ResponseWriter, r *http.Request, host int64) {
	if s.images == nil {
		reply(w, http.StatusNotImplemented, map[string]string{"error": "images_off"})
		return
	}
	img, err := s.storeImage(r, host)
	refuse := func(status int, code string) { reply(w, status, map[string]string{"error": code}) }
	switch {
	case err == nil:
		reply(w, http.StatusCreated, map[string]any{"key": img.Key, "url": s.images.URL(img.Key), "width": img.Width, "height": img.Height})
	case errors.Is(err, images.ErrTooLarge):
		refuse(http.StatusRequestEntityTooLarge, "image_too_large")
	case errors.Is(err, images.ErrType):
		refuse(http.StatusUnsupportedMediaType, "image_type")
	case errors.Is(err, images.ErrDimensions):
		refuse(http.StatusUnprocessableEntity, "image_dimensions")
	case errors.Is(err, images.ErrHostFull):
		refuse(http.StatusConflict, "image_limit")
	case errors.Is(err, images.ErrStorageFull):
		log.Print("the storage for images is full")
		refuse(http.StatusConflict, "image_storage_full")
	default:
		unavailable(w, "add an image", err)
	}
}

func (s *server) storeImage(r *http.Request, host int64) (images.Image, error) {
	release, err := s.uploads.slot(r.Context(), host)
	if err != nil {
		return images.Image{}, err
	}
	defer release()
	raw, err := io.ReadAll(io.LimitReader(r.Body, int64(images.Max.Bytes)+1)) // one more shows that it is too large
	if err != nil {
		return images.Image{}, err
	}
	img, err := images.Check(raw)
	if err != nil {
		return images.Image{}, err
	}
	// Once it has arrived it is finished without the browser, in its own time, so that a browser that leaves
	// or was slow does not leave an image halfway.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), requestTimeout)
	defer cancel()
	return img, s.images.Add(ctx, host, img, raw)
}

// readToTheEnd also reads what a browser still sends after a refusal: one that is cut off reports a lost connection instead of the answer.
// The answer is so short that it waits in the buffer until then.
func readToTheEnd(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		next(w, r)
		_, _ = io.Copy(io.Discard, io.LimitReader(r.Body, 4*int64(images.Max.Bytes)))
	}
}

// imageBase is the address of all images, which goes in front of the key of each, or empty when images are off.
func (s *server) imageBase() string {
	if s.images == nil {
		return ""
	}
	return s.images.URL("")
}

// editorImages is what the editor needs to add and show images, or nil when they are off.
func (s *server) editorImages() any {
	if s.images == nil {
		return nil
	}
	return struct {
		images.Limits
		URL string `json:"url"` // the address of an image is this and its key
	}{images.Max, s.imageBase()}
}

// unknownImages lists the questions with an image that this host does not have, or that never arrived.
func (s *server) unknownImages(ctx context.Context, host int64, questions []settings.Question) ([]library.Issue, error) {
	var keys, own []string
	for _, q := range questions {
		if q.Image != "" {
			keys = append(keys, q.Image)
		}
	}
	if len(keys) == 0 {
		return nil, nil
	}
	if s.owners != nil {
		var err error
		if own, err = s.owners.OwnImages(ctx, host, keys); err != nil {
			return nil, err
		}
	}
	var issues []library.Issue
	for i, q := range questions {
		if q.Image != "" && !slices.Contains(own, q.Image) {
			issues = append(issues, library.Issue{Question: i + 1, Problem: settings.Problem{Code: "image_unknown"}})
		}
	}
	return issues, nil
}

// imageOrigin is the other address that pages may load images from, or empty.
func (s *server) imageOrigin() string {
	if s.images == nil {
		return ""
	}
	u, err := url.Parse(s.images.URL(""))
	if err != nil || u.Host == "" {
		return ""
	}
	return " " + u.Scheme + "://" + u.Host
}
