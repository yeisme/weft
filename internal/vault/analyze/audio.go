package analyze

import (
	"bytes"
	"encoding/binary"
	"image"
	"image/jpeg"
	"io"
	"math"
	"path/filepath"
	"strconv"
	"strings"
	"unicode/utf16"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/vault/cas"
)

const waveformPoints = 48

// AudioAnalysis holds pure-Go extracted audio metadata, waveform peaks, and optional embedded cover art.
type AudioAnalysis struct {
	Title         string    `json:"title,omitempty"`
	Artist        string    `json:"artist,omitempty"`
	Album         string    `json:"album,omitempty"`
	AlbumArtist   string    `json:"album_artist,omitempty"`
	Genre         string    `json:"genre,omitempty"`
	Codec         string    `json:"codec,omitempty"`
	LyricsLRC     string    `json:"lyrics_lrc,omitempty"`
	AccentColor   string    `json:"accent_color,omitempty"`
	TrackNum      int       `json:"track_num,omitempty"`
	DiscNum       int       `json:"disc_num,omitempty"`
	ReleaseYear   int       `json:"release_year,omitempty"`
	SampleRate    int       `json:"sample_rate,omitempty"`
	BitDepth      int       `json:"bit_depth,omitempty"`
	BitrateKbps   int       `json:"bitrate_kbps,omitempty"`
	Channels      int       `json:"channels,omitempty"`
	DurationMS    int64     `json:"duration_ms,omitempty"`
	IsHiRes       bool      `json:"is_hires,omitempty"`
	WaveformPeaks []float64 `json:"waveform_peaks"`
	CoverBytes    []byte    `json:"-"`
	CoverMIME     string    `json:"-"`
	Palette       []string  `json:"palette,omitempty"`
}

// AnalyzeAudio inspects raw audio bytes in pure Go (WAV, FLAC, MP3, M4A/MP4, OGG) and extracts
// metadata, duration, 48-point normalized waveform peaks, and embedded cover art/palette.
func AnalyzeAudio(data []byte, mimeType, filename string) AudioAnalysis {
	var out AudioAnalysis
	ext := strings.ToLower(filepath.Ext(filename))
	mimeLower := strings.ToLower(strings.TrimSpace(mimeType))

	var payloadForEnvelope []byte
	switch {
	case len(data) >= 12 && string(data[:4]) == "RIFF" && string(data[8:12]) == "WAVE" || mimeLower == "audio/wav" || ext == ".wav":
		payloadForEnvelope = parseWAV(data, &out)
	case bytes.HasPrefix(data, []byte("fLaC")) || mimeLower == "audio/flac" || ext == ".flac":
		payloadForEnvelope = parseFLAC(data, &out)
	case bytes.HasPrefix(data, []byte("OggS")) || mimeLower == "audio/ogg" || ext == ".ogg" || ext == ".opus":
		payloadForEnvelope = parseOGG(data, &out)
	case len(data) >= 12 && string(data[4:8]) == "ftyp" || mimeLower == "audio/mp4" || ext == ".m4a" || ext == ".mp4":
		payloadForEnvelope = parseMP4Audio(data, &out)
	case bytes.HasPrefix(data, []byte("ID3")) || mimeLower == "audio/mpeg" || ext == ".mp3" || (len(data) >= 2 && data[0] == 0xff && data[1]&0xe0 == 0xe0):
		payloadForEnvelope = parseMP3(data, &out)
	}

	if out.DiscNum <= 0 {
		out.DiscNum = 1
	}
	if len(out.WaveformPeaks) != waveformPoints {
		if len(payloadForEnvelope) == 0 {
			payloadForEnvelope = data
		}
		out.WaveformPeaks = computeByteEnergyWaveform(payloadForEnvelope)
	}
	out.IsHiRes = out.SampleRate >= 48000 || out.BitDepth >= 24 || out.Codec == "flac"

	if len(out.CoverBytes) > 0 {
		if img, format, err := image.Decode(bytes.NewReader(out.CoverBytes)); err == nil {
			if out.CoverMIME == "" {
				out.CoverMIME = "image/" + format
			}
			nrgba := toNRGBA(img)
			out.Palette = ExtractPalette(nrgba, paletteSize)
			out.AccentColor = pickTastefulAccent(out.Palette)
		}
	}
	return out
}

