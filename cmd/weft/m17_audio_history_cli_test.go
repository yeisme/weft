package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"testing"

	"github.com/yeisme/weft/internal/app"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/kernel"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func makeCLITestWAV() []byte {
	const sr, n = 48000, 4800
	dataSize := n * 2
	var buf bytes.Buffer
	buf.WriteString("RIFF")
	_ = binary.Write(&buf, binary.LittleEndian, uint32(36+dataSize))
	buf.WriteString("WAVEfmt ")
	_ = binary.Write(&buf, binary.LittleEndian, uint32(16))
	_ = binary.Write(&buf, binary.LittleEndian, uint16(1))
	_ = binary.Write(&buf, binary.LittleEndian, uint16(1))
	_ = binary.Write(&buf, binary.LittleEndian, uint32(sr))
	_ = binary.Write(&buf, binary.LittleEndian, uint32(sr*2))
	_ = binary.Write(&buf, binary.LittleEndian, uint16(2))
	_ = binary.Write(&buf, binary.LittleEndian, uint16(16))
	buf.WriteString("data")
	_ = binary.Write(&buf, binary.LittleEndian, uint32(dataSize))
	buf.Write(make([]byte, dataSize))
	return buf.Bytes()
}

func TestM17_MusicTrashAndDoctorCLI(t *testing.T) {
	dataDir := t.TempDir()
	t.Setenv("WEFT_DATA", dataDir)
	ctx := context.Background()

	b, err := app.OpenLocal(ctx, dataDir, false)
	if err != nil {
		t.Fatalf("OpenLocal: %v", err)
	}
	asset, _, err := b.Vault.IngestAsset(ctx, kernel.IngestAssetInput{
		FilenameHint: "cli-test.wav",
		Reader:       bytes.NewReader(makeCLITestWAV()),
		Title:        "CLI Test Track",
	})
	if err != nil {
		t.Fatalf("IngestAsset: %v", err)
	}
	_ = b.Vault.WaitIdle(ctx)
	st := b.Vault.Store()
	_ = st.UpsertAudioAnalysis(ctx, asset.ID, asset.BlobSHA256, 100, nil, 1, domain.AudioTrack{
		AssetID:   asset.ID,
		Artist:    "CLI Artist",
		Album:     "CLI Album",
		Codec:     "pcm",
		LyricsLRC: "[00:00.00]CLI Lyrics",
		IsHiRes:   true,
	})
	_, _ = st.CreateAudioPlaylist(ctx, apitypes.CreateAudioPlaylistRequest{
		Name:     "CLI Playlist",
		TrackIDs: []string{asset.ID},
	})
	// Soft-delete an extra asset for trash tests
	trashAsset, _, err := b.Vault.IngestAsset(ctx, kernel.IngestAssetInput{
		FilenameHint: "trash-note.txt",
		Reader:       bytes.NewReader([]byte("trash me")),
		Title:        "Trash Note",
	})
	if err != nil {
		t.Fatalf("IngestAsset trash: %v", err)
	}
	_, _ = st.BatchMutateAssets(ctx, store.BatchMutationSpec{
		AssetIDs: []string{trashAsset.ID},
		Delete:   true,
	})
	_ = b.Close()

	// 1. weft music ls --json --no-daemon
	code, out, errOut := execCLI(t, "", "music", "ls", "--json", "--no-daemon")
	if code != 0 {
		t.Fatalf("weft music ls failed (%d): %s", code, errOut)
	}
	var lib apitypes.AudioLibraryResponse
	if err := json.Unmarshal([]byte(out), &lib); err != nil || len(lib.Tracks) != 1 {
		t.Fatalf("unexpected music ls output: %s (%v)", out, err)
	}

	// 2. weft music playlists --json --no-daemon
	code, out, errOut = execCLI(t, "", "music", "playlists", "--json", "--no-daemon")
	if code != 0 {
		t.Fatalf("weft music playlists failed (%d): %s", code, errOut)
	}

	// 3. weft music lyrics <id> --json --no-daemon
	code, out, errOut = execCLI(t, "", "music", "lyrics", "--json", "--no-daemon", asset.ID)
	if code != 0 {
		t.Fatalf("weft music lyrics failed (%d): %s", code, errOut)
	}

	// 4. weft trash ls --json --no-daemon
	code, out, errOut = execCLI(t, "", "trash", "ls", "--json", "--no-daemon")
	if code != 0 {
		t.Fatalf("weft trash ls failed (%d): %s", code, errOut)
	}
	var trashResp apitypes.ListTrashResponse
	if err := json.Unmarshal([]byte(out), &trashResp); err != nil || trashResp.Total != 1 {
		t.Fatalf("unexpected trash ls output: %s (%v)", out, err)
	}

	// 5. weft doctor --json (before restore, so trash_count == 1)
	code, out, errOut = execCLI(t, "", "doctor", "--json")
	if code != 0 {
		t.Fatalf("weft doctor failed (%d): %s", code, errOut)
	}
	var doc DoctorReportM14
	if err := json.Unmarshal([]byte(out), &doc); err != nil {
		t.Fatalf("decode doctor: %v", err)
	}
	if doc.SchemaVersion != 12 || doc.AudioTracks != 1 || doc.TrashCount != 1 {
		t.Fatalf("unexpected doctor m17 fields: %+v", doc)
	}

	// 6. weft trash restore <id> --json --no-daemon
	code, out, errOut = execCLI(t, "", "trash", "restore", "--json", "--no-daemon", trashAsset.ID)
	if code != 0 {
		t.Fatalf("weft trash restore failed (%d): %s", code, errOut)
	}
	var restResp apitypes.RestoreTrashResponse
	if err := json.Unmarshal([]byte(out), &restResp); err != nil || restResp.RestoredCount != 1 {
		t.Fatalf("unexpected trash restore output: %s (%v)", out, err)
	}
}
