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
	"log"
	"net"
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
	r = httptest.NewRequest("DELETE", "https://account.r2.cloudflarestorage.com/kuis-media/abc123.png", nil)
	s.sign(r, nil, time.Date(2026, 12, 27, 3, 4, 5, 0, time.UTC))
	const wantDelete = "AWS4-HMAC-SHA256 Credential=test-key-id/20261227/auto/s3/aws4_request, " +
		"SignedHeaders=host;x-amz-content-sha256;x-amz-date, " +
		"Signature=6ec7f2900e6fc9d873ec5e574baf50e31fe86b505d3178e2144c032b15f8a35a"
	if got := r.Header.Get("Authorization"); got != wantDelete {
		t.Errorf("got  %s\nwant %s", got, wantDelete)
	}
}

// diary writes down what happens to the rows.
type diary struct {
	steps         []string
	full, unsaved error
	unused        []string
}

func (d *diary) ReserveImage(context.Context, int64, Image) error {
	d.steps = append(d.steps, "reserve")
	return d.full
}
func (d *diary) ImageStored(ctx context.Context, _ string) error {
	d.steps = append(d.steps, "stored")
	return errors.Join(d.unsaved, ctx.Err())
}
func (d *diary) ForgetImage(ctx context.Context, _ string) error {
	d.steps = append(d.steps, "forget")
	return ctx.Err()
}
func (d *diary) UnusedImages(context.Context) ([]string, error) { return d.unused, d.unsaved }

// A row goes only after its file, so a file that is still in the bucket is never forgotten.
func TestCleanUp(t *testing.T) {
	for name, c := range map[string]struct {
		unsaved error
		steps   string
		deleted int
		says    string
	}{
		"both deleted": {nil, "a.png forget b.png forget", 2, ""},
		"R2 fails":     {nil, "a.png forget b.png", 1, "503"},
		"no database":  {errors.New("the database is gone"), "", 0, "the database is gone"},
	} {
		d := &diary{unused: []string{"a.png", "b.png"}, unsaved: c.unsaved}
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			key := strings.TrimPrefix(r.URL.Path, "/kuis-media/")
			d.steps = append(d.steps, key)
			if r.Method != "DELETE" || r.ContentLength != 0 || r.Header.Get("Authorization") == "" {
				t.Errorf("%s %s %v", r.Method, r.URL, r.Header)
			}
			if c.says != "" && key == "b.png" {
				w.WriteHeader(503)
				return
			}
			w.WriteHeader(204)
		}))
		s := &R2{Config{AccountID: "my-account"}, d, srv.URL, srv.Client()}
		n, err := s.CleanUp(t.Context())
		srv.Close()
		if got := strings.Join(d.steps, " "); n != c.deleted || got != c.steps {
			t.Errorf("%s: %d deleted, %s; want %d, %s", name, n, got, c.deleted, c.steps)
		}
		if (err != nil) != (c.says != "") || err != nil && !strings.Contains(err.Error(), c.says) {
			t.Errorf("%s: error %v, want %q", name, err, c.says)
		}
	}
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

// Without a connection the image is certainly not in the bucket, so its row must not stay.
func TestR2CannotBeReached(t *testing.T) {
	srv := httptest.NewUnstartedServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { t.Error("a request arrived") }))
	srv.Config.ErrorLog = log.New(io.Discard, "", 0)
	srv.StartTLS()
	defer srv.Close()
	closed := httptest.NewServer(nil)
	closed.Close()
	trusted := srv.Client().Transport.(*http.Transport).TLSClientConfig
	for name, c := range map[string]struct {
		dial func(ctx context.Context, network, address string) (net.Conn, error)
		says string
	}{
		"refused": {func(ctx context.Context, network, _ string) (net.Conn, error) {
			return new(net.Dialer).DialContext(ctx, network, closed.Listener.Addr().String())
		}, "connection refused"},
		"no DNS": {func(_ context.Context, _, address string) (net.Conn, error) {
			host, _, _ := net.SplitHostPort(address)
			return nil, &net.OpError{Op: "dial", Net: "tcp", Err: &net.DNSError{Err: "no such host", Name: host, IsNotFound: true}}
		}, "no such host"},
		"wrong certificate": {func(ctx context.Context, network, _ string) (net.Conn, error) {
			return new(net.Dialer).DialContext(ctx, network, srv.Listener.Addr().String())
		}, "certificate is valid for"},
		"no answer": {func(ctx context.Context, _, _ string) (net.Conn, error) {
			<-ctx.Done()
			return nil, ctx.Err()
		}, "deadline exceeded"},
	} {
		t.Run(name, func(t *testing.T) {
			d := &diary{}
			s, err := NewR2(Config{"my-account", "my-key-id", "my-secret", "https://media.test"}, d)
			if err != nil {
				t.Fatal(err)
			}
			s.client.Transport = &http.Transport{DialContext: c.dial, TLSClientConfig: trusted.Clone()}
			if name == "no answer" {
				s.client.Timeout = 100 * time.Millisecond
			}
			err = s.Add(t.Context(), 1, Image{Key: "abc.png", Type: "image/png"}, picturePNG)
			if got := strings.Join(d.steps, " "); got != "reserve forget" {
				t.Errorf("%s, want reserve forget", got)
			}
			if err == nil || !strings.Contains(err.Error(), c.says) || strings.Contains(err.Error(), "my-") {
				t.Errorf("error %v, want %q without the account", err, c.says)
			}
		})
	}
}

// R2 speaks HTTP/2, where Go reports the connection in another place.
func TestR2LosesTheAnswerOverHTTP2(t *testing.T) {
	d := &diary{}
	srv := httptest.NewUnstartedServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		if r.ProtoMajor != 2 {
			t.Error(r.Proto)
		}
		panic(http.ErrAbortHandler)
	}))
	srv.EnableHTTP2 = true
	srv.StartTLS()
	defer srv.Close()
	s := &R2{Config{AccountID: "my-account"}, d, srv.URL, srv.Client()}
	err := s.Add(t.Context(), 1, Image{Key: "abc.png", Type: "image/png"}, picturePNG)
	if got := strings.Join(d.steps, " "); err == nil || got != "reserve" {
		t.Errorf("%s, %v", got, err)
	}
}

// late lets the time of the caller run out as soon as R2 has answered.
type late struct{ timeUp func() }

func (l late) RoundTrip(r *http.Request) (*http.Response, error) {
	defer l.timeUp()
	return http.DefaultTransport.RoundTrip(r)
}

func TestResultIsWrittenAfterTheTimeIsUp(t *testing.T) {
	for status, c := range map[int]struct{ steps, says string }{
		200: {"reserve stored", ""},
		403: {"reserve forget", "403"},
	} {
		d := &diary{}
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(status) }))
		ctx, cancel := context.WithCancel(t.Context())
		s := &R2{Config{AccountID: "my-account"}, d, srv.URL, &http.Client{Transport: late{cancel}}}
		err := s.Add(ctx, 1, Image{Key: "abc.png", Type: "image/png"}, picturePNG)
		srv.Close()
		if got := strings.Join(d.steps, " "); got != c.steps || ctx.Err() == nil {
			t.Errorf("%d: %s, want %s", status, got, c.steps)
		}
		if (err != nil) != (c.says != "") || err != nil && (!strings.Contains(err.Error(), c.says) || errors.Is(err, context.Canceled)) {
			t.Errorf("%d: %v", status, err)
		}
	}
}
