package preview

import (
	"context"
	"math"
	"strings"

	"github.com/yeisme/weft/internal/vault/format"
)

func mediaCodec(code string) string {
	switch strings.ToLower(strings.Trim(code, " \x00")) {
	case "avc1", "avc3", "h264", "x264", "v_mpeg4/iso/avc":
		return "H.264"
	case "hvc1", "hev1", "hevc", "h265", "v_mpegh/iso/hevc":
		return "HEVC"
	case "mp4v", "fmp4", "xvid", "divx", "v_mpeg4/iso/asp":
		return "MPEG-4"
	case "av01", "v_av1":
		return "AV1"
	case "vp09", "vp90", "v_vp9":
		return "VP9"
	case "vp08", "vp80", "v_vp8":
		return "VP8"
	case "ap4h", "ap4x", "apch", "apcn", "apcs", "apco", "v_prores":
		return "ProRes"
	case "jpeg", "mjpg", "v_mjpeg":
		return "Motion JPEG"
	case "s263", "h263":
		return "H.263"
	case "mp4a", "aac", "a_aac":
		return "AAC"
	case "alac", "a_alac":
		return "ALAC"
	case "opus", "a_opus":
		return "Opus"
	case "flac", "a_flac":
		return "FLAC"
	case "a_vorbis":
		return "Vorbis"
	case "a_mpeg/l3", ".mp3", "mp3":
		return "MP3"
	case "ac-3", "a_ac3":
		return "AC-3"
	case "ec-3", "a_eac3":
		return "E-AC-3"
	case "samr":
		return "AMR"
	case "sawb":
		return "AMR-WB"
	case "none", "twos", "sowt", "lpcm", "raw", "in24", "in32", "fl32", "fl64", "a_pcm/int/lit", "a_pcm/int/big":
		return "PCM"
	}
	return ""
}

func mediaDuration(o *Result, seconds float64) {
	if seconds > 0 && seconds < 1e12 {
		o.DurationMS = int64(math.Round(seconds * 1000))
	}
}

func mediaFilm(_ context.Context, _ *Maker, s Source, o *Result, v mediaView) error {
	o.Client = s.Format.Browser != format.No
	switch s.Format.ID {
	case "mp4", "mov", "3gp":
		mediaISO(v, o, nil)
	case "webm", "mkv":
		mediaEBML(v, o)
	case "avi":
		mediaAVI(v, o)
	default:
		return nil
	}
	if o.Width == 0 && o.DurationMS == 0 && o.Facts.VideoCodec == "" {
		o.Note = NoteDamaged
	}
	return nil
}

func mediaAVI(v mediaView, o *Result) {
	if string(v.get(0, 4)) != "RIFF" || string(v.get(8, 4)) != "AVI " {
		return
	}
	left := MaxEntries
	var walk func(mediaView, int)
	walk = func(d mediaView, depth int) {
		if depth > 3 {
			return
		}
		kind := ""
		for d.n >= 8 && left > 0 {
			left--
			n := d.le(4, 4)
			b := d.part(8, n)
			if b.n != n {
				return
			}
			switch string(d.get(0, 4)) {
			case "LIST":
				if t := string(b.get(0, 4)); t == "hdrl" || t == "strl" {
					walk(b.after(4), depth+1)
				}
			case "avih":
				mediaDimensions(o, b.le(32, 4), b.le(36, 4))
				if us := float64(b.le(0, 4)); us > 0 {
					o.Facts.FPS = 1e6 / us
					mediaDuration(o, us*float64(b.le(16, 4))/1e6)
				}
			case "strh":
				kind = string(b.get(0, 4))
				if kind == "vids" {
					o.Facts.VideoCodec = mediaCodec(string(b.get(4, 4)))
					scale, rate := b.le(20, 4), b.le(24, 4)
					if scale > 0 && rate > 0 {
						o.Facts.FPS = float64(rate) / float64(scale)
						mediaDuration(o, float64(b.le(32, 4))/o.Facts.FPS)
					}
				}
			case "strf":
				if kind == "auds" {
					o.Facts.AudioCodec = map[int64]string{1: "PCM", 3: "PCM", 85: "MP3", 255: "AAC", 0x2000: "AC-3", 0x704f: "Opus"}[b.le(0, 2)]
				}
				if kind == "vids" && o.Facts.VideoCodec == "" {
					o.Facts.VideoCodec = mediaCodec(string(b.get(16, 4)))
				}
			}
			d = d.after(n + 8 + n%2)
		}
	}
	walk(v.part(8, v.le(4, 4)).after(4), 0)
}

