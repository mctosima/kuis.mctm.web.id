package images

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/http/httptrace"
	"net/url"
	"slices"
	"strings"
	"sync/atomic"
	"time"
)

const (
	bucket = "kuis-media"
	// For sending one file, within the time that the caller gives for the whole of Add.
	putTimeout = 7 * time.Second
	// For writing down the result, on top of the caller's time, which may be used up by then.
	resultTimeout = 3 * time.Second
)

// Index knows every image in the bucket.
type Index interface {
	// ReserveImage records an image that is about to be sent, or returns ErrHostFull or ErrStorageFull.
	ReserveImage(ctx context.Context, host int64, img Image) error
	// ImageStored marks it as usable.
	ImageStored(ctx context.Context, key string) error
	// ForgetImage is for an image that is certainly not in the bucket.
	ForgetImage(ctx context.Context, key string) error
	// UnusedImages takes the images that may be deleted out of use, so that no question can start to use one, and
	// returns them. It returns each again until it is forgotten.
	UnusedImages(ctx context.Context) ([]string, error)
}

// Config is how to reach Cloudflare R2.
type Config struct {
	AccountID, AccessKeyID, SecretAccessKey string
	PublicURL                               string // where everyone can load the images of the bucket
}

// R2 keeps images in the bucket, and what it holds in the index.
type R2 struct {
	Config
	index    Index
	endpoint string
	client   *http.Client
}

func NewR2(cfg Config, index Index) (*R2, error) {
	if cfg.AccountID == "" || cfg.AccessKeyID == "" || cfg.SecretAccessKey == "" {
		return nil, errors.New("R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY are needed together")
	}
	if u, err := url.Parse(cfg.PublicURL); err != nil || u.Scheme != "https" || u.Host == "" {
		return nil, errors.New("R2_PUBLIC_URL is not an https address")
	}
	cfg.PublicURL = strings.TrimRight(cfg.PublicURL, "/")
	return &R2{cfg, index, "https://" + cfg.AccountID + ".r2.cloudflarestorage.com", &http.Client{
		Timeout:       putTimeout,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}, nil
}

func (s *R2) URL(key string) string { return s.PublicURL + "/" + key }

// Add writes the row first, so nothing in the bucket is ever unknown, and marks it as stored last, so an image without
// that mark may be missing. When it is not certain whether the bucket has the image, for example because the
// answer got lost, the row stays without the mark and keeps counting toward the limits until CleanUp.
func (s *R2) Add(ctx context.Context, host int64, img Image, raw []byte) error {
	if err := s.index.ReserveImage(ctx, host, img); err != nil {
		return err
	}
	err := s.put(ctx, img, raw)
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), resultTimeout)
	defer cancel()
	if err != nil {
		var no refused
		if errors.As(err, &no) {
			err = errors.Join(err, s.index.ForgetImage(ctx, img.Key))
		}
		return err
	}
	return s.index.ImageStored(ctx, img.Key)
}

// CleanUp deletes the images that nothing has used for a while, and those that stopped halfway, and returns how many. The row
// goes last, so nothing in the bucket is ever unknown. After an error the rest waits for the next time.
func (s *R2) CleanUp(ctx context.Context) (deleted int, err error) {
	keys, err := s.index.UnusedImages(ctx)
	if err != nil {
		return 0, err
	}
	for _, key := range keys {
		// R2 also says yes when it has no such file, so repeating this is safe.
		if err := s.send(ctx, http.MethodDelete, key, nil, nil); err != nil {
			return deleted, err
		}
		if err := s.index.ForgetImage(ctx, key); err != nil {
			return deleted, err
		}
		deleted++
	}
	return deleted, nil
}

// refused means that the image is certainly not in the bucket, or still there when it was to be deleted: R2 said so, or could not be reached at all.
type refused struct{ error }

func (s *R2) put(ctx context.Context, img Image, raw []byte) error {
	return s.send(ctx, http.MethodPut, img.Key, http.Header{"Content-Type": {img.Type}, "Cache-Control": {cacheControl}}, raw)
}

func (s *R2) send(ctx context.Context, method, key string, header http.Header, body []byte) error {
	// Atomic, because the hook may run in another goroutine.
	var connected atomic.Bool
	ctx = httptrace.WithClientTrace(ctx, &httptrace.ClientTrace{GotConn: func(httptrace.GotConnInfo) { connected.Store(true) }})
	r, err := http.NewRequestWithContext(ctx, method, s.endpoint+"/"+bucket+"/"+key, bytes.NewReader(body))
	if err != nil {
		return refused{errors.New("R2_ACCOUNT_ID does not make a valid address")}
	}
	maps.Copy(r.Header, header)
	s.sign(r, body, time.Now())
	res, err := s.client.Do(r)
	if err != nil {
		var full *url.Error
		if errors.As(err, &full) {
			err = full.Err // the address says nothing about what went wrong
		}
		// Errors about DNS and certificates name the host, which contains the account id.
		err = errors.New("reach R2: " + strings.ReplaceAll(err.Error(), s.AccountID, "<account>"))
		if !connected.Load() {
			return refused{err}
		}
		return err
	}
	defer res.Body.Close()
	if res.StatusCode == http.StatusOK || res.StatusCode == http.StatusNoContent {
		return nil
	}
	// Only the code: the rest of the answer can repeat the access key.
	var answer struct{ Code string }
	_ = xml.NewDecoder(io.LimitReader(res.Body, 4<<10)).Decode(&answer)
	err = fmt.Errorf("R2 refused to %s an image: %d %.50q", method, res.StatusCode, answer.Code)
	if res.StatusCode >= 400 && res.StatusCode < 500 {
		return refused{err}
	}
	return err
}

// sign adds an AWS Signature Version 4, which R2 expects with the region "auto". It works for requests
// without a query, whose path needs no escaping.
func (s *R2) sign(r *http.Request, body []byte, now time.Time) {
	at := now.UTC().Format("20060102T150405Z")
	sum := sha256.Sum256(body)
	hash := hex.EncodeToString(sum[:])
	r.Header.Set("X-Amz-Date", at)
	r.Header.Set("X-Amz-Content-Sha256", hash)

	headers := map[string]string{"host": r.URL.Host}
	for name := range r.Header {
		headers[strings.ToLower(name)] = r.Header.Get(name)
	}
	sorted := slices.Sorted(maps.Keys(headers))
	names := strings.Join(sorted, ";")
	lines := []string{r.Method, r.URL.Path, ""}
	for _, name := range sorted {
		lines = append(lines, name+":"+headers[name])
	}
	request := sha256.Sum256([]byte(strings.Join(append(lines, "", names, hash), "\n")))
	day := at[:8]
	scope := day + "/auto/s3/aws4_request"
	key := []byte("AWS4" + s.SecretAccessKey)
	for _, part := range []string{day, "auto", "s3", "aws4_request", "AWS4-HMAC-SHA256\n" + at + "\n" + scope + "\n" + hex.EncodeToString(request[:])} {
		mac := hmac.New(sha256.New, key)
		mac.Write([]byte(part))
		key = mac.Sum(nil)
	}
	r.Header.Set("Authorization", "AWS4-HMAC-SHA256 Credential="+s.AccessKeyID+"/"+scope+", SignedHeaders="+names+", Signature="+hex.EncodeToString(key))
}
