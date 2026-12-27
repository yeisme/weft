package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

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
	if doc.SchemaVersion != 23 || doc.AudioTracks != 1 || doc.TrashCount != 1 {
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

// weft trash rm, empty and restore --all, without a daemon: the rows go, and the files with them.
func TestTrashCLIEmptiesAndDeletesForGood(t *testing.T) {
	dataDir := t.TempDir()
	t.Setenv("WEFT_DATA", dataDir)
	ctx := context.Background()
	b, err := app.OpenLocal(ctx, dataDir, false)
	if err != nil {
		t.Fatalf("OpenLocal: %v", err)
	}
	var ids []string
	for i, text := range []string{"first note", "second note"} {
		a, _, err := b.Vault.IngestAsset(ctx, kernel.IngestAssetInput{FilenameHint: "note.txt", Reader: bytes.NewReader([]byte(text)), Title: text})
		if err != nil {
			t.Fatalf("IngestAsset %d: %v", i, err)
		}
		ids = append(ids, a.ID)
	}
	_ = b.Vault.WaitIdle(ctx)
	_, _ = b.Vault.Store().BatchMutateAssets(ctx, store.BatchMutationSpec{AssetIDs: ids, Delete: true})
	before := time.Now().UTC().Format(time.RFC3339Nano)
	_ = b.Close()

	// restore --all brings both back.
	code, out, errOut := execCLI(t, "", "trash", "restore", "--all", "--json", "--no-daemon")
	if code != 0 {
		t.Fatalf("weft trash restore --all failed (%d): %s", code, errOut)
	}
	var rest apitypes.RestoreTrashResponse
	if err := json.Unmarshal([]byte(out), &rest); err != nil || rest.RestoredCount != 2 {
		t.Fatalf("restore --all = %s (%v)", out, err)
	}

	// rm takes one for good; the file is gone from the disk.
	rm := func(id string) {
		code, out, errOut = execCLI(t, "", "trash", "rm", "--json", "--no-daemon", id)
		if code != 0 {
			t.Fatalf("weft trash rm failed (%d): %s", code, errOut)
		}
		var res apitypes.EmptyTrashResponse
		if err := json.Unmarshal([]byte(out), &res); err != nil || res.AssetCount != 1 || res.FreedBytes == 0 {
			t.Fatalf("rm = %s (%v)", out, err)
		}
	}
	// Both are in the library again; put the first back in the trash through the daemon-less store.
	st, err := store.Open(ctx, mustDBPath(t, dataDir))
	if err != nil {
		t.Fatal(err)
	}
	_, _ = st.BatchMutateAssets(ctx, store.BatchMutationSpec{AssetIDs: ids[:1], Delete: true})
	sha, err := st.GetTrashedAsset(ctx, ids[0])
	if err != nil {
		t.Fatal(err)
	}
	_ = st.Close()
	rm(ids[0])
	blobPath := mustBlobPath(t, dataDir, sha.BlobSHA256)
	if _, err := os.Stat(blobPath); !os.IsNotExist(err) {
		t.Fatalf("the file of the asset deleted for good is still there: %v", err)
	}

	// empty --all --before takes what was seen and leaves what came later.
	st, err = store.Open(ctx, mustDBPath(t, dataDir))
	if err != nil {
		t.Fatal(err)
	}
	_, _ = st.BatchMutateAssets(ctx, store.BatchMutationSpec{AssetIDs: ids[1:2], Delete: true})
	_ = st.Close()
	code, out, errOut = execCLI(t, "", "trash", "empty", "--all", "--before", before, "--json", "--no-daemon")
	if code != 0 {
		t.Fatalf("weft trash empty failed (%d): %s", code, errOut)
	}
	var empty apitypes.EmptyTrashResponse
	if err := json.Unmarshal([]byte(out), &empty); err != nil || empty.AssetCount != 0 {
		t.Fatalf("empty before the time seen = %s (%v), want nothing gone", out, err)
	}
	// Without --before it refuses.
	if code, _, _ = execCLI(t, "", "trash", "empty", "--all", "--json", "--no-daemon"); code != 2 {
		t.Fatalf("empty --all without --before = %d, want usage error", code)
	}
	seen := time.Now().UTC().Format(time.RFC3339Nano)
	code, out, errOut = execCLI(t, "", "trash", "empty", "--all", "--before", seen, "--json", "--no-daemon")
	if code != 0 {
		t.Fatalf("weft trash empty failed (%d): %s", code, errOut)
	}
	if err := json.Unmarshal([]byte(out), &empty); err != nil || empty.AssetCount != 1 {
		t.Fatalf("empty = %s (%v), want the second note gone", out, err)
	}
	code, out, errOut = execCLI(t, "", "trash", "ls", "--json", "--no-daemon")
	var left apitypes.ListTrashResponse
	if code != 0 || json.Unmarshal([]byte(out), &left) != nil || left.Total != 0 {
		t.Fatalf("trash after emptying = (%d) %s %s", code, out, errOut)
	}
}

func mustDBPath(t *testing.T, dataDir string) string {
	t.Helper()
	paths, err := app.ResolvePaths(dataDir)
	if err != nil {
		t.Fatal(err)
	}
	return paths.DBPath
}

func mustBlobPath(t *testing.T, dataDir, sha string) string {
	t.Helper()
	paths, err := app.ResolvePaths(dataDir)
	if err != nil {
		t.Fatal(err)
	}
	return filepath.Join(paths.VaultDir, "objects", "sha256", sha[:2], sha[2:4], sha)
}

// An id on the command line can be an asset or a folder, whether Weft is running or not.
func TestTrashCommandsTakeAssetsAndFolders(t *testing.T) {
	for _, running := range []bool{true, false} {
		t.Run(map[bool]string{true: "through the daemon", false: "without one"}[running], func(t *testing.T) {
			ctx, how := context.Background(), []string{"--json"}
			var st *store.Store
			done := func() {} // the commands without a daemon open the library themselves
			if running {
				st = leaveLeader(t).Store()
			} else {
				how = append(how, "--no-daemon")
				dataDir := t.TempDir()
				t.Setenv("WEFT_DATA", dataDir)
				b, err := app.OpenLocal(ctx, dataDir, false)
				if err != nil {
					t.Fatal(err)
				}
				_ = b.Close()
				if st, err = store.Open(ctx, mustDBPath(t, dataDir)); err != nil {
					t.Fatal(err)
				}
				done = func() { _ = st.Close() }
			}
			defer done()
			folder, err := st.CreateCollection(ctx, domain.Collection{Name: "Posters", Kind: domain.CollectionFolder})
			if err != nil {
				t.Fatal(err)
			}
			throwAway := func() {
				t.Helper()
				if _, err := st.Trash(ctx, store.TrashSpec{FolderIDs: []string{folder.ID}, Actor: "user"}); err != nil {
					t.Fatal(err)
				}
			}
			run := func(want int, args ...string) (string, string) {
				t.Helper()
				code, out, errOut := execCLI(t, "", append(append([]string{"trash"}, args...), how...)...)
				if code != want {
					t.Fatalf("weft trash %s = %d, want %d: %s %s", args, code, want, out, errOut)
				}
				return out, errOut
			}

			throwAway()
			var back apitypes.RestoreTrashResponse
			if out, _ := run(0, "restore", folder.ID); json.Unmarshal([]byte(out), &back) != nil || !slices.Equal(back.RestoredFolders, []string{folder.ID}) {
				t.Fatalf("restore = %+v", back)
			}
			// The folder to put it into stands behind the id, as the usage says.
			shelf, err := st.CreateCollection(ctx, domain.Collection{Name: "Shelf", Kind: domain.CollectionFolder})
			if err != nil {
				t.Fatal(err)
			}
			throwAway()
			run(0, "restore", folder.ID, "--into", shelf.ID)
			if now, err := st.GetCollection(ctx, folder.ID); err != nil || now.ParentID != shelf.ID {
				t.Fatalf("restored into %q (%v), want %q", now.ParentID, err, shelf.ID)
			}
			throwAway()
			var gone apitypes.EmptyTrashResponse
			if out, _ := run(0, "rm", folder.ID); json.Unmarshal([]byte(out), &gone) != nil || gone.FolderCount != 1 || gone.AssetCount != 0 {
				t.Fatalf("rm = %+v", gone)
			}
			if _, said := run(1, "rm", folder.ID); !strings.Contains(said, "nothing with this id is in the trash") {
				t.Fatalf("rm of something that is not there said %q", said)
			}
		})
	}
}
