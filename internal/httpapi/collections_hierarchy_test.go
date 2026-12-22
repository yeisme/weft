package httpapi_test

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/yeisme/weft/pkg/apitypes"
)

func TestCollectionHierarchyCRUDAndSafety(t *testing.T) {
	srv, _ := newTestServer(t)
	tok := "test-token"

	// 1. Create root -> child -> grandchild folder chain
	rec := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/collections", tok, map[string]any{
		"name": "Root Dir", "kind": "folder", "color": "#C45B3A",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create root = %d: %s", rec.Code, rec.Body.String())
	}
	var root apitypes.CollectionDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &root)
	if root.ID == "" || root.ParentID != "" {
		t.Fatalf("unexpected root DTO: %+v", root)
	}

	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/collections", tok, map[string]any{
		"name": "Child Dir", "kind": "folder", "parent_id": root.ID,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create child = %d: %s", rec.Code, rec.Body.String())
	}
	var child apitypes.CollectionDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &child)
	if child.ParentID != root.ID {
		t.Fatalf("child.ParentID = %q, want %q", child.ParentID, root.ID)
	}

	rec = doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/collections", tok, map[string]any{
		"name": "Grandchild Dir", "kind": "folder", "parent_id": child.ID,
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("create grandchild = %d: %s", rec.Code, rec.Body.String())
	}
	var grand apitypes.CollectionDTO
	_ = json.Unmarshal(rec.Body.Bytes(), &grand)
	if grand.ParentID != child.ID {
		t.Fatalf("grand.ParentID = %q, want %q", grand.ParentID, child.ID)
	}

	// 2. Reject self-parenting and ancestor cycle with 400
	if r := doJSONReq(t, srv, http.MethodPatch, "/api/v1/vault/collections/"+root.ID, tok, map[string]any{"parent_id": root.ID}); r.Code != http.StatusBadRequest {
		t.Fatalf("self-parent status = %d, want 400", r.Code)
	}
	if r := doJSONReq(t, srv, http.MethodPatch, "/api/v1/vault/collections/"+root.ID, tok, map[string]any{"parent_id": grand.ID}); r.Code != http.StatusBadRequest {
		t.Fatalf("cycle-parent status = %d, want 400", r.Code)
	}

	// 3. Reject smart folder as parent or nested smart folder
	smRec := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/collections", tok, map[string]any{
		"name": "Smart", "kind": "smart", "query_expr": "stage:spark",
	})
	if smRec.Code != http.StatusCreated {
		t.Fatalf("create smart = %d: %s", smRec.Code, smRec.Body.String())
	}
	var smart apitypes.CollectionDTO
	_ = json.Unmarshal(smRec.Body.Bytes(), &smart)
	if r := doJSONReq(t, srv, http.MethodPost, "/api/v1/vault/collections", tok, map[string]any{
		"name": "UnderSmart", "kind": "folder", "parent_id": smart.ID,
	}); r.Code != http.StatusBadRequest {
		t.Fatalf("folder under smart status = %d, want 400", r.Code)
	}

	// 4. Move grandchild to root ("") then back under child
	if r := doJSONReq(t, srv, http.MethodPatch, "/api/v1/vault/collections/"+grand.ID, tok, map[string]any{"parent_id": ""}); r.Code != http.StatusOK {
		t.Fatalf("move to root = %d: %s", r.Code, r.Body.String())
	} else {
		var moved apitypes.CollectionDTO
		_ = json.Unmarshal(r.Body.Bytes(), &moved)
		if moved.ParentID != "" {
			t.Fatalf("moved.ParentID = %q, want empty", moved.ParentID)
		}
	}
	if r := doJSONReq(t, srv, http.MethodPatch, "/api/v1/vault/collections/"+grand.ID, tok, map[string]any{"parent_id": child.ID}); r.Code != http.StatusOK {
		t.Fatalf("re-nest under child = %d: %s", r.Code, r.Body.String())
	}

	// 5. Deleting middle folder re-parents its direct children to its own parent (root)
	if r := doJSONReq(t, srv, http.MethodDelete, "/api/v1/vault/collections/"+child.ID, tok, nil); r.Code != http.StatusOK {
		t.Fatalf("delete child = %d: %s", r.Code, r.Body.String())
	}
	getGrand := doJSONReq(t, srv, http.MethodGet, "/api/v1/vault/collections/"+grand.ID, tok, nil)
	if getGrand.Code != http.StatusOK {
		t.Fatalf("get grandchild after parent delete = %d: %s", getGrand.Code, getGrand.Body.String())
	}
	var reparented apitypes.CollectionDTO
	_ = json.Unmarshal(getGrand.Body.Bytes(), &reparented)
	if reparented.ParentID != root.ID {
		t.Fatalf("grandchild ParentID after middle delete = %q, want %q", reparented.ParentID, root.ID)
	}
}
