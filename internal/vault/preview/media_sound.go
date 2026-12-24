package preview

import (
	"context"
	"math"
)

func mediaSound(_ context.Context, _ *Maker, s Source, o *Result, v mediaView) error {
	switch s.Format.ID {
	case "m4a", "alac":
		mediaISO(v, o, nil)
	case "weba":
		mediaEBML(v, o)
	case "aiff":
		if string(v.get(0, 4)) != "FORM" {
			break
		}
		d := v.part(8, v.be(4, 4)).after(4)
		for range MaxEntries {
			if d.n < 8 {
				break
			}
			n := d.be(4, 4)
			if n > d.n-8 {
				break
			}
			if string(d.get(0, 4)) == "COMM" && n >= 18 {
				b := d.part(8, n)
				rate := math.Ldexp(float64(uint64(b.be(10, 8))), int(b.be(8, 2))-16383-63)
				mediaDuration(o, float64(b.be(2, 4))/rate)
				o.Facts.AudioCodec = "PCM"
				if n >= 22 {
					o.Facts.AudioCodec = mediaCodec(string(b.get(18, 4)))
				}
				break
			}
			d = d.after(8 + n + n%2)
		}
	case "caf":
		if string(v.get(0, 4)) != "caff" {
			break
		}
		d := v.after(8)
		var rate, packet, frames, size, valid float64
		for range MaxEntries {
			if d.n < 12 {
				break
			}
			n := d.be(4, 8)
			tag := string(d.get(0, 4))
			if n == -1 && tag == "data" {
				n = d.n - 12
			}
			if n < 0 || n > d.n-12 {
				break
			}
			b := d.part(12, n)
			switch tag {
			case "desc":
				rate = math.Float64frombits(uint64(b.be(0, 8)))
				o.Facts.AudioCodec = mediaCodec(string(b.get(8, 4)))
				packet, frames = float64(b.be(16, 4)), float64(b.be(20, 4))
			case "data":
				size = float64(n - 4)
			case "pakt":
				valid = float64(b.be(8, 8))
			}
			d = d.after(12 + n)
		}
		if valid <= 0 && packet > 0 {
			valid = size / packet * frames
		}
		mediaDuration(o, valid/rate)
	case "aac":
		rates := [...]int{96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350}
		if string(v.get(0, 3)) == "ID3" && v.n >= 10 {
			size := 0
			for _, x := range v.get(6, 4) {
				size = size<<7 | int(x&127)
			}
			v = v.after(int64(10 + size))
		}
		var seconds float64
		for range 1000000 {
			if v.n == 0 {
				mediaDuration(o, seconds)
				break
			}
			b := v.get(0, 7)
			if b == nil || b[0] != 255 || b[1]&0xf6 != 0xf0 {
				break
			}
			idx := int(b[2] >> 2 & 15)
			n := int64(b[3]&3)<<11 | int64(b[4])<<3 | int64(b[5]>>5)
			if idx >= len(rates) || n < 7 || n > v.n {
				break
			}
			seconds += float64(1024*(1+int(b[6]&3))) / float64(rates[idx])
			o.Facts.AudioCodec = "AAC"
			v = v.after(n)
		}
	case "wma":
		// ASF File Properties stores play duration in 100 ns units, including preroll.
		d := v.after(30)
		for range min(v.le(24, 4), MaxEntries) {
			n := d.le(16, 8)
			if n < 24 || n > d.n {
				break
			}
			if string(d.get(0, 16)) == "\xa1\xdc\xab\x8cG\xa9\xcf\x11\x8e\xe4\x00\xc0\x0c Se" && n >= 88 {
				mediaDuration(o, float64(d.le(64, 8))/1e7-float64(d.le(80, 8))/1000)
				o.Facts.AudioCodec = "WMA"
				break
			}
			d = d.after(n)
		}
	}
	if o.Facts.AudioCodec == "" && o.DurationMS == 0 {
		o.Note = NoteDamaged
	}
	return nil
}