// AnalyzeAudioAndPersist opens the blob from casStore, runs AnalyzeAudio, and persists thumb256.jpg if cover art exists.
func AnalyzeAudioAndPersist(casStore *cas.Store, blob cas.BlobInfo) (AudioAnalysis, error) {
	if casStore == nil {
		return AudioAnalysis{}, domain.NewError(domain.ErrInvalidArgument, "cas store is required")
	}
	f, err := casStore.OpenObject(blob.SHA256)
	if err != nil {
		return AudioAnalysis{}, err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, 128<<20))
	if err != nil {
		return AudioAnalysis{}, domain.WrapError(domain.ErrInternal, "failed to read audio blob", err)
	}
	res := AnalyzeAudio(data, blob.MIME, "")
	if len(res.CoverBytes) > 0 {
		if img, _, err := image.Decode(bytes.NewReader(res.CoverBytes)); err == nil {
			thumbImg := scaleCatmullRomFit(toNRGBA(img), thumbMaxDim)
			var buf bytes.Buffer
			if encErr := jpeg.Encode(&buf, thumbImg, &jpeg.Options{Quality: jpegQuality}); encErr == nil {
				_ = casStore.WriteDerivedAtomic(blob.SHA256, "thumb256.jpg", buf.Bytes())
			}
		}
	}
	return res, nil
}

func pickTastefulAccent(palette []string) string {
	for _, hexColor := range palette {
		r, g, b, ok := parseHexRGB(hexColor)
		if !ok {
			continue
		}
		luma := 0.2126*float64(r) + 0.7152*float64(g) + 0.0722*float64(b)
		if luma >= 28 && luma <= 228 {
			return hexColor
		}
	}
	if len(palette) > 0 {
		return palette[0]
	}
	return ""
}

func parseHexRGB(h string) (uint8, uint8, uint8, bool) {
	h = strings.TrimPrefix(strings.TrimSpace(h), "#")
	if len(h) != 6 {
		return 0, 0, 0, false
	}
	v, err := strconv.ParseUint(h, 16, 32)
	if err != nil {
		return 0, 0, 0, false
	}
	return uint8(v >> 16), uint8(v >> 8), uint8(v), true
}

func normalizePeaks(raw []float64) []float64 {
	out := make([]float64, waveformPoints)
	if len(raw) == 0 {
		for i := range out {
			out[i] = 0.08
		}
		return out
	}
	maxVal := 0.0
	for _, v := range raw {
		if v > maxVal {
			maxVal = v
		}
	}
	for i := 0; i < waveformPoints; i++ {
		var v float64
		if i < len(raw) {
			v = raw[i]
		}
		if maxVal > 0 {
			v = v / maxVal
		}
		if v < 0.08 {
			v = 0.08
		}
		if v > 1.0 {
			v = 1.0
		}
		out[i] = math.Round(v*1000) / 1000
	}
	return out
}

func computeByteEnergyWaveform(payload []byte) []float64 {
	if len(payload) < waveformPoints {
		return normalizePeaks(nil)
	}
	peaks := make([]float64, waveformPoints)
	chunkLen := len(payload) / waveformPoints
	for i := 0; i < waveformPoints; i++ {
		start := i * chunkLen
		end := start + chunkLen
		if i == waveformPoints-1 {
			end = len(payload)
		}
		var sum float64
		step := 1
		if end-start > 2048 {
			step = (end - start) / 2048
		}
		count := 0
		for j := start; j < end; j += step {
			diff := float64(payload[j]) - 128.0
			if diff < 0 {
				diff = -diff
			}
			sum += diff / 128.0
			count++
		}
		if count > 0 {
			peaks[i] = sum / float64(count)
		}
	}
	return normalizePeaks(peaks)
}