func ebmlNumber(d mediaView, n int) int64 {
	if n < 1 || n > 8 {
		return 0
	}
	var x int64
	for _, b := range d.get(0, int64(n)) {
		x = x<<8 | int64(b)
	}
	return x
}

func ebmlVint(v mediaView, id bool) (int64, int64) {
	first := v.be(0, 1)
	for size := 1; size <= 8 && int64(size) <= v.n; size++ {
		if first&(256>>size) == 0 {
			continue
		}
		x := ebmlNumber(v, size)
		if !id {
			mask := int64(1)<<(7*size) - 1
			x &= mask
			if x == mask {
				x = v.n - int64(size)
			}
		}
		return x, int64(size)
	}
	return 0, 0
}

func ebmlFloat(v mediaView) float64 {
	if v.n == 4 {
		return float64(math.Float32frombits(uint32(v.be(0, 4))))
	}
	if v.n == 8 {
		return math.Float64frombits(uint64(v.be(0, 8)))
	}
	return 0
}

func mediaEBML(v mediaView, o *Result) {
	left := MaxEntries
	scale, duration := 1e6, 0.
	type track struct {
		kind, w, h, interval int64
		codec                string
		roll, fps            float64
	}
	var walk func(mediaView, *track, int)
	walk = func(d mediaView, t *track, depth int) {
		if depth > 8 {
			return
		}
		for d.n > 0 && left > 0 {
			left--
			id, k := ebmlVint(d, true)
			n, l := ebmlVint(d.after(k), false)
			if k == 0 || l == 0 || n > d.n-k-l {
				return
			}
			b := d.part(k+l, n)
			d = d.after(k + l + n)
			switch id {
			case 0x18538067, 0x1549a966, 0x1654ae6b, 0xe0, 0x7670:
				walk(b, t, depth+1)
			case 0x2ad7b1:
				scale = float64(ebmlNumber(b, int(n)))
			case 0x4489:
				duration = ebmlFloat(b)
			case 0xae:
				var a track
				walk(b, &a, depth+1)
				if a.kind == 1 && o.Width == 0 {
					if math.Mod(math.Abs(a.roll), 180) == 90 {
						a.w, a.h = a.h, a.w
					}
					mediaDimensions(o, a.w, a.h)
					o.Facts.VideoCodec = mediaCodec(a.codec)
					if a.interval > 0 {
						o.Facts.FPS = 1e9 / float64(a.interval)
					} else if a.fps > 0 && a.fps < 1e6 {
						o.Facts.FPS = a.fps
					}
				}
				if a.kind == 2 && o.Facts.AudioCodec == "" {
					o.Facts.AudioCodec = mediaCodec(a.codec)
				}
			case 0x83:
				t.kind = ebmlNumber(b, int(n))
			case 0x86:
				t.codec = string(b.get(0, min(n, 64)))
			case 0xb0:
				t.w = ebmlNumber(b, int(n))
			case 0xba:
				t.h = ebmlNumber(b, int(n))
			case 0x23e383:
				t.interval = ebmlNumber(b, int(n))
			case 0x2383e3:
				t.fps = ebmlFloat(b)
			case 0x7675:
				t.roll = ebmlFloat(b)
			}
		}
	}
	walk(v, &track{}, 0)
	mediaDuration(o, duration*scale/1e9)
}
