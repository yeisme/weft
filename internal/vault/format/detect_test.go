package format

import (
	"archive/zip"
	"bytes"
	"encoding/binary"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestDetect(t *testing.T) {
	covered := map[string]bool{}
	check := func(name, data, want string) {
		t.Helper()
		if f := Detect(strings.NewReader(data), int64(len(data)), name); f.ID != want {
			t.Errorf("%s %.20q got %s want %s", name, data, f.ID, want)
		}
		covered[want] = true
	}
	for _, magic := range []string{"MZ", "\x7fELF", "\xfe\xed\xfa\xce", "\xcf\xfa\xed\xfe", "\xca\xfe\xba\xbe"} {
		check("a.png", magic+"\x00program", "other")
	}
	for id, h := range map[string]string{
		"jpeg": "\xff\xd8\xff\xe0", "png": "\x89PNG\r\n\x1a\n", "gif": "GIF89a", "bmp": "BM\x00\x00", "ico": "\x00\x00\x01\x00\x02",
		"jxl": "\xff\x0a", "jp2": "\x00\x00\x00\x0cjP  \r\n\x87\n", "icns": "icns", "exr": "v/1\x01", "hdr": "#?RADIANCE", "dds": "DDS ",
		"raf": "FUJIFILMCCD-RAW ", "rw2": "IIU\x00", "psd": "8BPS\x00\x01", "affinity": "\x00\xffK\x01", "indd": "\x06\x06\xed\xf5\xd8\x1d\x46\xe5",
		"mpeg": "\x00\x00\x01\xba", "flv": "FLV\x01", "flac": "fLaC", "ogg": "OggS", "caf": "caff", "midi": "MThd",
		"ttf": "\x00\x01\x00\x00", "otf": "OTTO", "woff": "wOFF", "woff2": "wOF2", "ttc": "ttcf", "glb": "glTF\x02", "ply": "ply\nformat ascii",
		"fbx": "Kaydara FBX Binary", "blend": "BLENDER", "rtf": "{\\rtf1", "7z": "7z\xbc\xaf\x27\x1c", "rar": "Rar!\x1a\x07", "gz": "\x1f\x8b",

		"webp": "RIFF0000WEBP", "avi": "RIFF0000AVI ", "wav": "RIFF0000WAVE", "aiff": "FORM0000AIFC",
		"tga": strings.Repeat("\x00", 18), "cr2": "II*\x00\x08\x00\x00\x00CR", "orf": "IIRO", "dng": "II*\x00\x08\x00\x00\x00\x01\x00\x12\xc6" + strings.Repeat("\x00", 10),
		"webm": "\x1aE\xdf\xa3webm", "weba": "\x1aE\xdf\xa3webm", "mkv": "\x1aE\xdf\xa3matroska", "mts": "G" + strings.Repeat("\x00", 187) + "G",
		"mp3": "\xff\xfb\x92", "aac": "\xff\xf1", "pdf": "%PDF-1.7", "ai": "%PDF-1.4", "eps": "%!PS", "3ds": "MM\x06\x00\x00\x00",
		"stl": strings.Repeat("\x00", 84), "tar": strings.Repeat("\x00", 257) + "ustar",
	} {
		switch id {
		case "gif", "icns", "dds", "raf", "flac", "ogg", "caf", "midi", "otf", "woff", "woff2", "ttc", "fbx", "blend", "webp", "avi", "wav", "aiff", "orf":
			h += "\x00"
		}
		check("x"+byID[id].Exts[0], h, id)
	}
	for _, id := range []string{"nef", "arw", "pef", "srw", "tiff"} {
		check("x."+id, "II*\x00\x08\x00\x00\x00", id)
	}
	for _, id := range []string{"wma", "wmv"} {
		check("x."+id, "\x30\x26\xb2\x75\x8e\x66\xcf\x11", id)
	}
	for _, id := range []string{"xls", "ppt", "doc"} {
		check("x."+id, "\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1", id)
	}
	for _, id := range []string{"txt", "md", "json", "svg", "obj", "gltf", "fbx", "html", "mhtml", "csv", "tsv", "code"} {
		check("x"+byID[id].Exts[0], "hello", id)
	}
	for brand, id := range map[string]string{"isom": "mp4", "mif1": "heic", "heix": "heic", "msf1": "heic", "heic": "heic", "hevc": "heic", "avif": "avif", "avis": "avif", "crx ": "cr3", "qt  ": "mov", "M4A ": "m4a", "M4B ": "m4a", "3gp5": "3gp"} {
		check("a.mp4", "\x00\x00\x00\x18ftypisom0000"+brand, id)
	}
	for id, names := range map[string][]string{
		"zip": {}, "docx": {"[Content_Types].xml", "word/a"}, "xlsx": {"xl/a", "[Content_Types].xml"}, "pptx": {"[Content_Types].xml", "ppt/a"},
		"pages": {"Index/Document.iwa"}, "key": {"Index/Document.iwa"}, "numbers": {"Index/Document.iwa"}, "fig": {"canvas.fig"}, "sketch": {"document.json", "pages/a"}, "procreate": {"Document.archive", "QuickLook/a"}, "usdz": {"scene.usdc"},
		"odt": {"mimetype"}, "ods": {"mimetype"}, "odp": {"mimetype"}, "epub": {"mimetype"}, "kra": {"mimetype"}, "xd": {"mimetype"},
	} {
		check("a."+id, archiveHead(t, names, 0, id), id)
	}
	check("a.fig", archiveHead(t, []string{"canvas.fig"}, 99999, ""), "zip")
	check("a.jpg", "\x89PNG\r\n\x1a\n", "png")
	for _, h := range []string{"BMW 2002 color notes", "OTTO e mezzo", "MZ Wallace bag", "ID3 tags explained", "G" + strings.Repeat(" ", 187) + "G", "\xff\xfea\x00", "\xfe\xff\x00a"} {
		check("a.txt", h, "txt")
	}
	check("a.csv", "\xff\xfea\x00", "csv")
	for _, step := range []int{188, 192} {
		b := make([]byte, step*3)
		b[step-188], b[step-188+step] = 'G', 'G'
		check("a.mts", string(b), "other")
		b[step-188+2*step] = 'G'
		check("a.mts", string(b), "mts")
	}
	check("a.psd", "hello", "txt")
	check("a.tga", "\x00\x00\x02"+strings.Repeat("\x00", 13)+"\x18\x00", "tga")
	box := func(kind, body string) string {
		return string(binary.BigEndian.AppendUint32(nil, uint32(len(body)+8))) + kind + body
	}
	header := box("ftyp", "M4A 0000")
	track := box("stsd", strings.Repeat("\x00", 8)+box("alac", ""))
	for _, parent := range []string{"stbl", "minf", "mdia", "trak", "moov"} {
		track = box(parent, track)
	}
	check("a.m4a", header+box("mdat", strings.Repeat("a", 70000))+track, "alac")
	check("a.m4a", header+box("mdat", "alac"), "m4a")
	check("x.arw", "II*\x00\x08\x00\x00\x00\x01\x00\x0f\x01\x02\x00\x06\x00\x00\x00\x16\x00\x00\x00NIKON\x00", "nef")
	check("a.webm", "\x1aE\xdf\xa3\x42\x82\x88matroskawebm", "mkv")
	check("x.stl", strings.Repeat("\x00", 85), "other")
	for h, id := range map[string]string{"#!/bin/sh": "code", "<svg/>": "svg", "<html>": "html", "<!doctype html>": "html", "[1]": "json", "x\x00": "other"} {
		check("", h, id)
	}
	for _, f := range All() {
		if !covered[f.ID] {
			t.Error("missing", f.ID)
		}
	}
	for _, h := range []string{"PK\x03\x04", "II*\x00", "RIFF0000WEBP", "FORM0000AIFC", "\x1aE\xdf\xa3webm", "\x00\x00\x00\x10ftypisom", "\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1", archiveHead(t, []string{"mimetype"}, 0, "ods")} {
		for i := range len(h) {
			if Detect(strings.NewReader(h[:i]), int64(i), "").ID == "" {
				t.Fatal(i)
			}
		}
	}
}

func archiveHead(t *testing.T, names []string, n int, id string) string {
	var b bytes.Buffer
	w := zip.NewWriter(&b)
	for range n {
		if _, err := w.CreateHeader(&zip.FileHeader{Name: "a/"}); err != nil {
			t.Fatal(err)
		}
	}
	for _, name := range names {
		f, err := w.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if name == "mimetype" {
			_, _ = f.Write([]byte(byID[id].MIME))
		}
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	return b.String()
}

func TestSamples(t *testing.T) {
	dir := os.Getenv("WEFT_TEST_SAMPLES")
	if dir == "" {
		t.Skip()
	}
	files, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	for _, file := range files {
		name := file.Name()
		hint, _ := ForName(name)
		want := hint.ID
		switch name {
		// These TIFF fixtures carry DNGVersion regardless of their names.
		case "shot.arw", "shot.nef":
			want = "dng"
		case "tone-alac.m4a":
			want = "alac"
		case "run.command":
			want = "code"
		case "png-named.jpg":
			want = "png"
		case "broken.docx":
			// No central directory survives to identify the ZIP contents.
			want = "zip"
		case "program.png", "suzanne.bin", "mystery.xyz":
			want = "other"
		}
		f, err := os.Open(filepath.Join(dir, name))
		if err != nil {
			t.Fatal(err)
		}
		info, _ := f.Stat()
		got := Detect(f, info.Size(), name)
		f.Close()
		if got.ID != want {
			t.Errorf("%s got %s want %s", name, got.ID, want)
		}
	}
	t.Log(len(files), "samples")
}

func TestZipMimetypeInflationLimit(t *testing.T) {
	var buf bytes.Buffer
	w := zip.NewWriter(&buf)
	file, err := w.Create("mimetype")
	if err != nil {
		t.Fatal(err)
	}
	block := make([]byte, 65536)
	for range 256 {
		if _, err = file.Write(block); err != nil {
			t.Fatal(err)
		}
	}
	if err = w.Close(); err != nil {
		t.Fatal(err)
	}
	if got := Detect(bytes.NewReader(buf.Bytes()), int64(buf.Len()), "large.docx"); got.ID != "zip" {
		t.Fatal(got)
	}
}