func parseWAV(data []byte, out *AudioAnalysis) []byte {
	out.Codec = "pcm"
	if len(data) < 12 || string(data[:4]) != "RIFF" || string(data[8:12]) != "WAVE" {
		return nil
	}
	var audioFormat uint16
	var pcmData []byte
	pos := 12
	for pos+8 <= len(data) {
		chunkID := string(data[pos : pos+4])
		chunkSize := int(binary.LittleEndian.Uint32(data[pos+4 : pos+8]))
		pos += 8
		if chunkSize < 0 || pos+chunkSize > len(data) {
			chunkSize = len(data) - pos
		}
		chunk := data[pos : pos+chunkSize]
		switch chunkID {
		case "fmt ":
			if len(chunk) >= 16 {
				audioFormat = binary.LittleEndian.Uint16(chunk[0:2])
				out.Channels = int(binary.LittleEndian.Uint16(chunk[2:4]))
				out.SampleRate = int(binary.LittleEndian.Uint32(chunk[4:8]))
				byteRate := int(binary.LittleEndian.Uint32(chunk[8:12]))
				out.BitDepth = int(binary.LittleEndian.Uint16(chunk[14:16]))
				if byteRate > 0 {
					out.BitrateKbps = (byteRate * 8) / 1000
				} else if out.SampleRate > 0 && out.Channels > 0 && out.BitDepth > 0 {
					out.BitrateKbps = (out.SampleRate * out.Channels * out.BitDepth) / 1000
				}
			}
		case "data":
			pcmData = chunk
		case "LIST":
			if len(chunk) >= 4 && string(chunk[:4]) == "INFO" {
				parseRIFFInfo(chunk[4:], out)
			}
		}
		pos += chunkSize
		if chunkSize%2 == 1 && pos < len(data) {
			pos++
		}
	}
	if len(pcmData) > 0 && out.SampleRate > 0 && out.Channels > 0 && out.BitDepth > 0 {
		bytesPerSample := out.BitDepth / 8
		if bytesPerSample > 0 {
			totalFrames := len(pcmData) / (bytesPerSample * out.Channels)
			out.DurationMS = int64(totalFrames) * 1000 / int64(out.SampleRate)
			if audioFormat == 1 || audioFormat == 3 || audioFormat == 0xfffe {
				out.WaveformPeaks = computePCMWaveform(pcmData, out.Channels, out.BitDepth, audioFormat == 3)
			}
		}
	}
	return pcmData
}

func parseRIFFInfo(info []byte, out *AudioAnalysis) {
	pos := 0
	for pos+8 <= len(info) {
		id := string(info[pos : pos+4])
		sz := int(binary.LittleEndian.Uint32(info[pos+4 : pos+8]))
		pos += 8
		if sz < 0 || pos+sz > len(info) {
			break
		}
		val := strings.TrimRight(string(info[pos:pos+sz]), "\x00 \t\r\n")
		switch id {
		case "INAM":
			if out.Title == "" {
				out.Title = val
			}
		case "IART":
			if out.Artist == "" {
				out.Artist = val
			}
		case "IPRD":
			if out.Album == "" {
				out.Album = val
			}
		case "IGNR":
			if out.Genre == "" {
				out.Genre = val
			}
		case "ICRD":
			if out.ReleaseYear == 0 {
				out.ReleaseYear = parseYear(val)
			}
		case "ITRK":
			if out.TrackNum == 0 {
				out.TrackNum = parseSlashInt(val)
			}
		}
		pos += sz
		if sz%2 == 1 && pos < len(info) {
			pos++
		}
	}
}

func computePCMWaveform(pcm []byte, channels, bitDepth int, isFloat bool) []float64 {
	bytesPerSample := bitDepth / 8
	frameSize := bytesPerSample * channels
	if frameSize <= 0 || len(pcm) < frameSize {
		return normalizePeaks(nil)
	}
	totalFrames := len(pcm) / frameSize
	if totalFrames == 0 {
		return normalizePeaks(nil)
	}
	peaks := make([]float64, waveformPoints)
	framesPerBin := totalFrames / waveformPoints
	if framesPerBin < 1 {
		framesPerBin = 1
	}
	for i := 0; i < waveformPoints; i++ {
		startFrame := (i * totalFrames) / waveformPoints
		endFrame := ((i + 1) * totalFrames) / waveformPoints
		if endFrame <= startFrame {
			endFrame = min(totalFrames, startFrame+1)
		}
		step := 1
		if endFrame-startFrame > 512 {
			step = (endFrame - startFrame) / 512
		}
		var maxAmp float64
		for f := startFrame; f < endFrame; f += step {
			off := f * frameSize
			if off+bytesPerSample > len(pcm) {
				break
			}
			var amp float64
			switch {
			case isFloat && bitDepth == 32:
				bits := binary.LittleEndian.Uint32(pcm[off : off+4])
				amp = math.Abs(float64(math.Float32frombits(bits)))
			case bitDepth == 8:
				amp = math.Abs(float64(pcm[off])-128.0) / 128.0
			case bitDepth == 16:
				v := int16(binary.LittleEndian.Uint16(pcm[off : off+2]))
				amp = math.Abs(float64(v)) / 32768.0
			case bitDepth == 24:
				v := int32(pcm[off]) | int32(pcm[off+1])<<8 | int32(int8(pcm[off+2]))<<16
				amp = math.Abs(float64(v)) / 8388608.0
			case bitDepth == 32:
				v := int32(binary.LittleEndian.Uint32(pcm[off : off+4]))
				amp = math.Abs(float64(v)) / 2147483648.0
			}
			if amp > maxAmp {
				maxAmp = amp
			}
		}
		peaks[i] = maxAmp
	}
	return normalizePeaks(peaks)
}

