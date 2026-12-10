package analyze

import (
	"bytes"
	"encoding/binary"
	"image"
	"image/color"
	"image/png"
	"math"
	"testing"
)

func makeTestPNG(c color.NRGBA) []byte {
	img := image.NewNRGBA(image.Rect(0, 0, 16, 16))
	for y := 0; y < 16; y++ {
		for x := 0; x < 16; x++ {
			img.SetNRGBA(x, y, c)
		}
	}
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes()
}

func makeTestWAV(sampleRate, bitDepth, channels, frames int, title, artist string) []byte {
	bytesPerSample := bitDepth / 8
	dataSize := frames * channels * bytesPerSample
	var infoBuf bytes.Buffer
	infoBuf.WriteString("INFO")
	writeSub := func(id, val string) {
		b := append([]byte(val), 0)
		infoBuf.WriteString(id)
		_ = binary.Write(&infoBuf, binary.LittleEndian, uint32(len(b)))
		infoBuf.Write(b)
		if len(b)%2 == 1 {
			infoBuf.WriteByte(0)
		}
	}
	if title != "" {
		writeSub("INAM", title)
	}
	if artist != "" {
		writeSub("IART", artist)
	}
	infoBytes := infoBuf.Bytes()

	var out bytes.Buffer
	out.WriteString("RIFF")
	totalSize := 4 + 24 + 8 + len(infoBytes) + 8 + dataSize
	_ = binary.Write(&out, binary.LittleEndian, uint32(totalSize))
	out.WriteString("WAVE")

	out.WriteString("fmt ")
	_ = binary.Write(&out, binary.LittleEndian, uint32(16))
	_ = binary.Write(&out, binary.LittleEndian, uint16(1))
	_ = binary.Write(&out, binary.LittleEndian, uint16(channels))
	_ = binary.Write(&out, binary.LittleEndian, uint32(sampleRate))
	_ = binary.Write(&out, binary.LittleEndian, uint32(sampleRate*channels*bytesPerSample))
	_ = binary.Write(&out, binary.LittleEndian, uint16(channels*bytesPerSample))
	_ = binary.Write(&out, binary.LittleEndian, uint16(bitDepth))

	out.WriteString("LIST")
	_ = binary.Write(&out, binary.LittleEndian, uint32(len(infoBytes)))
	out.Write(infoBytes)

	out.WriteString("data")
	_ = binary.Write(&out, binary.LittleEndian, uint32(dataSize))
	for i := 0; i < frames; i++ {
		amp := math.Sin(2 * math.Pi * 440 * float64(i) / float64(sampleRate))
		if i > frames/2 {
			amp *= 0.25
		}
		for ch := 0; ch < channels; ch++ {
			if bitDepth == 16 {
				v := int16(amp * 30000)
				_ = binary.Write(&out, binary.LittleEndian, v)
			} else if bitDepth == 24 {
				v := int32(amp * 8000000)
				out.WriteByte(byte(v))
				out.WriteByte(byte(v >> 8))
				out.WriteByte(byte(v >> 16))
			}
		}
	}
	return out.Bytes()
}

func TestAnalyzeWAV_HiResAndWaveform(t *testing.T) {
	wav := makeTestWAV(48000, 24, 2, 48000, "Warm Rhodes", "Weft Collective")
	res := AnalyzeAudio(wav, "audio/wav", "rhodes.wav")
	if res.Codec != "pcm" {
		t.Fatalf("codec = %q, want pcm", res.Codec)
	}
	if res.SampleRate != 48000 || res.BitDepth != 24 || res.Channels != 2 {
		t.Fatalf("unexpected format: sr=%d bd=%d ch=%d", res.SampleRate, res.BitDepth, res.Channels)
	}
	if !res.IsHiRes {
		t.Fatalf("expected IsHiRes=true for 48kHz/24-bit")
	}
	if res.DurationMS != 1000 {
		t.Fatalf("duration_ms = %d, want 1000", res.DurationMS)
	}
	if res.Title != "Warm Rhodes" || res.Artist != "Weft Collective" {
		t.Fatalf("unexpected tags: %+v", res)
	}
	if len(res.WaveformPeaks) != 48 {
		t.Fatalf("waveform len = %d, want 48", len(res.WaveformPeaks))
	}
	for i, p := range res.WaveformPeaks {
		if p < 0.08 || p > 1.0 {
			t.Fatalf("peak[%d] = %v out of [0.08, 1.0]", i, p)
		}
	}
	if res.WaveformPeaks[5] <= res.WaveformPeaks[40] {
		t.Fatalf("expected first half louder than second half: %v vs %v", res.WaveformPeaks[5], res.WaveformPeaks[40])
	}
}

