package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	api "github.com/yeisme/weft/pkg/apitypes"
)

type entitySchema struct{ kind, table, columns string }

var syncEntities = []entitySchema{
	{"asset", "assets", "blob_sha256 kind slot view_id title note summary excerpt language stage rating source_type source_url rights sensitivity qa_status source_label"},
	{"project", "creator_projects", "slug title summary stage markdown_doc cover_asset_id license_tier price_cents currency sales_count revenue_cents export_count showcase_url tags_json"},
	{"topic", "topics", "slug name description color icon status cover_asset_id tags_json sort_order"},
	{"topic_module", "topic_modules", "topic_id project_id name summary kind status sort_order asset_ids_json tags_json"},
	{"task", "creator_tasks", "title description_md status priority due_at topic_id module_id project_id asset_ids_json tags_json assignee_kind assignee_agent_id source_md_line sort_order"},
	{"canvas_node", "canvas_nodes", "board_id kind ref_id title body_md x y w h color collapsed z_index meta_json"},
}

func schemaFor(kind string) (entitySchema, error) {
	for _, s := range syncEntities {
		if s.kind == kind {
			return s, nil
		}
	}
	return entitySchema{}, invalidIdentity("unsupported sync entity")
}

const tickSQL = "UPDATE sync_devices SET clock_value=max(clock_value+1,CAST(unixepoch('subsec')*1000 AS INTEGER)<<16) WHERE id='local'; UPDATE sync_devices SET last_hlc=printf('%016x-%04x-%s',clock_value>>16,clock_value&65535,device_id) WHERE id='local';"

