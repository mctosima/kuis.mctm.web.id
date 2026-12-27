package images

import (
	"bytes"
	"context"
	"encoding/hex"
	"errors"
	"image"
	"image/gif"
	"image/jpeg"
	"image/png"
	"io"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"
	"time"
)

func picture(t *testing.T, format string, w, h int) []byte {
	t.Helper()
	var b bytes.Buffer
	img := image.NewGray(image.Rect(0, 0, w, h))
	var err error
	switch format {
	case "png":
		err = png.Encode(&b, img)
	case "jpeg":
		err = jpeg.Encode(&b, img, nil)
	case "gif":
		err = gif.Encode(&b, img, nil) // also makes image.DecodeConfig know GIF here
	}
	if err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

func TestCheck(t *testing.T) {
	small := picture(t, "png", 3, 2)
	noWidth := bytes.Clone(small)
	copy(noWidth[16:20], "\x00\x00\x00\x00")
	exact := append(bytes.Clone(small), make([]byte, Max.Bytes-len(small))...)
	for name, c := range map[string]struct {
		raw    []byte
		err    error
		ending string
	}{
		"png":             {small, nil, ".png"},
		"jpeg":            {picture(t, "jpeg", 3, 2), nil, ".jpg"},
		"largest side":    {picture(t, "png", Max.Side, 1), nil, ".png"},
		"too wide":        {picture(t, "png", Max.Side+1, 1), ErrDimensions, ""},
		"too high":        {picture(t, "jpeg", 1, Max.Side+1), ErrDimensions, ""},
		"most bytes":      {exact, nil, ".png"},
		"too many bytes":  {append(exact, 0), ErrTooLarge, ""},
		"gif":             {picture(t, "gif", 3, 2), ErrType, ""},
		"svg":             {[]byte(`<svg xmlns="http://www.w3.org/2000/svg"/>`), ErrType, ""},
		"only the start":  {small[:12], ErrType, ""},
		"damaged":         {noWidth, ErrType, ""},
		"nothing":         {nil, ErrType, ""},
		"webp":            {[]byte("RIFF\x24\x00\x00\x00WEBPVP8 "), ErrType, ""},
		"html with a png": {append([]byte("<html>"), small...), ErrType, ""},
	} {
		img, err := Check(c.raw)
		if err != c.err {
			t.Errorf("%s: %v, want %v", name, err, c.err)
		}
		if err == nil && (!regexp.MustCompile(`^[a-z2-7]{26}\`+c.ending+`$`).MatchString(img.Key) || img.Bytes != len(c.raw)) {
			t.Errorf("%s: %+v", name, img)
		}
	}
	a, _ := Check(small)
	b, _ := Check(small)
	if a.Key == b.Key || a.Type != "image/png" || a.Width != 3 || a.Height != 2 {
		t.Errorf("%+v, then %+v", a, b)
	}
}

func TestMemoryIsLimited(t *testing.T) {
	m := NewMemory()
	for range MaxPerHost {
		img, _ := Check(picturePNG)
		if err := m.Add(t.Context(), 1, img, picturePNG); err != nil {
			t.Fatal(err)
		}
	}
	if err := m.Add(t.Context(), 1, Image{Bytes: 1}, nil); err != ErrHostFull {
		t.Error(err)
	}
	if err := m.Add(t.Context(), 2, Image{Bytes: maxMemory}, nil); err != ErrStorageFull {
		t.Error(err)
	}
	if err := MayAdd(0, MaxTotal-5, Image{Bytes: 5}); err != nil {
		t.Error(err)
	}
	if err := MayAdd(0, MaxTotal-5, Image{Bytes: 6}); err != ErrStorageFull {
		t.Error(err)
	}
}

// picturePNG is the smallest PNG, 1 by 1.
var picturePNG, _ = hex.DecodeString("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000001e221bc330000000049454e44ae426082")

// The expected signature was made with botocore 1.45.8 (S3SigV4Auth), Amazon's own Python library.
func TestSignature(t *testing.T) {
	s := &R2{Config: Config{AccessKeyID: "test-key-id", SecretAccessKey: "test-secret"}}
	r := httptest.NewRequest("PUT", "https://account.r2.cloudflarestorage.com/kuis-media/abc123.png", nil)
	r.Header.Set("Content-Type", "image/png")
	r.Header.Set("Cache-Control", "public, max-age=31536000, immutable")
	s.sign(r, []byte("picture"), time.Date(2026, 12, 27, 10, 4, 5, 0, time.FixedZone("WIB", 7*3600)))
	const want = "AWS4-HMAC-SHA256 Credential=test-key-id/20261227/auto/s3/aws4_request, " +
		"SignedHeaders=cache-control;content-type;host;x-amz-content-sha256;x-amz-date, " +
		"Signature=9aead435cf570b1884c7e9f3a127f7e1b38c6a7d98f9d6791ee90e692d058d63"
	if got := r.Header.Get("Authorization"); got != want {
		t.Errorf("got  %s\nwant %s", got, want)
	}
}

// diary writes down what happens to the rows.
type diary struct {
	steps         []string
	full, unsaved error
}

func (d *diary) ReserveImage(context.Context, int64, Image) error {
	d.steps = append(d.steps, "reserve")
	return d.full
}
func (d *diary) ImageStored(context.Context, string) error {
	d.steps = append(d.steps, "stored")
	return d.unsaved
}
func (d *diary) ForgetImage(context.Context, string) error {
	d.steps = append(d.steps, "forget")
	return nil
}

func TestR2(t *testing.T) {
	img, err := Check(picturePNG)
	if err != nil {
		t.Fatal(err)
	}
	lost := errors.New("the database is gone")
	for name, c := range map[string]struct {
		answer func(w http.ResponseWriter)
		diary  diary
		steps  string // in the index, and "put" for the request
		says   string // the error; empty is none
	}{
		"stored":  {func(http.ResponseWriter) {}, diary{}, "reserve put stored", ""},
		"full":    {nil, diary{full: ErrHostFull}, "reserve", ErrHostFull.Error()},
		"unsaved": {func(http.ResponseWriter) {}, diary{unsaved: lost}, "reserve put stored", lost.Error()},
		"wrong keys": {func(w http.ResponseWriter) {
			w.WriteHeader(403)
			_, _ = io.WriteString(w, `<?xml version="1.0"?><Error><Code>SignatureDoesNotMatch</Code><AWSAccessKeyId>my-key-id</AWSAccessKeyId></Error>`)
		}, diary{}, "reserve put forget", `403 "SignatureDoesNotMatch"`},
		// The image may be there, so its row must stay.
		"broken R2":   {func(w http.ResponseWriter) { w.WriteHeader(500) }, diary{}, "reserve put", "500"},
		"lost answer": {func(http.ResponseWriter) { panic(http.ErrAbortHandler) }, diary{}, "reserve put", "EOF"},
		"slow R2":     {func(http.ResponseWriter) { time.Sleep(300 * time.Millisecond) }, diary{}, "reserve put", "deadline exceeded"},
		"redirect": {func(w http.ResponseWriter) {
			w.Header().Set("Location", "/elsewhere")
			w.WriteHeader(307)
		}, diary{}, "reserve put", "307"},
	} {
		t.Run(name, func(t *testing.T) {
			d := &c.diary
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				d.steps = append(d.steps, "put")
				body, _ := io.ReadAll(r.Body)
				if r.Method != "PUT" || r.URL.Path != "/kuis-media/"+img.Key || !bytes.Equal(body, picturePNG) ||
					r.Header.Get("Content-Type") != "image/png" || r.Header.Get("Cache-Control") != cacheControl || r.Header.Get("Authorization") == "" {
					t.Errorf("%s %s %v", r.Method, r.URL, r.Header)
				}
				c.answer(w)
			}))
			defer srv.Close()
			s, err := NewR2(Config{"account", "my-key-id", "my-secret", "https://media.test/"}, d)
			if err != nil {
				t.Fatal(err)
			}
			s.endpoint = srv.URL
			if name == "slow R2" {
				s.client.Timeout = 100 * time.Millisecond
			}
			err = s.Add(t.Context(), 1, img, picturePNG)
			srv.Close() // waits for the request, which writes in the diary too
			if got := strings.Join(d.steps, " "); got != c.steps {
				t.Errorf("%s, want %s", got, c.steps)
			}
			if (err != nil) != (c.says != "") || err != nil && !strings.Contains(err.Error(), c.says) {
				t.Errorf("error %v, want %q", err, c.says)
			}
			if err != nil && (strings.Contains(err.Error(), "my-") || strings.Contains(err.Error(), img.Key)) {
				t.Errorf("the log would show a key: %v", err)
			}
			if got := s.URL(img.Key); got != "https://media.test/"+img.Key {
				t.Error(got)
			}
		})
	}
}