func TestAnalyzeFLAC_TagsAndCover(t *testing.T) {
	pngBytes := makeTestPNG(color.NRGBA{R: 210, G: 120, B: 60, A: 255})
	var buf bytes.Buffer
	buf.WriteString("fLaC")

	// STREAMINFO (type 0, 34 bytes)
	var si [34]byte
	sr := 96000
	ch := 2
	bps := 24
	totalSamples := uint64(192000) // 2s
	si[10] = byte(sr >> 12)
	si[11] = byte(sr >> 4)
	si[12] = byte((sr&0x0f)<<4) | byte(((ch-1)&0x07)<<1) | byte(((bps-1)>>4)&0x01)
	si[13] = byte(((bps-1)&0x0f)<<4) | byte((totalSamples>>32)&0x0f)
	si[14] = byte(totalSamples >> 24)
	si[15] = byte(totalSamples >> 16)
	si[16] = byte(totalSamples >> 8)
	si[17] = byte(totalSamples)
	buf.WriteByte(0x00)
	buf.Write([]byte{0, 0, 34})
	buf.Write(si[:])

	// VORBIS_COMMENT (type 4)
	var vc bytes.Buffer
	_ = binary.Write(&vc, binary.LittleEndian, uint32(4))
	vc.WriteString("weft")
	comments := []string{"TITLE=Paper Tape", "ARTIST=Kuro", "ALBUM=Swiss Sessions", "TRACKNUMBER=3/8", "DATE=2026"}
	_ = binary.Write(&vc, binary.LittleEndian, uint32(len(comments)))
	for _, c := range comments {
		_ = binary.Write(&vc, binary.LittleEndian, uint32(len(c)))
		vc.WriteString(c)
	}
	vcBytes := vc.Bytes()
	buf.WriteByte(0x04)
	buf.Write([]byte{byte(len(vcBytes) >> 16), byte(len(vcBytes) >> 8), byte(len(vcBytes))})
	buf.Write(vcBytes)

	// PICTURE (type 6, last)
	var pic bytes.Buffer
	_ = binary.Write(&pic, binary.BigEndian, uint32(3))
	_ = binary.Write(&pic, binary.BigEndian, uint32(9))
	pic.WriteString("image/png")
	_ = binary.Write(&pic, binary.BigEndian, uint32(0))
	pic.Write(make([]byte, 16))
	_ = binary.Write(&pic, binary.BigEndian, uint32(len(pngBytes)))
	pic.Write(pngBytes)
	picBytes := pic.Bytes()
	buf.WriteByte(0x86)
	buf.Write([]byte{byte(len(picBytes) >> 16), byte(len(picBytes) >> 8), byte(len(picBytes))})
	buf.Write(picBytes)
	buf.Write(bytes.Repeat([]byte{0x55, 0xaa}, 128))

	res := AnalyzeAudio(buf.Bytes(), "audio/flac", "tape.flac")
	if res.Codec != "flac" || !res.IsHiRes || res.SampleRate != 96000 || res.BitDepth != 24 {
		t.Fatalf("unexpected flac info: %+v", res)
	}
	if res.DurationMS != 2000 {
		t.Fatalf("duration_ms = %d, want 2000", res.DurationMS)
	}
	if res.Title != "Paper Tape" || res.Artist != "Kuro" || res.Album != "Swiss Sessions" || res.TrackNum != 3 || res.ReleaseYear != 2026 {
		t.Fatalf("unexpected flac tags: %+v", res)
	}
	if len(res.CoverBytes) == 0 || res.AccentColor == "" || len(res.Palette) == 0 {
		t.Fatalf("expected cover art & palette extracted, got cover=%d accent=%q", len(res.CoverBytes), res.AccentColor)
	}
}