// The triggers run in the originating writer's transaction, including writes by
// the CLI and imports. The same views supply snapshots during remote merges.
func installSyncJournal(ctx context.Context, db *sql.DB) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var installed int
	if err = tx.QueryRowContext(ctx, "SELECT count(*) FROM sqlite_master WHERE name='sync_task_insert'").Scan(&installed); err != nil {
		return err
	}
	if installed != 0 {
		var regionTrig int
		if err = tx.QueryRowContext(ctx, "SELECT count(*) FROM sqlite_master WHERE name='sync_asset_region_insert'").Scan(&regionTrig); err != nil {
			return err
		}
		if regionTrig != 0 {
			return tx.Commit()
		}
		assetSchema := syncEntities[0]
		if _, err = tx.ExecContext(ctx, "DROP VIEW IF EXISTS sync_view_asset"); err != nil {
			return err
		}
		if _, err = tx.ExecContext(ctx, buildSyncViewSQL(assetSchema)); err != nil {
			return err
		}
		for _, item := range []struct{ action, id string }{{"INSERT", "NEW.asset_id"}, {"DELETE", "OLD.asset_id"}, {"UPDATE", "NEW.asset_id"}} {
			q := buildSyncTriggerSQL(assetSchema, "sync_view_asset", item.action, "asset_regions", item.id, "region_"+strings.ToLower(item.action))
			if _, err = tx.ExecContext(ctx, q); err != nil {
				return fmt.Errorf("install asset region journal: %w", err)
			}
		}
		return tx.Commit()
	}
	for _, s := range syncEntities {
		view := "sync_view_" + s.kind
		if _, err = tx.ExecContext(ctx, buildSyncViewSQL(s)); err != nil {
			return err
		}
		triggers := []struct{ action, table, id, suffix string }{{"INSERT", s.table, "NEW.id", "insert"}, {"UPDATE", s.table, "NEW.id", "update"}, {"DELETE", s.table, "OLD.id", "delete"}}
		if s.kind == "asset" {
			for _, item := range []struct{ action, id string }{{"INSERT", "NEW.asset_id"}, {"DELETE", "OLD.asset_id"}, {"UPDATE", "NEW.asset_id"}} {
				triggers = append(triggers, struct{ action, table, id, suffix string }{item.action, "asset_tags", item.id, "tag_" + strings.ToLower(item.action)})
			}
			for _, item := range []struct{ action, id string }{{"INSERT", "NEW.asset_id"}, {"DELETE", "OLD.asset_id"}, {"UPDATE", "NEW.asset_id"}} {
				triggers = append(triggers, struct{ action, table, id, suffix string }{item.action, "asset_regions", item.id, "region_" + strings.ToLower(item.action)})
			}
		}
		if s.kind == "project" {
			for _, item := range []struct{ action, id string }{{"INSERT", "NEW.project_id"}, {"DELETE", "OLD.project_id"}, {"UPDATE", "NEW.project_id"}} {
				triggers = append(triggers, struct{ action, table, id, suffix string }{item.action, "project_assets", item.id, "link_" + strings.ToLower(item.action)})
			}
		}
		for _, t := range triggers {
			q := buildSyncTriggerSQL(s, view, t.action, t.table, t.id, t.suffix)
			if _, err = tx.ExecContext(ctx, q); err != nil {
				return fmt.Errorf("install %s journal: %w", s.kind, err)
			}
		}
		// Seed the existing entities once without changing their business columns.
		if _, err = tx.ExecContext(ctx, "UPDATE "+s.table+" SET id=id"); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func buildSyncViewSQL(s entitySchema) string {
	pairs := []string{}
	for _, col := range strings.Fields(s.columns) {
		pairs = append(pairs, "'"+col+"',"+col)
	}
	where := ""
	if s.kind == "asset" {
		pairs = append(pairs, "'tags',json((SELECT json_group_array(json_object('ns',ns,'value',value) ORDER BY ns,value) FROM asset_tags WHERE asset_id=assets.id))")
		pairs = append(pairs, "'regions',json((SELECT json_group_array(json_object('id',id,'kind',kind,'x',x,'y',y,'w',w,'h',h,'label',label,'note',note,'color_hex',color_hex,'tags_json',tags_json,'linked_ref',linked_ref) ORDER BY created_at,id) FROM asset_regions WHERE asset_id=assets.id AND deleted_at IS NULL))")
		where = " WHERE deleted_at IS NULL"
	}
	if s.kind == "project" {
		pairs = append(pairs, "'assets',json((SELECT json_group_array(json_object('asset_id',asset_id,'role',role,'position',position) ORDER BY asset_id) FROM project_assets WHERE project_id=creator_projects.id))")
	}
	return "CREATE VIEW sync_view_" + s.kind + " AS SELECT id,json_object(" + strings.Join(pairs, ",") + ") AS fields FROM " + s.table + where
}

func buildSyncTriggerSQL(s entitySchema, view, action, table, idExpr, suffix string) string {
	fields := "(SELECT fields FROM " + view + " WHERE id=" + idExpr + ")"
	prev := " FROM sync_oplog WHERE accepted=1 AND entity_kind='" + s.kind + "' AND entity_id=" + idExpr + " ORDER BY seq DESC LIMIT 1)"
	hashes := "'[]'"
	if s.kind == "asset" {
		hashes = "CASE WHEN " + fields + " IS NULL THEN '[]' ELSE json_array(json_extract(" + fields + ",'$.blob_sha256')) END"
	}
	return fmt.Sprintf(`CREATE TRIGGER sync_%s_%s AFTER %s ON %s
WHEN (SELECT capture_paused FROM sync_devices WHERE id='local')=0 AND COALESCE(%s,'null')<>COALESCE((SELECT fields_json%s,'null')
BEGIN %s
INSERT INTO sync_oplog(op_id,entity_kind,entity_id,op_type,device_id,hlc,base_hlc,base_fields_json,fields_json,blob_hashes_json,created_at)
SELECT lower(hex(randomblob(16))),'%s',%s,CASE WHEN %s IS NULL THEN 'delete' ELSE 'upsert' END,device_id,last_hlc,COALESCE((SELECT hlc%s,''),COALESCE((SELECT fields_json%s,'null'),COALESCE(%s,'null'),%s,strftime('%%Y-%%m-%%dT%%H:%%M:%%fZ','now') FROM sync_devices WHERE id='local'; END`,
		s.kind, suffix, action, table, fields, prev, tickSQL, s.kind, idExpr, fields, prev, prev, fields, hashes)
}
func SyncSnapshot(ctx context.Context, tx *sql.Tx, kind, id string) (map[string]any, error) {
	s, err := schemaFor(kind)
	if err != nil {
		return nil, err
	}
	var raw string
	err = tx.QueryRowContext(ctx, "SELECT fields FROM sync_view_"+s.kind+" WHERE id=?", id).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var fields map[string]any
	err = json.Unmarshal([]byte(raw), &fields)
	return fields, err
}

// ApplySyncSnapshot accepts only whitelisted business columns. Timestamps,
// revision, FTS and normalized asset tags remain local store responsibilities.
func ApplySyncSnapshot(ctx context.Context, tx *sql.Tx, kind, id string, f map[string]any) error {
	s, err := schemaFor(kind)
	if err != nil {
		return err
	}
	if kind == "asset" {
		if _, err = tx.ExecContext(ctx, "DELETE FROM asset_fts WHERE rowid=(SELECT rowid FROM assets WHERE id=?)", id); err != nil {
			return err
		}
	}
	if f == nil {
		if kind == "asset" {
			_, err = tx.ExecContext(ctx, "UPDATE assets SET deleted_at=?,updated_at=?,revision=revision+1 WHERE id=?", stamp(), stamp(), id)
		} else {
			_, err = tx.ExecContext(ctx, "DELETE FROM "+s.table+" WHERE id=?", id)
		}
		return err
	}
	if err = domain.ValidatePublicData(f); err != nil {
		return err
	}
	allowed := map[string]bool{}
	columns := []string{"id", "created_at", "updated_at"}
	values := []any{id, stamp(), stamp()}
	updates := []string{"updated_at=excluded.updated_at"}
	for _, col := range strings.Fields(s.columns) {
		allowed[col] = true
		if val, ok := f[col]; ok {
			columns = append(columns, col)
			values = append(values, val)
			updates = append(updates, col+"=excluded."+col)
		}
	}
	if kind == "asset" {
		allowed["tags"] = true
		allowed["regions"] = true
		updates = append(updates, "deleted_at=NULL", "revision=revision+1")
	}
	if kind == "project" {
		allowed["assets"] = true
		updates = append(updates, "revision=revision+1")
	}
	for col := range f {
		if !allowed[col] {
			return invalidIdentity("unsupported sync field")
		}
	}
	marks := strings.TrimRight(strings.Repeat("?,", len(values)), ",")
	if _, err = tx.ExecContext(ctx, "INSERT INTO "+s.table+"("+strings.Join(columns, ",")+") VALUES("+marks+") ON CONFLICT(id) DO UPDATE SET "+strings.Join(updates, ","), values...); err != nil {
		return err
	}
	if kind == "project" {
		if _, err = tx.ExecContext(ctx, "DELETE FROM project_assets WHERE project_id=?", id); err != nil {
			return err
		}
		var items []struct {
			AssetID  string `json:"asset_id"`
			Role     string
			Position float64
		}
		raw, err := json.Marshal(f["assets"])
		if err != nil {
			return err
		}
		if json.Unmarshal(raw, &items) != nil {
			return invalidIdentity("invalid project asset links")
		}
		for _, item := range items {
			if _, err = tx.ExecContext(ctx, "INSERT INTO project_assets(project_id,asset_id,role,position,added_at) VALUES(?,?,?,?,?)", id, item.AssetID, item.Role, item.Position, stamp()); err != nil {
				return err
			}
		}
	}
	if kind != "asset" {
		return nil
	}
	if _, err = tx.ExecContext(ctx, "DELETE FROM asset_tags WHERE asset_id=?", id); err != nil {
		return err
	}
	var tags []domain.AssetTag
	data, err := json.Marshal(f["tags"])
	if err != nil {
		return err
	}
	if err = json.Unmarshal(data, &tags); err != nil {
		return invalidIdentity("invalid sync tags")
	}
	tags, err = validateAndDedupeTags(tags)
	if err != nil {
		return err
	}
	for _, t := range tags {
		if _, err = tx.ExecContext(ctx, "INSERT INTO asset_tags(asset_id,ns,value) VALUES(?,?,?)", id, t.NS, t.Value); err != nil {
			return err
		}
	}
	if _, err = tx.ExecContext(ctx, "INSERT INTO asset_fts(rowid,title,note,tags) SELECT rowid,title,trim(note||' '||summary||' '||excerpt),? FROM assets WHERE id=?", formatTagsForFTS(tags), id); err != nil {
		return err
	}
	if rawRegions, hasRegions := f["regions"]; hasRegions && rawRegions != nil {
		if _, err = tx.ExecContext(ctx, "DELETE FROM asset_regions WHERE asset_id=?", id); err != nil {
			return err
		}
		var regions []struct {
			ID        string  `json:"id"`
			Kind      string  `json:"kind"`
			X         float64 `json:"x"`
			Y         float64 `json:"y"`
			W         float64 `json:"w"`
			H         float64 `json:"h"`
			Label     string  `json:"label"`
			Note      string  `json:"note"`
			ColorHex  string  `json:"color_hex"`
			TagsJSON  string  `json:"tags_json"`
			LinkedRef string  `json:"linked_ref"`
		}
		rdata, err := json.Marshal(rawRegions)
		if err != nil {
			return err
		}
		if err = json.Unmarshal(rdata, &regions); err != nil {
			return invalidIdentity("invalid sync regions")
		}
		ts := stamp()
		for _, rg := range regions {
			rk := domain.AssetRegionKind(rg.Kind)
			if rk == "" {
				rk = domain.RegionKindRect
			}
			if rk == domain.RegionKindPin {
				rg.W, rg.H = 0, 0
			}
			if err = domain.ValidateRegionGeometry(rk, rg.X, rg.Y, rg.W, rg.H); err != nil {
				return err
			}
			normHex, ok := domain.NormalizeColorHex(rg.ColorHex)
			if !ok {
				return invalidIdentity("invalid sync region color")
			}
			linkedRef, err := validateRegionLinkedRef(rg.LinkedRef)
			if err != nil {
				return err
			}
			tagsJSON := strings.TrimSpace(rg.TagsJSON)
			if tagsJSON == "" {
				tagsJSON = "[]"
			}
			var parsedTags []string
			if err = json.Unmarshal([]byte(tagsJSON), &parsedTags); err != nil {
				return invalidIdentity("invalid sync region tags")
			}
			normTags, err := normalizeRegionTags(parsedTags)
			if err != nil {
				return err
			}
			rid := strings.TrimSpace(rg.ID)
			if rid == "" {
				rid = NewAssetRegionID()
			}
			if _, err = tx.ExecContext(ctx,
				`INSERT INTO asset_regions(id,asset_id,kind,x,y,w,h,label,note,color_hex,tags_json,linked_ref,revision,created_at,updated_at,deleted_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,1,?,?,NULL)`,
				rid, id, string(rk), rg.X, rg.Y, rg.W, rg.H, strings.TrimSpace(rg.Label), strings.TrimSpace(rg.Note), normHex, marshalRegionTags(normTags), linkedRef, ts, ts,
			); err != nil {
				return err
			}
		}
	}
	return nil
}

const opColumns = "seq,op_id,entity_kind,entity_id,op_type,device_id,user_id,hlc,base_hlc,fields_json,base_fields_json,blob_hashes_json,created_at"

func scanOp(r rowScanner) (v api.SyncOpDTO, err error) {
	var fields, base, hash string
	err = r.Scan(&v.Seq, &v.OpID, &v.EntityKind, &v.EntityID, &v.OpType, &v.DeviceID, &v.UserID, &v.HLC, &v.BaseHLC, &fields, &base, &hash, &v.CreatedAt)
	if err != nil {
		return
	}
	for _, item := range []struct {
		src  string
		dest any
	}{{fields, &v.Fields}, {base, &v.BaseFields}, {hash, &v.BlobHashes}} {
		if err = json.Unmarshal([]byte(item.src), item.dest); err != nil {
			return
		}
	}
	return
}
func (s *Store) SyncOps(ctx context.Context, since int64, limit int) ([]api.SyncOpDTO, error) {
	return readList(ctx, s.db, scanOp, "SELECT "+opColumns+" FROM sync_oplog WHERE seq>? ORDER BY seq LIMIT ?", since, limit)
}
func InsertSyncOp(ctx context.Context, tx *sql.Tx, v api.SyncOpDTO, accepted bool) error {
	fields, e := json.Marshal(v.Fields)
	if e != nil {
		return e
	}
	base, e := json.Marshal(v.BaseFields)
	if e != nil {
		return e
	}
	hash, e := json.Marshal(v.BlobHashes)
	if e != nil {
		return e
	}
	_, e = tx.ExecContext(ctx, "INSERT INTO sync_oplog(op_id,entity_kind,entity_id,op_type,device_id,user_id,hlc,base_hlc,fields_json,base_fields_json,blob_hashes_json,created_at,accepted) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)", v.OpID, v.EntityKind, v.EntityID, v.OpType, v.DeviceID, v.UserID, v.HLC, v.BaseHLC, string(fields), string(base), string(hash), v.CreatedAt, accepted)
	return e
}

const peerCols = "id,device_id,user_id,name,platform,mode,endpoint_url,lan_host,lan_port,last_hlc,last_sync_at,state,created_at,updated_at"

func scanPeer(row rowScanner) (v api.SyncDeviceDTO, err error) {
	err = missingRow(row.Scan(&v.ID, &v.DeviceID, &v.UserID, &v.Name, &v.Platform, &v.Mode, &v.EndpointURL, &v.LANHost, &v.LANPort, &v.LastHLC, &v.LastSyncAt, &v.State, &v.CreatedAt, &v.UpdatedAt))
	return
}
func (s *Store) Peer(ctx context.Context, id string) (api.SyncDeviceDTO, error) {
	return scanPeer(s.db.QueryRowContext(ctx, "SELECT "+peerCols+" FROM sync_devices WHERE id=? OR device_id=?", id, id))
}
func (s *Store) Peers(ctx context.Context) ([]api.SyncDeviceDTO, error) {
	return readList(ctx, s.db, scanPeer, "SELECT "+peerCols+" FROM sync_devices WHERE id<>'local' AND state<>'revoked' ORDER BY name,id")
}
func (s *Store) SavePeer(ctx context.Context, v api.SyncDeviceDTO) (api.SyncDeviceDTO, error) {
	if !domain.ValidSlug(v.DeviceID) || len(v.DeviceID) > 50 || v.Name == "" {
		return v, invalidIdentity("device id and name required")
	}
	if v.Mode == "" {
		v.Mode = "lan_peer"
	}
	now := stamp()
	return scanPeer(s.db.QueryRowContext(ctx, "INSERT INTO sync_devices(id,device_id,user_id,name,platform,mode,endpoint_url,state,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'paired',?,?) ON CONFLICT(device_id) DO UPDATE SET name=excluded.name,platform=excluded.platform,mode=excluded.mode,endpoint_url=excluded.endpoint_url,state='paired',updated_at=excluded.updated_at WHERE sync_devices.id<>'local' RETURNING "+peerCols, "peer-"+NewULID(), v.DeviceID, v.UserID, v.Name, v.Platform, v.Mode, v.EndpointURL, now, now))
}

const conflictCols = "id,entity_kind,entity_id,entity_title,field_names_json,local_hlc,remote_hlc,remote_device_id,remote_device_name,local_snapshot_json,remote_snapshot_json,base_snapshot_json,status,resolved_at,created_at"

func scanConflict(row rowScanner) (v api.SyncConflictDTO, err error) {
	var fields, local, remote, base string
	err = missingRow(row.Scan(&v.ID, &v.EntityKind, &v.EntityID, &v.EntityTitle, &fields, &v.LocalHLC, &v.RemoteHLC, &v.RemoteDeviceID, &v.RemoteDeviceName, &local, &remote, &base, &v.Status, &v.ResolvedAt, &v.CreatedAt))
	if err != nil {
		return
	}
	for _, item := range []struct {
		s string
		d any
	}{{fields, &v.FieldNames}, {local, &v.LocalSnapshot}, {remote, &v.RemoteSnapshot}, {base, &v.BaseSnapshot}} {
		if err = json.Unmarshal([]byte(item.s), item.d); err != nil {
			return
		}
	}
	return
}
func (s *Store) Conflicts(ctx context.Context, status string) ([]api.SyncConflictDTO, error) {
	return readList(ctx, s.db, scanConflict, "SELECT "+conflictCols+" FROM sync_conflicts WHERE status='open' OR ?='all' ORDER BY created_at DESC,id", status)
}
func ReadConflict(ctx context.Context, tx *sql.Tx, id string) (api.SyncConflictDTO, error) {
	return scanConflict(tx.QueryRowContext(ctx, "SELECT "+conflictCols+" FROM sync_conflicts WHERE id=?", id))
}