func parseFLAC(data []byte, out *AudioAnalysis) []byte {
	out.Codec = "flac"
	if len(data) < 4 || string(data[:4]) != "fLaC" {
		return nil
	}
	pos := 4
	for pos+4 <= len(data) {
		hdr := data[pos]
		isLast := (hdr & 0x80) != 0
		blockType := hdr & 0x7f
		blockLen := int(data[pos+1])<<16 | int(data[pos+2])<<8 | int(data[pos+3])
		pos += 4
		if blockLen < 0 || pos+blockLen > len(data) {
			break
		}
		block := data[pos : pos+blockLen]
		switch blockType {
		case 0: // STREAMINFO
			if len(block) >= 18 {
				sr := int(block[10])<<12 | int(block[11])<<4 | int(block[12]>>4)
				ch := int((block[12]>>1)&0x07) + 1
				bps := int((block[12]&0x01)<<4|(block[13]>>4)) + 1
				totalSamples := uint64(block[13]&0x0f)<<32 |
					uint64(block[14])<<24 | uint64(block[15])<<16 | uint64(block[16])<<8 | uint64(block[17])
				out.SampleRate = sr
				out.Channels = ch
				out.BitDepth = bps
				if sr > 0 && totalSamples > 0 {
					out.DurationMS = int64(totalSamples*1000) / int64(sr)
					audioBytes := len(data) - (pos + blockLen)
					if audioBytes > 0 && out.DurationMS > 0 {
						out.BitrateKbps = int(int64(audioBytes) * 8 / out.DurationMS)
					}
				}
			}
		case 4: // VORBIS_COMMENT
			parseVorbisComments(block, out)
		case 6: // PICTURE
			parseFLACPicture(block, out)
		}
		pos += blockLen
		if isLast {
			break
		}
	}
	if pos < len(data) {
		return data[pos:]
	}
	return data
}

func parseVorbisComments(block []byte, out *AudioAnalysis) {
	if len(block) < 8 {
		return
	}
	vendorLen := int(binary.LittleEndian.Uint32(block[0:4]))
	pos := 4 + vendorLen
	if pos+4 > len(block) || vendorLen < 0 {
		return
	}
	count := int(binary.LittleEndian.Uint32(block[pos : pos+4]))
	pos += 4
	for i := 0; i < count && pos+4 <= len(block); i++ {
		clen := int(binary.LittleEndian.Uint32(block[pos : pos+4]))
		pos += 4
		if clen < 0 || pos+clen > len(block) {
			break
		}
		entry := string(block[pos : pos+clen])
		pos += clen
		k, v, ok := strings.Cut(entry, "=")
		if !ok {
			continue
		}
		applyTagField(strings.ToUpper(strings.TrimSpace(k)), strings.TrimSpace(v), out)
	}
}

func parseFLACPicture(block []byte, out *AudioAnalysis) {
	if len(out.CoverBytes) > 0 || len(block) < 32 {
		return
	}
	pos := 4 // skip picture type
	if pos+4 > len(block) {
		return
	}
	mimeLen := int(binary.BigEndian.Uint32(block[pos : pos+4]))
	pos += 4
	if mimeLen < 0 || pos+mimeLen+4 > len(block) {
		return
	}
	mimeType := string(block[pos : pos+mimeLen])
	pos += mimeLen
	descLen := int(binary.BigEndian.Uint32(block[pos : pos+4]))
	pos += 4
	if descLen < 0 || pos+descLen+20 > len(block) {
		return
	}
	pos += descLen + 16 // skip width, height, depth, colors
	dataLen := int(binary.BigEndian.Uint32(block[pos : pos+4]))
	pos += 4
	if dataLen <= 0 || pos+dataLen > len(block) {
		return
	}
	out.CoverBytes = append([]byte(nil), block[pos:pos+dataLen]...)
	out.CoverMIME = mimeType
}

