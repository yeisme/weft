package preview

import (
	"context"
	"image"
	"testing"

	"github.com/yeisme/weft/internal/vault/format"
)

func TestMakeKeepsGoingUntilSomethingDraws(t *testing.T) {
	id := "test-format"
	drew := 0
	mediaPlans[id] = []step{
		func(_ context.Context, _ *Maker, _ Source, out *Result) error {
			out.Facts.Pages, out.Text, out.Note, out.Client = 3, "words", NoteNeedsTool, true
			return nil
		},
		func(context.Context, *Maker, Source, *Result) error { panic("damaged") },
		func(_ context.Context, _ *Maker, _ Source, out *Result) error {
			drew++
			out.Image, out.By = image.NewRGBA(image.Rect(0, 0, 2, 2)), "native"
			return nil
		},
		func(context.Context, *Maker, Source, *Result) error { drew++; return nil },
	}
	defer delete(mediaPlans, id)
	got, err := New(Options{}).Make(context.Background(), Source{Format: format.Format{ID: id}})
	if err != nil || got.Image == nil || got.Facts.Pages != 3 || got.Text != "words" || drew != 1 {
		t.Fatalf("got %+v, drew %d, err %v", got, drew, err)
	}
	if got.Note != "" || got.Client {
		t.Fatalf("a drawn file still says why it was not: %+v", got)
	}
}

func TestMakeSaysWhyThereIsNoPicture(t *testing.T) {
	got, err := New(Options{}).Make(context.Background(), Source{Format: format.Unknown})
	if err != nil || got.Image != nil || got.Note != NoteUnsupported {
		t.Fatalf("got %+v, err %v", got, err)
	}
}

func TestClipUTF8(t *testing.T) {
	if got := clipUTF8("灵感ab", 4); got != "灵" {
		t.Fatalf("got %q", got)
	}
	if got := clipUTF8("ab", 9); got != "ab" {
		t.Fatalf("got %q", got)
	}
}
