package preview

import (
	"bytes"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

func mediaMovie(codec string, seconds int) []byte {
	kind := "vide"
	if codec == "mp4a" || codec == "alac" {
		kind = "soun"
	}
	tkhd := mediaZero(84)
	mediaBE.PutUint32(tkhd[44:], 65536)
	mediaBE.PutUint16(tkhd[76:], 640)
	mediaBE.PutUint16(tkhd[80:], 360)
	timing := mediaJoin(mediaZero(12), mediaU32(1000), mediaU32(seconds*1000))
	tables := mediaBox("stbl", mediaBox("stsd", mediaZero(4), mediaU32(1), mediaBox(codec)), mediaBox("stts", mediaZero(4), mediaU32(1), mediaU32(seconds*25), mediaU32(40)))
	mdia := mediaBox("mdia", mediaBox("mdhd", timing), mediaBox("hdlr", mediaZero(8), []byte(kind)), mediaBox("minf", mediaBox("hdlr", mediaZero(8), []byte("url ")), tables))
	return mediaBox("moov", mediaBox("mvhd", timing), mediaBox("trak", mediaBox("tkhd", tkhd), mdia))
}

func TestMediaStrip(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("uses sh")
	}
	dir := t.TempDir()
	write := func(name string, b []byte) string {
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, b, 0700); err != nil {
			t.Fatal(err)
		}
		return path
	}
	png, strip := write("cover", mediaEncoded(t, "png", 32, 18)), write("row", mediaEncoded(t, "jpeg", 4270, 240))
	args := filepath.Join(dir, "args")
	run := func(id string, b []byte) Result {
		tool := write("ffmpeg", []byte(`#!/bin/sh
for last do :; done
case "$last" in *strip.jpg) echo "$*" > "`+args+`"; cp "`+strip+`" "$last";; *) cp "`+png+`" "$last";; esac`))
		return mediaMake(t, New(Options{Look: func(string) (string, error) { return tool, nil }}), mediaFixture(t, id, b))
	}
	o := run("mp4", mediaMovie("avc1", 20))
	if o.By != "ffmpeg" || len(o.Files[FileStrip]) == 0 {
		t.Fatalf("no strip: %+v", o.Note)
	}
	asked, _ := os.ReadFile(args)
	line := string(asked)
	// Options of ffmpeg count for the next input only, so the lock on the network has to be repeated.
	if strings.Count(line, "-protocol_whitelist file -ss") != StripFrames || !strings.Contains(line, "-ss 1.000 ") || !strings.Contains(line, "-ss 19.000 ") || strings.Contains(line, "-noaccurate_seek") {
		t.Fatal(line)
	}
	run("mp4", mediaMovie("avc1", 3600))
	if asked, _ = os.ReadFile(args); strings.Count(string(asked), "-noaccurate_seek") != StripFrames {
		t.Fatal("a long film must not be decoded for its strip")
	}
	write("row", mediaEncoded(t, "jpeg", 400, 100))
	if o = run("mp4", mediaMovie("avc1", 20)); o.Image == nil || o.Note != "" || len(o.Files) != 0 {
		t.Fatalf("a broken strip must leave the cover alone: %+v", o.Note)
	}
	write("row", mediaEncoded(t, "jpeg", 4270, 240))
	if o = run("mp4", mediaMovie("avc1", 0)); len(o.Files) != 0 {
		t.Fatal("a film without a length has no strip")
	}
}

func mediaElement(id string, data ...[]byte) []byte {
	body := mediaJoin(data...)
	return mediaJoin([]byte(id), []byte{128 + byte(len(body))}, body)
}

func mediaMatroska() []byte {
	info := mediaElement("\x15\x49\xa9\x66", mediaElement("\x44\x89", mediaU64(math.Float64bits(2000))))
	video := mediaElement("\xae", mediaElement("\x83", []byte{1}), mediaElement("\x86", []byte("V_AV1")), mediaElement("\x23\xe3\x83", mediaU32(40000000)), mediaElement("\xe0", mediaElement("\xb0", mediaU16(640)), mediaElement("\xba", mediaU16(360))))
	audio := mediaElement("\xae", mediaElement("\x83", []byte{2}), mediaElement("\x86", []byte("A_OPUS")))
	return mediaElement("\x18\x53\x80\x67", info, mediaElement("\x16\x54\xae\x6b", video, audio))
}

func mediaAVIFile() []byte {
	header := mediaRIFF("avih", mediaL32(40000), mediaZero(12), mediaL32(50), mediaZero(12), mediaL32(640), mediaL32(360))
	video := mediaRIFF("LIST", []byte("strl"), mediaRIFF("strh", []byte("vidsH264")))
	audio := mediaRIFF("LIST", []byte("strl"), mediaRIFF("strh", []byte("auds")), mediaRIFF("strf", []byte{85, 0}))
	return mediaRIFF("RIFF", []byte("AVI "), mediaRIFF("LIST", []byte("hdrl"), header, video, audio))
}