func parseMP3(data []byte, out *AudioAnalysis) []byte {
	out.Codec = "mp3"
	audioStart := 0
	if len(data) >= 10 && string(data[:3]) == "ID3" {
		verMajor := data[3]
		flags := data[5]
		tagSize := int(data[6]&0x7f)<<21 | int(data[7]&0x7f)<<14 | int(data[8]&0x7f)<<7 | int(data[9]&0x7f)
		end := min(len(data), 10+tagSize)
		pos := 10
		if flags&0x40 != 0 && pos+4 <= end {
			extSize := int(binary.BigEndian.Uint32(data[pos : pos+4]))
			if verMajor == 4 {
				extSize = int(data[pos]&0x7f)<<21 | int(data[pos+1]&0x7f)<<14 | int(data[pos+2]&0x7f)<<7 | int(data[pos+3]&0x7f)
			}
			pos += extSize
		}
		for pos+10 <= end {
			frameID := string(data[pos : pos+4])
			if frameID[0] == 0 {
				break
			}
			var frameSize int
			if verMajor >= 4 {
				frameSize = int(data[pos+4]&0x7f)<<21 | int(data[pos+5]&0x7f)<<14 | int(data[pos+6]&0x7f)<<7 | int(data[pos+7]&0x7f)
			} else {
				frameSize = int(binary.BigEndian.Uint32(data[pos+4 : pos+8]))
			}
			pos += 10
			if frameSize <= 0 || pos+frameSize > end {
				break
			}
			payload := data[pos : pos+frameSize]
			parseID3Frame(frameID, payload, out)
			pos += frameSize
		}
		audioStart = end
	}

	audioBytes := data[audioStart:]
	parseMPEGFrameHeader(audioBytes, out)
	return audioBytes
}

func parseID3Frame(id string, payload []byte, out *AudioAnalysis) {
	if len(payload) == 0 {
		return
	}
	switch id {
	case "TIT2", "TPE1", "TALB", "TPE2", "TRCK", "TPOS", "TCON", "TYER", "TDRC":
		val := decodeID3Text(payload[0], payload[1:])
		applyID3Tag(id, val, out)
	case "USLT":
		if len(payload) >= 4 {
			enc := payload[0]
			rest := payload[4:] // skip encoding + 3-byte language
			_, lyrics := splitID3NullTerminated(enc, rest)
			if out.LyricsLRC == "" {
				out.LyricsLRC = strings.TrimSpace(decodeID3Text(enc, lyrics))
			}
		}
	case "APIC":
		if len(out.CoverBytes) > 0 || len(payload) < 4 {
			return
		}
		enc := payload[0]
		mimeBytes, afterMime := splitID3NullTerminated(0, payload[1:])
		if len(afterMime) < 2 {
			return
		}
		_, imgBytes := splitID3NullTerminated(enc, afterMime[1:]) // skip pic type
		if len(imgBytes) > 0 {
			out.CoverMIME = strings.TrimSpace(string(mimeBytes))
			out.CoverBytes = append([]byte(nil), imgBytes...)
		}
	}
}

func splitID3NullTerminated(enc byte, b []byte) ([]byte, []byte) {
	if enc == 1 || enc == 2 {
		for i := 0; i+1 < len(b); i += 2 {
			if b[i] == 0 && b[i+1] == 0 {
				return b[:i], b[i+2:]
			}
		}
		return b, nil
	}
	if idx := bytes.IndexByte(b, 0); idx >= 0 {
		return b[:idx], b[idx+1:]
	}
	return b, nil
}

func decodeID3Text(enc byte, raw []byte) string {
	raw = bytes.TrimRight(raw, "\x00")
	switch enc {
	case 0: // ISO-8859-1
		runes := make([]rune, len(raw))
		for i, c := range raw {
			runes[i] = rune(c)
		}
		return strings.TrimSpace(string(runes))
	case 1, 2: // UTF-16
		if len(raw) < 2 {
			return ""
		}
		le := false
		if enc == 1 {
			if raw[0] == 0xFF && raw[1] == 0xFE {
				le = true
				raw = raw[2:]
			} else if raw[0] == 0xFE && raw[1] == 0xFF {
				raw = raw[2:]
			}
		}
		u16 := make([]uint16, 0, len(raw)/2)
		for i := 0; i+1 < len(raw); i += 2 {
			var v uint16
			if le {
				v = binary.LittleEndian.Uint16(raw[i : i+2])
			} else {
				v = binary.BigEndian.Uint16(raw[i : i+2])
			}
			if v == 0 {
				break
			}
			u16 = append(u16, v)
		}
		return strings.TrimSpace(string(utf16.Decode(u16)))
	default: // UTF-8
		return strings.TrimSpace(string(raw))
	}
}

