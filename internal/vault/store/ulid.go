package store

import (
	"crypto/rand"
	"sync"
	"time"
)

const crockfordBase32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

var (
	ulidMu     sync.Mutex
	ulidLastMS int64
	ulidRand   [10]byte
)

// NewULID returns a 26-character monotonic Crockford Base32 ULID string
// (48-bit UTC millisecond timestamp + 80-bit cryptographic randomness).
func NewULID() string {
	ulidMu.Lock()
	defer ulidMu.Unlock()

	nowMS := time.Now().UTC().UnixMilli()
	if nowMS < 0 {
		nowMS = 0
	}
	if nowMS <= ulidLastMS {
		// Monotonic increment within the same millisecond.
		nowMS = ulidLastMS
		for i := len(ulidRand) - 1; i >= 0; i-- {
			ulidRand[i]++
			if ulidRand[i] != 0 {
				break
			}
		}
	} else {
		ulidLastMS = nowMS
		_, _ = rand.Read(ulidRand[:])
	}

	var b [16]byte
	b[0] = byte(nowMS >> 40)
	b[1] = byte(nowMS >> 32)
	b[2] = byte(nowMS >> 24)
	b[3] = byte(nowMS >> 16)
	b[4] = byte(nowMS >> 8)
	b[5] = byte(nowMS)
	copy(b[6:], ulidRand[:])

	var out [26]byte
	// Timestamp (48 bits -> 10 base32 chars)
	out[0] = crockfordBase32[(b[0]&224)>>5]
	out[1] = crockfordBase32[b[0]&31]
	out[2] = crockfordBase32[(b[1]&248)>>3]
	out[3] = crockfordBase32[((b[1]&7)<<2)|((b[2]&192)>>6)]
	out[4] = crockfordBase32[(b[2]&62)>>1]
	out[5] = crockfordBase32[((b[2]&1)<<4)|((b[3]&240)>>4)]
	out[6] = crockfordBase32[((b[3]&15)<<1)|((b[4]&128)>>7)]
	out[7] = crockfordBase32[(b[4]&124)>>2]
	out[8] = crockfordBase32[((b[4]&3)<<3)|((b[5]&224)>>5)]
	out[9] = crockfordBase32[b[5]&31]

	// Randomness (80 bits -> 16 base32 chars)
	out[10] = crockfordBase32[(b[6]&248)>>3]
	out[11] = crockfordBase32[((b[6]&7)<<2)|((b[7]&192)>>6)]
	out[12] = crockfordBase32[(b[7]&62)>>1]
	out[13] = crockfordBase32[((b[7]&1)<<4)|((b[8]&240)>>4)]
	out[14] = crockfordBase32[((b[8]&15)<<1)|((b[9]&128)>>7)]
	out[15] = crockfordBase32[(b[9]&124)>>2]
	out[16] = crockfordBase32[((b[9]&3)<<3)|((b[10]&224)>>5)]
	out[17] = crockfordBase32[b[10]&31]
	out[18] = crockfordBase32[(b[11]&248)>>3]
	out[19] = crockfordBase32[((b[11]&7)<<2)|((b[12]&192)>>6)]
	out[20] = crockfordBase32[(b[12]&62)>>1]
	out[21] = crockfordBase32[((b[12]&1)<<4)|((b[13]&240)>>4)]
	out[22] = crockfordBase32[((b[13]&15)<<1)|((b[14]&128)>>7)]
	out[23] = crockfordBase32[(b[14]&124)>>2]
	out[24] = crockfordBase32[((b[14]&3)<<3)|((b[15]&224)>>5)]
	out[25] = crockfordBase32[b[15]&31]

	return string(out[:])
}

// NewAssetID returns a Vault asset identifier ("ast_" + ULID).
func NewAssetID() string { return "ast_" + NewULID() }

// NewCollectionID returns a Vault collection identifier ("col_" + ULID).
func NewCollectionID() string { return "col_" + NewULID() }

// NewProjectID returns a Creator Project identifier ("prj_" + ULID).
func NewProjectID() string { return "prj_" + NewULID() }

// NewTagGroupID returns a Tag Group identifier ("grp_" + ULID).
func NewTagGroupID() string { return "grp_" + NewULID() }

// NewChangeID returns an undoable Change Log identifier ("chg_" + ULID).
func NewChangeID() string { return "chg_" + NewULID() }

// NewACPAgentID returns an ACP/Headless agent identifier ("agt_" + ULID).
func NewACPAgentID() string { return "agt_" + NewULID() }

// NewAgentSessionID returns a conversational agent session identifier ("ses_" + ULID).
func NewAgentSessionID() string { return "ses_" + NewULID() }

// NewAgentMessageID returns a session message identifier ("msg_" + ULID).
func NewAgentMessageID() string { return "msg_" + NewULID() }

// NewRuleID returns a dynamic automation rule identifier ("rul_" + ULID).
func NewRuleID() string { return "rul_" + NewULID() }

// NewRuleRunID returns an automation run identifier ("arn_" + ULID).
func NewRuleRunID() string { return "arn_" + NewULID() }

// NewGlossaryID returns a glossary term identifier ("gls_" + ULID).
func NewGlossaryID() string { return "gls_" + NewULID() }

// NewTopicID returns a creative Topic identifier ("top_" + ULID).
func NewTopicID() string { return "top_" + NewULID() }

// NewModuleID returns a Topic Module identifier ("mod_" + ULID).
func NewModuleID() string { return "mod_" + NewULID() }

// NewTaskID returns a Creator Task identifier ("tsk_" + ULID).
func NewTaskID() string { return "tsk_" + NewULID() }

// NewDeploymentID returns a Cloud/Bundle Deployment identifier ("dep_" + ULID).
func NewDeploymentID() string { return "dep_" + NewULID() }

// NewCanvasNodeID returns a Spatial Canvas node identifier ("cnd_" + ULID).
func NewCanvasNodeID() string { return "cnd_" + NewULID() }

// NewCanvasEdgeID returns a Spatial Canvas edge identifier ("ced_" + ULID).
func NewCanvasEdgeID() string { return "ced_" + NewULID() }

// NewResearchWatchID returns a Research Watch identifier ("rwt_" + ULID).
func NewResearchWatchID() string { return "rwt_" + NewULID() }

// NewResearchDigestID returns a Research Digest identifier ("rdg_" + ULID).
func NewResearchDigestID() string { return "rdg_" + NewULID() }

// NewRemoteACPNodeID returns a Remote ACP Node identifier ("rnp_" + ULID).
func NewRemoteACPNodeID() string { return "rnp_" + NewULID() }
