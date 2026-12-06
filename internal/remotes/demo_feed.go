package remotes

import (
	"encoding/json"
	"strings"

	"github.com/yeisme/weft/pkg/apitypes"
)

type marketCard struct{ stage, title, template, role, prompt string }
type marketPack struct {
	id, name, genre, tier, icon, summary string
	tags, models                         []string
	cards                                []marketCard
}

const character = "video/ai-drama-character-assets@1.0.0"
const storyboard = "video/ai-drama-storyboard-breakdown@1.0.0"
const setting = "video/ai-drama-background-assets-v2@2.0.0"
const audio = "audio/ai-drama-audio-episode@1.0.0"

var packs = []marketPack{
	{"cyberpunk-drama-pro-v1", "赛博悬疑短剧全套 Pro", "vertical_short", "pro", "clapperboard", "从中继塔断电到最后一帧证据，搭建竖屏悬疑开场。", []string{"drama", "cyberpunk"}, []string{"kling_seedance", "midjourney", "eikona_scaena"}, []marketCard{
		{"story", "中继站断电", "writing/ai-drama-story-architecture@1.0.0", "main", "The district goes dark at midnight. Keep one red signal lit long enough for a courier to recognize its Morse code."},
		{"character", "信使身份", character, "head-core-bald-v1", "Lock the courier’s narrow jaw, left eyebrow scar and calm expression in a neutral identity plate."},
		{"scene", "断电街区", setting, "empty-scene-shell-v1", "Leave the rain-black alley empty. Separate the red relay lamp from the cyan emergency lights."},
		{"shot", "揭示信号", storyboard, "main", "Tilt from the reflected red lamp to the rooftop transmitter in four seconds. Cut on the second flash."},
		{"audio", "最后一次脉冲", audio, "main", "Drop the street hum at blackout. Place two relay clicks in the empty center channel."}}},
	{"period-character-pro-v1", "古风漫剧人物锁定 Pro", "manga_drama", "pro", "user-round", "用头模和叠穿衣料两张卡固定同一角色的轮廓。", []string{"古风", "角色"}, []string{"flux", "comfyui"}, []marketCard{
		{"character", "药师头模", character, "head-core-bald-v1", "Ink a young adult herbalist with wide-set eyes and a rounded chin. Preserve the same jaw in front and profile views."}, {"character", "青布外袍", character, "wearable-garment-v1", "Draw the indigo linen robe with a repaired sleeve and pale knotted sash. Preserve the weave in every panel."}}},
	{"cinema-camera-v1", "电影级镜头语言词库", "cinematic", "free", "camera", "在同一空间中比较焦点转移与缓慢横移。", []string{"摄影", "镜头"}, []string{"flux", "kling_seedance"}, []marketCard{{"shot", "拉焦", storyboard, "main", "Hold the foreground glass sharp. Rack to the stranger in the doorway as the bell rings."}, {"shot", "横移", storyboard, "main", "Track laterally at walking pace, using the pillars to reveal a second figure."}}},
	{"brand-storyboards-v1", "品牌微短剧分镜包", "brand_micro", "pro", "film", "从人物需求切到产品动作，再回到可见结果。", []string{"品牌", "分镜"}, []string{"midjourney", "storyboard_csv"}, []marketCard{{"story", "人物需求", "writing/ai-drama-format-strategy@1.0.0", "main", "Open on a commuter trying to read a smeared handwritten note in the rain."}, {"shot", "动作与回报", storyboard, "main", "Match cut from the wet page to a dry pocket notebook. End on the relieved recipient’s face."}}},
	{"immersive-radio-v1", "沉浸式广播剧音频包", "audio_drama", "free", "mic", "为车站场景编排远近对白和逐层消失的环境声。", []string{"广播剧", "空间音频"}, []string{"eikona_scaena", "production_markdown"}, []marketCard{{"audio", "站厅空间", audio, "main", "Set footsteps far left in a tiled concourse. Bring them to the center as the station clock chimes."}, {"audio", "对白落点", audio, "main", "Lower the hall reverb under the whispered platform number. Hold two beats of silence."}}},
	{"scene-assets-3d-v1", "3D 资产与场景构建套件", "cinematic", "free", "box", "用空场景和独立道具建立可复用的场景参考。", []string{"3D", "资产"}, []string{"comfyui", "flux"}, []marketCard{{"scene", "空置温室", setting, "empty-scene-shell-v1", "Build an empty glasshouse at dawn with oxidized copper frames and condensation on the glass."}, {"scene", "黄铜温度计", setting, "semantic-object-v1", "Isolate the greenhouse thermometer on a neutral plate. Keep the engraved scale and worn brass finish consistent."}}},
}

func MarketGenre(id string) string {
	for _, p := range packs {
		if p.id == id {
			return p.genre
		}
	}
	return "cinematic"
}

func Market() []CatalogItem {
	out := make([]CatalogItem, 0, len(packs))
	for _, p := range packs {
		it := CatalogItem{RemoteCatalogItemDTO: apitypes.RemoteCatalogItemDTO{ID: p.id, Name: p.name, Title: p.name, Summary: p.summary, Tier: p.tier, Icon: p.icon, Version: "1.0.0", Tags: p.tags, TargetModels: p.models, RolesCount: len(p.cards)}}
		for j, c := range p.cards {
			ref := "promptrepo://official/" + c.template
			vars, _ := json.Marshal(map[string]string{"direction": c.prompt, "genre": p.genre})
			it.StageItems = append(it.StageItems, apitypes.CreateDramaStageItemRequest{Title: c.title, Stage: c.stage, Role: c.role, Locale: "en", SolutionRef: ref, VariablesJSON: vars, CompiledOutput: c.prompt, Status: "ready", Position: j + 1, Icon: p.icon, LinkedAssetIDs: []string{}})
		}
		primary := p.cards[0]
		it.Package, _, _ = strings.Cut(primary.template, "/")
		it.Category = it.Package
		it.SolutionRef = it.StageItems[0].SolutionRef
		it.PreviewPrompt = primary.prompt
		out = append(out, it)
	}
	return out
}