func TestAnalyzeMP3_ID3AndMPEGHeader(t *testing.T) {
	var frames bytes.Buffer
	writeFrame := func(id string, payload []byte) {
		frames.WriteString(id)
		_ = binary.Write(&frames, binary.BigEndian, uint32(len(payload)))
		_ = binary.Write(&frames, binary.BigEndian, uint16(0))
		frames.Write(payload)
	}
	writeFrame("TIT2", append([]byte{0x03}, []byte("Midnight Cue")...))
	writeFrame("TPE1", append([]byte{0x03}, []byte("Lin")...))
	writeFrame("USLT", append([]byte{0x03, 'e', 'n', 'g', 0x00}, []byte("[00:01.00]Hello")...))

	fb := frames.Bytes()
	var id3 bytes.Buffer
	id3.WriteString("ID3")
	id3.Write([]byte{0x03, 0x00, 0x00})
	sz := len(fb)
	id3.Write([]byte{byte((sz >> 21) & 0x7f), byte((sz >> 14) & 0x7f), byte((sz >> 7) & 0x7f), byte(sz & 0x7f)})
	id3.Write(fb)
	// MPEG1 Layer3 128kbps (idx 9) 44100Hz (idx 0) Stereo (0): 0xFF 0xFB 0x90 0x00
	id3.Write([]byte{0xFF, 0xFB, 0x90, 0x00})
	id3.Write(bytes.Repeat([]byte{0x33, 0xCC}, 8000)) // ~1s at 128kbps (16000 bytes)

	res := AnalyzeAudio(id3.Bytes(), "audio/mpeg", "cue.mp3")
	if res.Codec != "mp3" || res.SampleRate != 44100 || res.BitrateKbps != 128 || res.Channels != 2 {
		t.Fatalf("unexpected mp3 info: %+v", res)
	}
	if res.Title != "Midnight Cue" || res.Artist != "Lin" || res.LyricsLRC != "[00:01.00]Hello" {
		t.Fatalf("unexpected id3 tags: %+v", res)
	}
	if res.DurationMS < 900 || res.DurationMS > 1100 {
		t.Fatalf("unexpected mp3 duration_ms: %d", res.DurationMS)
	}
}

func TestAnalyzeMP4AndOGG(t *testing.T) {
	// Minimal MP4 with ftyp + moov/mvhd + udta/meta/ilst
	box := func(t string, body []byte) []byte {
		var b bytes.Buffer
		_ = binary.Write(&b, binary.BigEndian, uint32(8+len(body)))
		b.WriteString(t)
		b.Write(body)
		return b.Bytes()
	}
	mvhd := make([]byte, 20)
	binary.BigEndian.PutUint32(mvhd[12:16], 1000)
	binary.BigEndian.PutUint32(mvhd[16:20], 3500)
	dataAtom := func(val string) []byte {
		var d bytes.Buffer
		d.Write(make([]byte, 8))
		d.WriteString(val)
		return box("data", d.Bytes())
	}
	ilst := box("\xa9nam", dataAtom("M4A Drift"))
	meta := box("meta", append([]byte{0, 0, 0, 0}, box("ilst", ilst)...))
	moov := box("moov", append(box("mvhd", mvhd), box("udta", meta)...))
	mp4 := append(box("ftyp", []byte("M4A \x00\x00\x00\x00")), moov...)
	m4aRes := AnalyzeAudio(mp4, "audio/mp4", "drift.m4a")
	if m4aRes.Title != "M4A Drift" || m4aRes.DurationMS != 3500 {
		t.Fatalf("unexpected m4a result: %+v", m4aRes)
	}

	// Minimal OGG Opus
	oggPage := func(granule uint64, payload []byte) []byte {
		var p bytes.Buffer
		p.WriteString("OggS")
		p.WriteByte(0)
		p.WriteByte(0)
		_ = binary.Write(&p, binary.LittleEndian, granule)
		p.Write(make([]byte, 12))
		p.WriteByte(1)
		p.WriteByte(byte(len(payload)))
		p.Write(payload)
		return p.Bytes()
	}
	opusHead := make([]byte, 19)
	copy(opusHead, "OpusHead")
	opusHead[9] = 2
	var opusTags bytes.Buffer
	opusTags.WriteString("OpusTags")
	_ = binary.Write(&opusTags, binary.LittleEndian, uint32(2))
	opusTags.WriteString("ok")
	_ = binary.Write(&opusTags, binary.LittleEndian, uint32(1))
	tag := "TITLE=Ogg Mist"
	_ = binary.Write(&opusTags, binary.LittleEndian, uint32(len(tag)))
	opusTags.WriteString(tag)

	var ogg bytes.Buffer
	ogg.Write(oggPage(0, opusHead))
	ogg.Write(oggPage(0, opusTags.Bytes()))
	ogg.Write(oggPage(96000, bytes.Repeat([]byte{0x42}, 100)))
	oggRes := AnalyzeAudio(ogg.Bytes(), "audio/ogg", "mist.opus")
	if oggRes.Codec != "opus" || oggRes.Title != "Ogg Mist" || oggRes.DurationMS != 2000 {
		t.Fatalf("unexpected ogg result: %+v", oggRes)
	}
}