func applyID3Tag(id, val string, out *AudioAnalysis) {
	switch id {
	case "TIT2":
		out.Title = val
	case "TPE1":
		out.Artist = val
	case "TALB":
		out.Album = val
	case "TPE2":
		out.AlbumArtist = val
	case "TRCK":
		out.TrackNum = parseSlashInt(val)
	case "TPOS":
		out.DiscNum = parseSlashInt(val)
	case "TCON":
		out.Genre = val
	case "TYER", "TDRC":
		if out.ReleaseYear == 0 {
			out.ReleaseYear = parseYear(val)
		}
	}
}

func parseMPEGFrameHeader(audio []byte, out *AudioAnalysis) {
	bitrateTable := [16]int{0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0}
	bitrateTableV2 := [16]int{0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0}
	sampleRateV1 := [4]int{44100, 48000, 32000, 0}
	sampleRateV2 := [4]int{22050, 24000, 16000, 0}
	sampleRateV25 := [4]int{11025, 12000, 8000, 0}

	for i := 0; i+4 <= len(audio); i++ {
		if audio[i] != 0xff || (audio[i+1]&0xe0) != 0xe0 {
			continue
		}
		ver := (audio[i+1] >> 3) & 0x03
		layer := (audio[i+1] >> 1) & 0x03
		brIdx := (audio[i+2] >> 4) & 0x0f
		srIdx := (audio[i+2] >> 2) & 0x03
		chMode := (audio[i+3] >> 6) & 0x03
		if ver == 1 || layer == 0 || brIdx == 0 || brIdx == 15 || srIdx == 3 {
			continue
		}
		var sr, br, samplesPerFrame int
		if ver == 3 { // MPEG1
			sr = sampleRateV1[srIdx]
			br = bitrateTable[brIdx]
			samplesPerFrame = 1152
		} else {
			if ver == 2 {
				sr = sampleRateV2[srIdx]
			} else {
				sr = sampleRateV25[srIdx]
			}
			br = bitrateTableV2[brIdx]
			samplesPerFrame = 576
		}
		out.SampleRate = sr
		out.BitrateKbps = br
		if chMode == 3 {
			out.Channels = 1
		} else {
			out.Channels = 2
		}
		// Check Xing / Info / VBRI header for VBR frame count
		if xingOff := bytes.Index(audio[i:min(len(audio), i+64)], []byte("Xing")); xingOff >= 0 {
			p := i + xingOff + 4
			if p+8 <= len(audio) && (audio[p+3]&0x01) != 0 {
				frames := binary.BigEndian.Uint32(audio[p+4 : p+8])
				if frames > 0 && sr > 0 {
					out.DurationMS = int64(frames) * int64(samplesPerFrame) * 1000 / int64(sr)
				}
			}
		} else if infoOff := bytes.Index(audio[i:min(len(audio), i+64)], []byte("Info")); infoOff >= 0 {
			p := i + infoOff + 4
			if p+8 <= len(audio) && (audio[p+3]&0x01) != 0 {
				frames := binary.BigEndian.Uint32(audio[p+4 : p+8])
				if frames > 0 && sr > 0 {
					out.DurationMS = int64(frames) * int64(samplesPerFrame) * 1000 / int64(sr)
				}
			}
		} else if vbriOff := bytes.Index(audio[i:min(len(audio), i+64)], []byte("VBRI")); vbriOff >= 0 {
			p := i + vbriOff + 14
			if p+4 <= len(audio) {
				frames := binary.BigEndian.Uint32(audio[p : p+4])
				if frames > 0 && sr > 0 {
					out.DurationMS = int64(frames) * int64(samplesPerFrame) * 1000 / int64(sr)
				}
			}
		}
		if out.DurationMS == 0 && br > 0 {
			out.DurationMS = int64(len(audio)-i) * 8 / int64(br)
		}
		return
	}
}

func parseMP4Audio(data []byte, out *AudioAnalysis) []byte {
	out.Codec = "aac"
	var mdat []byte
	walkMP4Boxes(data, func(boxType string, payload []byte) {
		switch boxType {
		case "moov":
			parseMP4Moov(payload, out)
		case "mdat":
			if len(mdat) == 0 {
				mdat = payload
			}
		}
	})
	if len(mdat) > 0 && out.DurationMS > 0 && out.BitrateKbps == 0 {
		out.BitrateKbps = int(int64(len(mdat)) * 8 / out.DurationMS)
	}
	return mdat
}