func TestMediaFilms(t *testing.T) {
	for _, id := range strings.Fields("mp4 mov 3gp avi mkv webm") {
		data, off, codec, audio := mediaMovie("hvc1", 2), 0, "HEVC", ""
		w, h := 360, 640
		switch id {
		case "avi":
			data, off, codec, audio = mediaAVIFile(), 4, "H.264", "MP3"
			w, h = h, w
		case "mkv", "webm":
			data, off, codec, audio = mediaMatroska(), 4, "AV1", "Opus"
			w, h = h, w
		}
		o := mediaCheck(t, id, data, off)
		if o.Width != w || o.Height != h || o.DurationMS != 2000 || o.Facts.FPS != 25 || o.Facts.VideoCodec != codec || o.Facts.AudioCodec != audio || o.Client != (id != "avi") || o.Note != NoteNeedsTool {
			t.Errorf("%s: %+v", id, o)
		}
	}
}

type mediaSparse struct {
	t    *testing.T
	tail []byte
}

func (f mediaSparse) ReadAt(p []byte, off int64) (int, error) {
	if off < 16 {
		return bytes.NewReader(mediaJoin(mediaU32(1), []byte("mdat"), mediaU64(6<<30))).ReadAt(p, off)
	}
	if off < 6<<30 {
		f.t.Fatalf("read inside mdat at %d", off)
	}
	return bytes.NewReader(f.tail).ReadAt(p, off-6<<30)
}

func TestMediaSparseMovie(t *testing.T) {
	tail := mediaMovie("apch", 12)
	var o Result
	mediaISO(mediaView{mediaSparse{t, tail}, 0, 6<<30 + int64(len(tail))}, &o, nil)
	if o.DurationMS != 12000 || o.Facts.VideoCodec != "ProRes" {
		t.Fatal(o)
	}
}

func TestMediaCR3Track(t *testing.T) {
	jpg := mediaEncoded(t, "jpeg", 8, 3)
	tables := mediaBox("stbl", mediaBox("co64", mediaZero(4), mediaU32(1), mediaU64(8)), mediaBox("stsz", mediaZero(8), mediaU32(1), mediaU32(len(jpg))))
	b := mediaJoin(mediaBox("mdat", jpg), mediaBox("moov", mediaBox("trak", mediaBox("mdia", mediaBox("minf", tables)))), mediaBox("PRVW", mediaZero(16), mediaEncoded(t, "jpeg", 1, 1)))
	if o := mediaMake(t, New(Options{NoTools: true}), mediaFixture(t, "cr3", b)); o.Image == nil || o.Image.Bounds().Dx() != 8 {
		t.Fatal(o)
	}
}

func TestMediaSound(t *testing.T) {
	comm := mediaJoin(mediaU16(1), mediaU32(88200), mediaU16(16), []byte{0x40, 0x0e, 0xac, 0x44}, mediaZero(6))
	aiff := mediaJoin([]byte("FORM"), mediaU32(30), []byte("AIFFCOMM"), mediaU32(18), comm)
	caf := mediaJoin([]byte("caff\x00\x01\x00\x00desc"), mediaU64(32), mediaU64(math.Float64bits(48000)), []byte("lpcm"), mediaZero(4), mediaU32(2), mediaU32(1), mediaZero(8), []byte("pakt"), mediaU64(24), mediaZero(8), mediaU64(96000), mediaZero(8))
	aac := bytes.Repeat([]byte{255, 241, 0x4c, 0x80, 1, 0x1f, 0xfc, 0}, 3)
	wma := mediaJoin(mediaZero(24), mediaL32(1), mediaZero(2), []byte{161, 220, 171, 140, 71, 169, 207, 17, 142, 228, 0, 192, 12, 32, 83, 101}, mediaLE.AppendUint64(nil, 88), mediaZero(40), mediaLE.AppendUint64(nil, 20000000), mediaZero(16))
	for id, tc := range map[string]struct {
		b     []byte
		off   int
		codec string
		ms    int64
	}{
		"aiff": {aiff, 4, "PCM", 2000}, "caf": {caf, 12, "PCM", 2000}, "aac": {aac, 3, "AAC", 64}, "alac": {mediaMovie("alac", 2), 0, "ALAC", 2000}, "m4a": {mediaMovie("mp4a", 2), 0, "AAC", 2000}, "weba": {mediaMatroska(), 4, "Opus", 2000}, "wma": {wma, 46, "WMA", 2000},
	} {
		o := mediaCheck(t, id, tc.b, tc.off)
		if o.DurationMS != tc.ms || o.Facts.AudioCodec != tc.codec {
			t.Errorf("%s: %+v", id, o)
		}
	}
}

