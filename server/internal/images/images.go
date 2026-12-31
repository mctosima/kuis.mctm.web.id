// Package images checks and stores the images that hosts add to questions.
package images

import (
	"bytes"
	"context"
	"crypto/rand"
	"errors"
	"image"
	_ "image/jpeg" // for image.DecodeConfig
	_ "image/png"
	"strings"
)

// Limits protect the server and the phones. They are server configuration, not host settings.
type Limits struct {
	Bytes int `json:"bytes"` // of one image
	Side  int `json:"side"`  // the longest side, in pixels
}

var Max = Limits{Bytes: 500_000, Side: 1600}

const (
	MaxPerHost = 1000
	// MaxTotal keeps the bucket inside the free tier, which other projects share: docs/06-technical.md.
	MaxTotal = 2_000_000_000 // bytes, of all hosts together
)

var (
	ErrType        = errors.New("not a JPEG or PNG image")
	ErrTooLarge    = errors.New("the image has too many bytes")
	ErrDimensions  = errors.New("the image has too many pixels")
	ErrHostFull    = errors.New("this host has too many images")
	ErrStorageFull = errors.New("the storage for images is full")
)

// Image describes a stored image. An image never changes: another picture gets another key.
type Image struct {
	Key    string
	Type   string // for Content-Type
	Bytes  int
	Width  int
	Height int
}

// cacheControl may be this long because an image never changes.
const cacheControl = "public, max-age=31536000, immutable"

// Store keeps images where phones can load them.
type Store interface {
	// Add stores an image that passed Check. Without an error it can be used at once. It returns
	// ErrHostFull or ErrStorageFull when a limit is reached. Host 0 is for when login is off.
	Add(ctx context.Context, host int64, img Image, raw []byte) error
	// URL is the public address of an image.
	URL(key string) string
}

// Owners knows whose images are stored, also while images are off.
type Owners interface {
	// OwnImages returns those of the keys that a question of this host may use. For a while after it, none of them is deleted.
	OwnImages(ctx context.Context, host int64, keys []string) ([]string, error)
}

// Check looks only at the bytes, never at what the browser says about them, and gives the image a new key. It reads
// only the start of the file: decoding all of it would take many times its size in memory.
//
// The key is random (at least 128 bits), because an address that can be guessed or that says where it belongs would
// show players the image of a coming question.
func Check(raw []byte) (Image, error) {
	if len(raw) > Max.Bytes {
		return Image{}, ErrTooLarge
	}
	cfg, format, err := image.DecodeConfig(bytes.NewReader(raw))
	if err != nil || cfg.Width < 1 || cfg.Height < 1 {
		return Image{}, ErrType
	}
	img := Image{Bytes: len(raw), Width: cfg.Width, Height: cfg.Height}
	var ending string
	switch format {
	case "jpeg":
		img.Type, ending = "image/jpeg", ".jpg"
	case "png":
		img.Type, ending = "image/png", ".png"
	default:
		return Image{}, ErrType
	}
	if max(cfg.Width, cfg.Height) > Max.Side {
		return Image{}, ErrDimensions
	}
	img.Key = strings.ToLower(rand.Text()) + ending
	return img, nil
}

// MayAdd checks the limits against what is stored already.
func MayAdd(ofHost int, total int64, img Image) error {
	switch {
	case ofHost >= MaxPerHost:
		return ErrHostFull
	case total+int64(img.Bytes) > MaxTotal:
		return ErrStorageFull
	}
	return nil
}