func walkMP4Boxes(data []byte, fn func(boxType string, payload []byte)) {
	pos := 0
	for pos+8 <= len(data) {
		sz := int(binary.BigEndian.Uint32(data[pos : pos+4]))
		boxType := string(data[pos+4 : pos+8])
		hdr := 8
		if sz == 1 && pos+16 <= len(data) {
			sz = int(binary.BigEndian.Uint64(data[pos+8 : pos+16]))
			hdr = 16
		} else if sz == 0 {
			sz = len(data) - pos
		}
		if sz < hdr || pos+sz > len(data) {
			break
		}
		fn(boxType, data[pos+hdr:pos+sz])
		pos += sz
	}
}

func parseMP4Moov(moov []byte, out *AudioAnalysis) {
	walkMP4Boxes(moov, func(boxType string, payload []byte) {
		switch boxType {
		case "mvhd":
			if len(payload) >= 20 {
				ver := payload[0]
				if ver == 0 && len(payload) >= 20 {
					ts := binary.BigEndian.Uint32(payload[12:16])
					dur := binary.BigEndian.Uint32(payload[16:20])
					if ts > 0 {
						out.DurationMS = int64(dur) * 1000 / int64(ts)
					}
				} else if ver == 1 && len(payload) >= 32 {
					ts := binary.BigEndian.Uint32(payload[20:24])
					dur := binary.BigEndian.Uint64(payload[24:32])
					if ts > 0 {
						out.DurationMS = int64(dur) * 1000 / int64(ts)
					}
				}
			}
		case "udta":
			walkMP4Boxes(payload, func(sub string, subPayload []byte) {
				if sub == "meta" && len(subPayload) > 4 {
					walkMP4Boxes(subPayload[4:], func(mType string, mPayload []byte) {
						if mType == "ilst" {
							parseMP4Ilst(mPayload, out)
						}
					})
				}
			})
		case "trak":
			parseMP4Trak(payload, out)
		}
	})
}

func parseMP4Trak(trak []byte, out *AudioAnalysis) {
	walkMP4Boxes(trak, func(boxType string, payload []byte) {
		if boxType != "mdia" {
			return
		}
		walkMP4Boxes(payload, func(sub string, subPayload []byte) {
			if sub == "mdhd" && out.SampleRate == 0 && len(subPayload) >= 16 {
				if subPayload[0] == 0 {
					out.SampleRate = int(binary.BigEndian.Uint32(subPayload[12:16]))
				}
			}
			if sub == "minf" {
				walkMP4Boxes(subPayload, func(m string, mp []byte) {
					if m == "stbl" {
						walkMP4Boxes(mp, func(s string, sp []byte) {
							if s == "stsd" && len(sp) >= 16 {
								walkMP4Boxes(sp[8:], func(entryType string, ep []byte) {
									if (entryType == "mp4a" || entryType == "alac") && len(ep) >= 28 {
										if entryType == "alac" {
											out.Codec = "alac"
										}
										out.Channels = int(binary.BigEndian.Uint16(ep[16:18]))
										out.BitDepth = int(binary.BigEndian.Uint16(ep[18:20]))
										sr := int(binary.BigEndian.Uint32(ep[24:28]) >> 16)
										if sr > 0 {
											out.SampleRate = sr
										}
									}
								})
							}
						})
					}
				})
			}
		})
	})
}

func parseMP4Ilst(ilst []byte, out *AudioAnalysis) {
	walkMP4Boxes(ilst, func(atom string, payload []byte) {
		walkMP4Boxes(payload, func(sub string, subPayload []byte) {
			if sub != "data" || len(subPayload) < 8 {
				return
			}
			valBytes := subPayload[8:]
			val := strings.TrimSpace(string(valBytes))
			switch atom {
			case "\xa9nam":
				out.Title = val
			case "\xa9ART":
				out.Artist = val
			case "\xa9alb":
				out.Album = val
			case "aART":
				out.AlbumArtist = val
			case "\xa9gen":
				out.Genre = val
			case "\xa9day":
				out.ReleaseYear = parseYear(val)
			case "\xa9lyr":
				out.LyricsLRC = val
			case "trkn":
				if len(valBytes) >= 4 {
					out.TrackNum = int(binary.BigEndian.Uint16(valBytes[2:4]))
				}
			case "disk":
				if len(valBytes) >= 4 {
					out.DiscNum = int(binary.BigEndian.Uint16(valBytes[2:4]))
				}
			case "covr":
				if len(out.CoverBytes) == 0 && len(valBytes) > 0 {
					out.CoverBytes = append([]byte(nil), valBytes...)
					if bytes.HasPrefix(valBytes, []byte{0x89, 'P', 'N', 'G'}) {
						out.CoverMIME = "image/png"
					} else if bytes.HasPrefix(valBytes, []byte{0xff, 0xd8}) {
						out.CoverMIME = "image/jpeg"
					}
				}
			}
		})
	})
}

