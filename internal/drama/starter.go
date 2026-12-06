// Package drama provides offline starter cards pinned to the official templates.
package drama

import (
	_ "embed"
	"encoding/json"

	"github.com/yeisme/weft/internal/domain"
)

//go:embed blueprints.json
var blueprints []byte

//go:embed episode.json
var episode []byte

type blueprint struct {
	RecipeID string                  `json:"recipe_id"`
	Items    []domain.DramaStageItem `json:"items"`
}

var recipes = func() map[string]blueprint {
	var data map[string]blueprint
	if err := json.Unmarshal(blueprints, &data); err != nil {
		panic(err)
	}
	return data
}()

func Bootstrap(p *domain.DramaProject) {
	genre := p.Genre
	if genre == "" {
		genre = "cinematic"
	}
	blue := recipes[genre]
	if p.RecipeID == "" {
		p.RecipeID = blue.RecipeID
	}
	if p.RepoID == "" {
		p.RepoID = "official"
	}
	p.Items = append([]domain.DramaStageItem{}, blue.Items...)
}

const DemoTitle = "《雨夜代号：深渊》Ep.01"

func Demo(kit domain.Collection) domain.DramaProject {
	var cards []domain.DramaStageItem
	if err := json.Unmarshal(episode, &cards); err != nil {
		panic(err)
	}
	for i := range cards {
		c := &cards[i]
		if c.Stage == "story" || c.Stage == "audio" {
			continue
		}
		c.KitCollectionID = kit.ID
		for _, member := range kit.Items {
			if c.Stage == "shot" || c.Role == "head-core-bald-v1" && member.BindingRole == "identity_source" || c.Role == "wearable-garment-v1" && member.BindingRole == "wardrobe_source" || c.Stage == "scene" && member.BindingRole == "environment_source" {
				c.LinkedAssetIDs = append(c.LinkedAssetIDs, member.AssetID)
			}
		}
	}
	return domain.DramaProject{Title: DemoTitle, Genre: "cinematic", RecipeID: recipes["cinematic"].RecipeID, RepoID: "official", Summary: "凌晨两点十七分，停运站台的公用电话响起。林深从雨声中听见失踪妹妹的声音。", BibleJSON: json.RawMessage(`{"lead":"林深，夜班调度员","location":"旧电车站","continuity":"左眉缺口、祖母绿风衣、黄铜纽扣","palette":["深青","钠灯琥珀"]}`), Items: cards}
}