func TestMediaTools(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("uses sh")
	}
	dir := t.TempDir()
	write := func(name string, b []byte) string {
		path := filepath.Join(dir, name)
		if err := os.WriteFile(path, b, 0700); err != nil {
			t.Fatal(err)
		}
		return path
	}
	png := write("pixel", mediaEncoded(t, "png", 2, 1))
	audio := write("sound", mediaJoin(mediaBox("ftyp", []byte("M4A ")), mediaMovie("mp4a", 1), mediaBox("mdat", []byte{1})))
	script := func(name, body string) string { return write(name, []byte("#!/bin/sh\nset -eu\n"+body+"\n")) }
	fake := script("ok", `for last do :; done
case "$1" in
 -t) cp "`+png+`" "$5/$(basename "$6").png";;
 -f) test "$2 $3 $4 $5 $6" = "m4af -d aac -b 192000"; cp "`+audio+`" "$last";;
 -s) cp "`+png+`" "$last";;
 -nostdin) case "$last" in
 *.m4a) cp "`+audio+`" "$last";;
 *) case "$*" in *"-ss 5.000"*|*"-ss 0.200"*) cp "`+png+`" "$last";; *) exit 2;; esac;;
 esac;;
esac`)
	var calls []string
	available := map[string]string{}
	opt := Options{Look: func(name string) (string, error) {
		calls = append(calls, name)
		if path := available[name]; path != "" {
			return path, nil
		}
		return "", exec.ErrNotFound
	}}
	run := func(id string, b []byte) Result { calls = nil; return mediaMake(t, New(opt), mediaFixture(t, id, b)) }
	available["qlmanage"] = fake
	if o := run("mov", mediaMovie("avc1", 2)); o.By != "quicklook" || strings.Join(calls, ",") != "ffmpeg,qlmanage" {
		t.Fatal(o, calls)
	}
	available["ffmpeg"] = fake
	for _, seconds := range []int{2, 70} {
		if o := run("mp4", mediaMovie("avc1", seconds)); o.By != "ffmpeg" || o.Client {
			t.Fatal(o)
		}
	}
	available["sips"] = fake
	if o := run("ai", []byte("%PDF-1.7")); o.By != "sips" {
		t.Fatal(o)
	}
	if o := run("eps", []byte("%!PS")); o.By != "quicklook" {
		t.Fatal(o)
	}
	if o := run("rw2", mediaTIFF(mediaTag{0x2e, 7, mediaEncoded(t, "jpeg", 6, 3)})); o.By != "sips" {
		t.Fatal(o)
	}
	// sips would enlarge a small picture to the limit.
	available["sips"] = script("fit", `case "$*" in *--resample*) exit 2;; esac
for last do :; done
cp "`+png+`" "$last"`)
	small := mediaBox("jp2h", mediaBox("ihdr", []byte{0, 0, 4, 0, 0, 0, 6, 0}))
	if o := run("jp2", small); o.By != "sips" || o.Width != 1536 {
		t.Fatal(o)
	}
	if o := run("jp2", mediaBox("jp2h", mediaBox("ihdr", []byte{0, 0, 16, 0, 0, 0, 24, 0}))); o.Image != nil {
		t.Fatal("a large picture must be scaled down by the tool")
	}
	for _, tool := range []string{"ffmpeg", "afconvert"} {
		available[tool] = fake
		if o := run("alac", mediaMovie("alac", 2)); len(o.Files[FilePlay]) == 0 || calls[len(calls)-1] != tool {
			t.Fatal(o, calls)
		}
	}
	if o := run("alac", mediaMovie("alac", 1801)); o.Note != NoteTooLarge || len(calls) != 0 {
		t.Fatal(o, calls)
	}
	oversize := script("huge", `for last do :; done
dd if=/dev/zero of="$last" bs=1 count=1 seek=67108864 2>/dev/null`)
	available["afconvert"], available["ffmpeg"] = oversize, oversize
	if o := run("alac", mediaMovie("alac", 1)); len(o.Files) > 0 || o.Note != NoteUnsupported {
		t.Fatal(o)
	}
	available["sips"] = script("empty", "exit 0")
	if o := run("jxl", nil); o.Note != NoteUnsupported {
		t.Fatal(o)
	}
	if o := run("tga", nil); o.Note != NoteDamaged {
		t.Fatal(o)
	}
	available["sips"] = script("slow", "sleep 10")
	opt.Timeout = 100 * time.Millisecond
	if o := run("jxl", nil); o.Note != NoteTimeout {
		t.Fatal(o)
	}
}