func parseOGG(data []byte, out *AudioAnalysis) []byte {
	out.Codec = "vorbis"
	pos := 0
	var lastGranule uint64
	var audioPayload bytes.Buffer
	for pos+27 <= len(data) {
		if string(data[pos:pos+4]) != "OggS" {
			break
		}
		granule := binary.LittleEndian.Uint64(data[pos+6 : pos+14])
		if granule != ^uint64(0) && granule > lastGranule {
			lastGranule = granule
		}
		numSegs := int(data[pos+26])
		if pos+27+numSegs > len(data) {
			break
		}
		pagePayloadLen := 0
		for i := 0; i < numSegs; i++ {
			pagePayloadLen += int(data[pos+27+i])
		}
		pStart := pos + 27 + numSegs
		if pStart+pagePayloadLen > len(data) {
			break
		}
		page := data[pStart : pStart+pagePayloadLen]
		switch {
		case bytes.HasPrefix(page, []byte("\x01vorbis")) && len(page) >= 28:
			out.Codec = "vorbis"
			out.Channels = int(page[11])
			out.SampleRate = int(binary.LittleEndian.Uint32(page[12:16]))
			nomBR := int(binary.LittleEndian.Uint32(page[20:24]))
			if nomBR > 0 {
				out.BitrateKbps = nomBR / 1000
			}
		case bytes.HasPrefix(page, []byte("OpusHead")) && len(page) >= 19:
			out.Codec = "opus"
			out.Channels = int(page[9])
			out.SampleRate = 48000
		case bytes.HasPrefix(page, []byte("\x03vorbis")) && len(page) > 7:
			parseVorbisComments(page[7:], out)
		case bytes.HasPrefix(page, []byte("OpusTags")) && len(page) > 8:
			parseVorbisComments(page[8:], out)
		default:
			audioPayload.Write(page)
		}
		pos = pStart + pagePayloadLen
	}
	if lastGranule > 0 && out.SampleRate > 0 {
		out.DurationMS = int64(lastGranule) * 1000 / int64(out.SampleRate)
	}
	return audioPayload.Bytes()
}

func applyTagField(key, val string, out *AudioAnalysis) {
	switch key {
	case "TITLE":
		if out.Title == "" {
			out.Title = val
		}
	case "ARTIST":
		if out.Artist == "" {
			out.Artist = val
		}
	case "ALBUM":
		if out.Album == "" {
			out.Album = val
		}
	case "ALBUMARTIST", "ALBUM ARTIST":
		if out.AlbumArtist == "" {
			out.AlbumArtist = val
		}
	case "GENRE":
		if out.Genre == "" {
			out.Genre = val
		}
	case "TRACKNUMBER":
		if out.TrackNum == 0 {
			out.TrackNum = parseSlashInt(val)
		}
	case "DISCNUMBER":
		if out.DiscNum == 0 {
			out.DiscNum = parseSlashInt(val)
		}
	case "DATE", "YEAR":
		if out.ReleaseYear == 0 {
			out.ReleaseYear = parseYear(val)
		}
	case "LYRICS", "UNSYNCEDLYRICS":
		if out.LyricsLRC == "" {
			out.LyricsLRC = val
		}
	}
}

func parseSlashInt(s string) int {
	head, _, _ := strings.Cut(strings.TrimSpace(s), "/")
	v, _ := strconv.Atoi(strings.TrimSpace(head))
	return v
}

func parseYear(s string) int {
	s = strings.TrimSpace(s)
	if len(s) >= 4 {
		if y, err := strconv.Atoi(s[:4]); err == nil && y >= 1900 && y <= 2100 {
			return y
		}
	}
	return 0
}
