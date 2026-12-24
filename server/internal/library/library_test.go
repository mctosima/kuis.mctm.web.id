package library_test

import (
	"strings"
	"testing"

	"kuis/internal/library"
	"kuis/internal/library/librarytest"
)

func TestMemory(t *testing.T) { librarytest.Run(t, library.NewMemory(), 1, 2) }

func TestCleanTitle(t *testing.T) {
	long := strings.Repeat("é", library.MaxTitle)
	for in, want := range map[string]string{
		"  Dasar \n Algoritma\u200b ": "Dasar Algoritma", long: long, long + "x": "", " \t": "", "\u200b": "", "a\x00b": "ab",
	} {
		if got, err := library.CleanTitle(in); got != want || (err == nil) != (want != "") {
			t.Errorf("%q: %q, %v", in, got, err)
		}
	}
}
