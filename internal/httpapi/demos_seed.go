package httpapi

import (
	"bytes"
	"encoding/binary"
	"image/png"
	"math"
	"net/http"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/pkg/apitypes"
)

func cueWAV() []byte {
	const rate = 16000
	data := make([]byte, 44+rate*2)
	copy(data, "RIFF")
	binary.LittleEndian.PutUint32(data[4:], uint32(len(data)-8))
	copy(data[8:], "WAVEfmt ")
	binary.LittleEndian.PutUint32(data[16:], 16)
	binary.LittleEndian.PutUint16(data[20:], 1)
	binary.LittleEndian.PutUint16(data[22:], 1)
	binary.LittleEndian.PutUint32(data[24:], rate)
	binary.LittleEndian.PutUint32(data[28:], rate*2)
	binary.LittleEndian.PutUint16(data[32:], 2)
	binary.LittleEndian.PutUint16(data[34:], 16)
	copy(data[36:], "data")
	binary.LittleEndian.PutUint32(data[40:], rate*2)
	for i := 0; i < rate; i++ {
		t := float64(i) / rate
		sample := math.Sin(2*math.Pi*440*t) * math.Sin(math.Pi*t) * math.Exp(-3*t)
		binary.LittleEndian.PutUint16(data[44+i*2:], uint16(int16(14000*sample)))
	}
	return data
}

func (s *Server) seedDemos(w http.ResponseWriter, r *http.Request) {
	s.demoMu.Lock()
	defer s.demoMu.Unlock()
	ctx := r.Context()
	st, e := s.metadataStore()
	if e != nil {
		WriteError(w, e)
		return
	}
	type sample struct {
		pkg, id, file, title, summary, model string
		vars                                 map[string]any
		data                                 func() []byte
	}
	samples := []sample{
		{"writing", "ai-drama-character-engine", "portrait.png", "Linen and clay · character plate", "Identity study in a low-key studio with a warm rim light.", "midjourney", map[string]any{"character_name": "Lin Shen", "lighting": "warm rim"}, func() []byte { var b bytes.Buffer; png.Encode(&b, paintHead()); return b.Bytes() }},
		{"writing", "ai-drama-scene-writing", "street.png", "Rain street · establishing frame", "Wet paving holds the amber practicals against a cool night exterior.", "flux", map[string]any{"location": "station alley", "time": "night"}, func() []byte { var b bytes.Buffer; png.Encode(&b, paintStreet()); return b.Bytes() }},
		{"video", "ai-drama-storyboard-breakdown", "board.html", "Platform 9 · interactive storyboard", "Switch between the establishing shot, the receiver insert and the silent reaction.", "kling_seedance", map[string]any{"scene": "Platform 9", "aspect_ratio": "9:16"}, func() []byte {
			return []byte(`<!doctype html><meta charset=utf-8><title>Platform 9</title><style>body{background:#16282d;color:#ffdfb1;font:20px Georgia;padding:8%}button{padding:1em}</style><h1>Platform 9</h1><p id=beat>01 · Wide — the last train leaves.</p><button onclick="i=(i+1)%3;beat.textContent=shots[i]">Next shot →</button><script>let i=0,shots=[beat.textContent,'02 · Insert — the phone rings twice.','03 · Close — Lin holds her breath.']</script>`)
		}},
		{"writing", "ai-drama-format-strategy", "production.md", "Platform 9 · production sheet", "Three shots, continuity cues and a sound bridge for a vertical teaser.", "production_markdown", map[string]any{"creative_brief": "A call after the last train"}, func() []byte {
			return []byte("# Platform 9\n\n## Continuity\nKeep the wet coat on Lin’s left shoulder.\n\n| Beat | Camera | Sound |\n|---|---|---|\n| Departure | Locked wide | Train decay |\n| Call | Receiver insert | Two rings |\n| Decision | Slow push | Breath |\n")
		}},
		{"audio", "ai-drama-audio-episode", "cue.wav", "Station signal · cue A", "One-second pitched cue with soft attack and exponential decay.", "audio", map[string]any{"cue": "station signal", "sample_rate": 16000}, cueWAV},
	}
	ds, e := st.ListDemos(ctx, "official", "", "")
	if e != nil {
		WriteError(w, e)
		return
	}
	existing := map[string]domain.TemplateDemo{}
	for _, d := range ds {
		existing[d.ID] = d
	}
	reused := true
	items := []apitypes.TemplateDemoDTO{}
	for i, sample := range samples {
		id := "demo_seed_" + sample.id
		d, ok := existing[id]
		if !ok {
			a, _, e := s.svc.Vault().IngestAsset(ctx, kernel.IngestAssetInput{Reader: bytes.NewReader(sample.data()), FilenameHint: sample.file, Title: sample.title, Rights: domain.RightsInternal, SourceLabel: "demo"})
			if e != nil {
				WriteError(w, e)
				return
			}
			exists, e := st.DemoExists(ctx, id)
			if e != nil {
				WriteError(w, e)
				return
			}
			d, e = st.SaveDemo(ctx, domain.TemplateDemo{ID: id, RepoID: "official", Package: sample.pkg, SolutionID: sample.id, Title: sample.title, Summary: sample.summary, MediaAssetID: a.ID, TargetModel: sample.model, VariablesJSON: sample.vars, CompiledPreview: "## " + sample.title + "\n\n" + sample.summary, IsFeatured: true, Position: i + 1}, exists)
			if e != nil {
				WriteError(w, e)
				return
			}
			reused = false
		}
		dto, e := s.vaultDemoDTO(ctx, d)
		if e != nil {
			WriteError(w, e)
			return
		}
		items = append(items, dto)
	}
	WriteJSON(w, 200, apitypes.SeedTemplateDemosResponse{Items: items, Reused: reused})
}
