package httpapi_test

import (
	"image/color"
	"net/http"
	"slices"
	"testing"

	"github.com/yeisme/weft/pkg/apitypes"
)

// nestedTrash is a folder with a folder in it that holds a third one, with an asset in each, one that lies in the lower
// two, and one that is also filed somewhere else.
type nestedTrash struct {
	*trashHTTP
	top, mid, low, other        apitypes.CollectionDTO
	inTop, inMid, inLow, midLow string
	shared                      string
	thrown                      apitypes.TrashResponse
	names                       map[string]string
}

func newNestedTrash(t *testing.T) *nestedTrash {
	t.Helper()
	n := &nestedTrash{trashHTTP: newTrashHTTP(t), names: map[string]string{}}
	n.top, n.other = n.folder("Top", ""), n.folder("Other", "")
	n.mid = n.folder("Mid", n.top.ID)
	n.low = n.folder("Low", n.mid.ID)
	shade := uint8(10)
	put := func(name string, folders ...string) string {
		shade += 20
		id := n.png(name, color.RGBA{shade, 200 - shade, 90, 255}, folders[0]).ID
		for _, f := range folders[1:] {
			n.file(id, f)
		}
		n.names[id] = name
		return id
	}
	n.inTop, n.inMid, n.inLow = put("top", n.top.ID), put("mid", n.mid.ID), put("low", n.low.ID)
	n.midLow, n.shared = put("midlow", n.mid.ID, n.low.ID), put("shared", n.low.ID, n.other.ID)
	for _, f := range []apitypes.CollectionDTO{n.top, n.mid, n.low, n.other} {
		n.names[f.ID] = f.Name
	}
	n.thrown = n.putIn(apitypes.TrashRequest{FolderIDs: []string{n.top.ID}, WithAssets: true})
	return n
}

// looks says what lies right inside a folder of the trash: "way > folder | folders / assets".
func (n *nestedTrash) looks(id string) string {
	n.t.Helper()
	list := n.trashList("?in=" + id)
	if list.Folder == nil || list.Folder.ID != id {
		n.t.Fatalf("the folder itself is missing: %+v", list.Folder)
	}
	out := ""
	for _, step := range list.Trail {
		out += step.Name + " > "
	}
	out += list.Folder.Name + " |"
	for _, f := range list.Folders {
		out += " " + f.Name
	}
	out += " /"
	var items []string
	for _, it := range list.Items {
		items = append(items, n.names[it.ID])
	}
	slices.Sort(items)
	for _, name := range items {
		out += " " + name
	}
	if list.Total != len(list.Folders)+len(list.Items) {
		n.t.Fatalf("total %d of %s", list.Total, out)
	}
	return out
}

func (n *nestedTrash) wants(when string, want ...string) {
	n.t.Helper()
	ids := map[string]string{"Top": n.top.ID, "Mid": n.mid.ID, "Low": n.low.ID}
	for _, line := range want {
		for name, id := range ids {
			if head, _, _ := cutLast(line); head == name {
				if got := n.looks(id); got != line {
					n.t.Fatalf("%s: %q, want %q", when, got, line)
				}
			}
		}
	}
}

// cutLast gives the name of the folder a line of looks is about.
func cutLast(line string) (name, rest string, ok bool) {
	for i := range line {
		if line[i] == '|' {
			head := line[:i-1]
			for j := len(head) - 1; j >= 0; j-- {
				if head[j] == ' ' {
					return head[j+1:], line[i:], true
				}
			}
			return head, line[i:], true
		}
	}
	return "", "", false
}

func (n *nestedTrash) entries() (out []string) {
	n.t.Helper()
	list := n.trashList("")
	for _, f := range list.Folders {
		out = append(out, f.Name)
	}
	for _, it := range list.Items {
		out = append(out, n.names[it.ID])
	}
	slices.Sort(out)
	if list.EntryCount != len(out) || int(n.facets().TrashCount) != len(out) {
		n.t.Fatalf("%d entries, %d in the facets, listed %v", list.EntryCount, n.facets().TrashCount, out)
	}
	return out
}

var asThrown = []string{"Top | Mid / top", "Top > Mid | Low / mid midlow", "Top > Mid > Low | / low midlow"}

