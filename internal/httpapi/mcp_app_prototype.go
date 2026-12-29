package httpapi

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/mcpserver"
	"github.com/yeisme/weft/internal/prototype"
	"github.com/yeisme/weft/internal/vault/store"
)

// A prototype that is shown inside another program travels as one page, with its pictures.
const (
	mostAppScreens  = 8
	mostAppPicture  = 160 << 10
	mostAppPictures = 900 << 10
)

// nothing stands for a picture that stays at home, so that the screen keeps its shape.
const nothing = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=="

func makeAppPrototype(st *store.Store, svc *prototype.Service, dataDir string) func(context.Context, string) (mcpserver.AppPrototype, error) {
	return func(ctx context.Context, id string) (mcpserver.AppPrototype, error) {
		p, err := st.GetPrototype(ctx, id)
		if err != nil {
			return mcpserver.AppPrototype{}, err
		}
		var ds *domain.DesignSystem
		if p.DesignSystemID != "" {
			if found, err := st.GetDesignSystem(ctx, p.DesignSystemID); err == nil {
				ds = &found
			}
		}
		room, seen := mostAppPictures, map[string]string{}
		picture := func(assetID string) string {
			if uri, ok := seen[assetID]; ok {
				return uri
			}
			uri := nothing
			if a, err := st.GetAsset(ctx, assetID); err == nil {
				if found := mcpserver.AppPicture(dataDir, a, mostAppPicture); found != "" && len(found) <= room {
					uri = found
					room -= len(found)
				}
			}
			seen[assetID] = uri
			return uri
		}
		out := mcpserver.AppPrototype{ID: p.ID, Title: p.Title, Revision: fmt.Sprintf("rev-%d", max(int64(1), p.ActiveRevision)), Values: p.TweaksState}
		for _, sc := range p.Screens {
			if sc.ParentScreenID != "" || len(out.Screens) == mostAppScreens {
				continue // a variant is a proposal, not a screen of its own
			}
			var word [16]byte
			if _, err := rand.Read(word[:]); err != nil {
				return mcpserver.AppPrototype{}, err
			}
			nonce := hex.EncodeToString(word[:])
			raw := mcpserver.SanitizeString(domain.RedactSensitiveText(svc.ReadHTMLBlob(sc.HTMLBlobSHA256)))
			page := prototype.CompileScreenHTML(raw, ds, p.TweaksState, prototype.CompileOptions{BridgeNonce: nonce, IncludeBridge: true, AssetURLFunc: picture})
			states := sc.States
			if len(states) == 0 {
				states = []string{"default"}
			}
			device := sc.DeviceType
			if device == "" {
				device = p.DeviceType
			}
			out.Screens = append(out.Screens, mcpserver.AppScreen{
				ID: sc.ID, Slug: sc.Slug, Title: sc.Title, Device: string(device), States: states, Tweaks: sc.TweaksSchema, HTML: page.HTML, Nonce: nonce,
			})
		}
		return out, nil
	}
}