func TestTheTrashIsLookedThroughFolderByFolder(t *testing.T) {
	n := newNestedTrash(t)
	if len(n.thrown.AssetIDs) != 4 || n.thrown.KeptAssets != 1 {
		t.Fatalf("thrown = %+v", n.thrown)
	}
	n.wants("as thrown", asThrown...)
	for id, want := range map[string][3]int{n.top.ID: {4, 2, 1}, n.mid.ID: {3, 1, 1}, n.low.ID: {2, 0, 1}} {
		f := n.trashList("?in=" + id).Folder
		if got := [3]int{f.AssetCount, f.FolderCount, f.ItemCount}; got != want || len(f.PreviewURLs) == 0 {
			t.Errorf("%s: assets, folders and what stayed = %v, want %v; %d pictures", f.Name, got, want, len(f.PreviewURLs))
		}
	}
	// A folder in use has no inside in the trash.
	n.call(http.MethodGet, "/api/v1/vault/trash?in="+n.other.ID, nil, http.StatusNotFound, nil)
}

func TestAFolderInsideTheTrashComesBackWithItsBranch(t *testing.T) {
	n := newNestedTrash(t)
	back := n.putBack(apitypes.RestoreTrashRequest{FolderIDs: []string{n.mid.ID}})
	if len(back.RestoredFolders) != 2 || back.RestoredCount != 3 {
		t.Fatalf("back = %+v", back)
	}
	// Its old parent lies in the trash, so it stands at the top, with everything as it was below.
	if mid := n.getCollection(n.mid.ID); mid.ParentID != "" || len(mid.Items) != 2 {
		t.Fatalf("mid = %+v", mid)
	}
	if low := n.getCollection(n.low.ID); low.ParentID != n.mid.ID || len(low.Items) != 3 {
		t.Fatalf("low = %+v", low)
	}
	n.wants("one branch back", "Top | / top")
	if u := n.undo(back.ChangeID); u.RestoredCount != 5 {
		t.Fatalf("undo = %+v", u)
	}
	n.wants("undone", asThrown...)
	if r := n.redo(back.ChangeID); r.RestoredCount != 5 {
		t.Fatalf("redo = %+v", r)
	}
	n.wants("done again", "Top | / top")
}

func TestDeletingABranchForGoodLeavesWhatTheRestHolds(t *testing.T) {
	n := newNestedTrash(t)
	var res apitypes.EmptyTrashResponse
	n.call(http.MethodPost, "/api/v1/vault/trash:empty", apitypes.EmptyTrashRequest{FolderIDs: []string{n.low.ID}}, http.StatusOK, &res)
	if res.AssetCount != 1 || res.FolderCount != 1 || res.FreedBytes == 0 {
		t.Fatalf("gone = %+v", res)
	}
	n.wants("the lowest is gone", "Top | Mid / top", "Top > Mid | / mid midlow")
	n.getAsset(n.shared)
}

// What goes back to the trash must be found there, also when the folder it went with is no longer in it.
func TestUndoingAPutBackNeverHidesAnything(t *testing.T) {
	n := newNestedTrash(t)
	asset := n.putBack(apitypes.RestoreTrashRequest{AssetIDs: []string{n.inTop}})
	branch := n.putBack(apitypes.RestoreTrashRequest{FolderIDs: []string{n.mid.ID}})
	n.call(http.MethodPost, "/api/v1/vault/trash:empty", apitypes.EmptyTrashRequest{FolderIDs: []string{n.top.ID}}, http.StatusOK, nil)
	if got := n.entries(); len(got) != 0 {
		t.Fatalf("left in the trash: %v", got)
	}
	n.undo(branch.ChangeID)
	if got := n.entries(); !slices.Equal(got, []string{"Mid"}) {
		t.Fatalf("the branch lies there as %v", got)
	}
	n.wants("the branch stays together", "Mid | Low / mid midlow", "Mid > Low | / low midlow")
	n.undo(asset.ChangeID)
	if got := n.entries(); !slices.Equal(got, []string{"Mid", "top"}) {
		t.Fatalf("the asset lies there as %v", got)
	}
	// Both can be put back from where they lie now.
	n.putBack(apitypes.RestoreTrashRequest{All: true})
	if got := n.entries(); len(got) != 0 {
		t.Fatalf("still in the trash: %v", got)
	}
	n.getAsset(n.inTop)
	n.getAsset(n.inLow)
}
