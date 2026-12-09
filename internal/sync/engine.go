package sync

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"maps"
	"net"
	"net/http"
	"net/url"
	"os"
	"reflect"
	"runtime"
	"strconv"
	"strings"
	stdsync "sync"
	"time"

	"github.com/yeisme/weft/internal/agent"
	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/events"
	"github.com/yeisme/weft/internal/vault/cas"
	"github.com/yeisme/weft/internal/vault/store"
	api "github.com/yeisme/weft/pkg/apitypes"
)

type Engine struct {
	Store                                *store.Store
	CAS                                  *cas.Store
	creds                                *agent.Credentials
	client                               *http.Client
	hub                                  events.Publisher
	Mode, Version, ListenAddr, PublicURL string
	Changed                              func(context.Context, string, string)
	pairMu                               stdsync.Mutex
	configMu                             stdsync.Mutex
	LANHandler                           http.Handler
	lanHTTP                              *http.Server
	lanURL                               string
	lanMu                                stdsync.Mutex
	lan                                  *net.UDPConn
	discovered                           map[string]discovery
}

func New(st *store.Store, cs *cas.Store, c *agent.Credentials, h events.Publisher, client *http.Client) *Engine {
	hc := http.Client{Timeout: 60 * time.Second}
	if client != nil {
		hc = *client
	}
	hc.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return &Engine{Store: st, CAS: cs, creds: c, hub: h, client: &hc, Mode: "embedded", Version: api.ReleaseVersion, discovered: make(map[string]discovery)}
}
func (e *Engine) emit(ctx context.Context, t domain.EventType, v any) {
	if e.hub != nil {
		_, _ = e.hub.Publish(ctx, t, v)
	}
}
func (e *Engine) Info(ctx context.Context) (v api.RuntimeInfoDTO, err error) {
	v.Mode, v.Platform, v.Version, v.ListenAddr, v.PublicURL = e.Mode, runtime.GOOS, e.Version, e.ListenAddr, e.PublicURL
	e.lanMu.Lock()
	if e.lanURL != "" {
		v.PublicURL = e.lanURL
	}
	e.lanMu.Unlock()
	err = e.Store.DB().QueryRowContext(ctx, `SELECT device_id,name,lan_enabled,lan_port,hub_url,last_hlc,last_sync_at,
 (SELECT count(*) FROM sync_devices WHERE id<>'local' AND state<>'revoked'),(SELECT count(*) FROM sync_devices WHERE id<>'local' AND state='online'),(SELECT count(*) FROM sync_conflicts WHERE status='open') FROM sync_devices WHERE id='local'`).Scan(&v.DeviceID, &v.DeviceName, &v.LANSyncEnabled, &v.LANPort, &v.SyncHubURL, &v.LastHLC, &v.LastSyncAt, &v.PeerCount, &v.OnlinePeers, &v.OpenConflicts)
	return
}
func ValidEndpoint(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && (u.Scheme == "http" || u.Scheme == "https") && u.Hostname() != "" && u.User == nil && u.RawQuery == "" && u.Fragment == "" && (u.Path == "" || u.Path == "/")
}
func (e *Engine) Configure(ctx context.Context, v api.RuntimeInfoDTO) error {
	e.configMu.Lock()
	defer e.configMu.Unlock()
	old, err := e.Info(ctx)
	if err != nil {
		return err
	}
	if err := domain.ValidatePublicData([]string{v.DeviceName, v.SyncHubURL}); err != nil {
		return err
	}
	if v.LANPort < 1 || v.LANPort > 65535 || strings.TrimSpace(v.DeviceName) == "" || v.SyncHubURL != "" && !ValidEndpoint(v.SyncHubURL) {
		return invalid("invalid sync configuration")
	}
	if err := e.startLAN(ctx, v); err != nil {
		return err
	}
	_, err = e.Store.DB().ExecContext(ctx, "UPDATE sync_devices SET name=?,lan_port=?,lan_enabled=?,hub_url=?,updated_at=? WHERE id='local'", v.DeviceName, v.LANPort, v.LANSyncEnabled, v.SyncHubURL, now())
	if err == nil {
		e.emit(ctx, domain.EventSyncStatus, map[string]any{"device_id": old.DeviceID, "lan_sync_enabled": v.LANSyncEnabled})
	} else {
		_ = e.startLAN(context.Background(), old)
	}
	return err
}
func now() string { return time.Now().UTC().Format(time.RFC3339Nano) }
func (e *Engine) Peers(ctx context.Context) ([]api.SyncDeviceDTO, error) {
	ps, err := e.Store.Peers(ctx)
	if err != nil {
		return nil, err
	}
	for i := range ps {
		ps[i].HasKey, err = e.creds.HasToken("sync-hmac-" + ps[i].DeviceID)
		if err != nil {
			return nil, err
		}
	}
	return ps, nil
}
func (e *Engine) AddPeer(ctx context.Context, p api.SyncDeviceDTO, key string) (api.SyncDeviceDTO, error) {
	if !ValidEndpoint(p.EndpointURL) || !domain.ValidSlug(p.DeviceID) || len(p.DeviceID) > 50 {
		return p, invalid("invalid peer endpoint or device id")
	}
	if err := domain.ValidatePublicData(p, key); err != nil {
		return p, err
	}
	p, err := e.Store.SavePeer(ctx, p)
	if err != nil {
		return p, err
	}
	if key != "" {
		if err = e.creds.SetToken("sync-hmac-"+p.DeviceID, key); err != nil {
			return p, err
		}
	}
	p.HasKey, err = e.creds.HasToken("sync-hmac-" + p.DeviceID)
	if err == nil {
		e.emit(ctx, domain.EventSyncStatus, p)
	}
	return p, err
}
func (e *Engine) Revoke(ctx context.Context, id string) error {
	p, err := e.Store.Peer(ctx, id)
	if err != nil {
		return err
	}
	if p.ID == "local" {
		return invalid("cannot revoke local device")
	}
	_, err = e.Store.DB().ExecContext(ctx, "UPDATE sync_devices SET state='revoked',updated_at=? WHERE id=?", now(), p.ID)
	if err != nil {
		return err
	}
	err = e.creds.DeleteToken("sync-hmac-" + p.DeviceID)
	e.emit(ctx, domain.EventSyncStatus, map[string]string{"id": p.ID, "state": "revoked"})
	return err
}
func (e *Engine) key(ctx context.Context, id string) (string, error) {
	p, err := e.Store.Peer(ctx, id)
	if err != nil || p.ID == "local" || p.State == "revoked" {
		return "", invalid("unknown or revoked peer")
	}
	key, err := e.creds.GetToken("sync-hmac-" + p.DeviceID)
	if err != nil || key == "" {
		return "", invalid("peer requires pairing")
	}
	return key, nil
}
func signature(key, method, path, device, stamp, digest string) string {
	m := hmac.New(sha256.New, []byte(key))
	fmt.Fprintf(m, "%s\n%s\n%s\n%s\n%s", method, path, device, stamp, digest)
	return hex.EncodeToString(m.Sum(nil))
}
func Digest(data []byte) string { v := sha256.Sum256(data); return hex.EncodeToString(v[:]) }
func (e *Engine) Verify(r *http.Request, digest string) bool {
	id := r.Header.Get("X-Weft-Device")
	stamp := r.Header.Get("X-Weft-Sync-Time")
	n, err := strconv.ParseInt(stamp, 10, 64)
	t := time.Now().Unix()
	if err != nil || n < t-300 || n > t+300 {
		return false
	}
	key, err := e.key(r.Context(), id)
	if err != nil {
		return false
	}
	want := signature(key, r.Method, r.URL.EscapedPath(), id, stamp, digest)
	return hmac.Equal([]byte(want), []byte(r.Header.Get("X-Weft-Sync-Sig")))
}
func (e *Engine) call(ctx context.Context, p api.SyncDeviceDTO, method, path string, r io.Reader, digest, mime string) (*http.Response, error) {
	key, err := e.key(ctx, p.DeviceID)
	if err != nil {
		return nil, err
	}
	info, err := e.Info(ctx)
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, method, strings.TrimRight(p.EndpointURL, "/")+path, r)
	if err != nil {
		return nil, err
	}
	stamp := strconv.FormatInt(time.Now().Unix(), 10)
	req.Header.Set("X-Weft-Device", info.DeviceID)
	req.Header.Set("X-Weft-Sync-Time", stamp)
	req.Header.Set("X-Weft-Sync-Sig", signature(key, method, path, info.DeviceID, stamp, digest))
	req.Header.Set("Content-Type", mime)
	return e.client.Do(req)
}
func (e *Engine) PutBlob(ctx context.Context, hash, mime string, r io.Reader) error {
	if !cas.IsValidSHA256(hash) {
		return invalid("invalid blob hash")
	}
	// Stage and authenticate the complete payload before publishing it into CAS.
	f, err := os.CreateTemp("", "weft-sync-blob-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	defer f.Close()
	h := sha256.New()
	n, err := io.Copy(io.MultiWriter(h, f), io.LimitReader(r, e.CAS.MaxBytes()+1))
	if err != nil {
		return err
	}
	if n > e.CAS.MaxBytes() || hex.EncodeToString(h.Sum(nil)) != hash {
		return invalid("blob size or digest mismatch")
	}
	if _, err = f.Seek(0, 0); err != nil {
		return err
	}
	hints := map[string]string{"text/html": "blob.html", "text/markdown": "blob.md", "image/svg+xml": "blob.svg", "application/json": "blob.json", "audio/webm": "blob.weba", "audio/mp4": "blob.m4a"}
	hint := hints[mime]
	if hint == "" {
		hint = "blob.txt"
	}
	b, err := e.CAS.PutMedia(f, hint)
	if err != nil {
		return err
	}
	_, err = e.Store.DB().ExecContext(ctx, "INSERT OR IGNORE INTO blobs(sha256,size,mime,media_kind,width,height,duration_ms,created_at) VALUES(?,?,?,?,?,?,?,?)", b.SHA256, b.Size, b.MIME, b.MediaKind, b.Width, b.Height, b.DurationMS, now())
	return err
}
func (e *Engine) transfer(ctx context.Context, p api.SyncDeviceDTO, ops []api.SyncOpDTO, push bool) (int, error) {
	count := 0
	seen := map[string]bool{}
	for _, op := range ops {
		for _, hash := range op.BlobHashes {
			if seen[hash] {
				continue
			}
			seen[hash] = true
			if !cas.IsValidSHA256(hash) {
				return count, invalid("invalid blob hash")
			}
			path := "/api/v1/sync/blobs/" + hash
			if push {
				resp, err := e.call(ctx, p, "HEAD", path, nil, Digest(nil), "")
				if err != nil {
					return count, err
				}
				resp.Body.Close()
				if resp.StatusCode == 200 {
					continue
				}
				if resp.StatusCode != 404 {
					return count, invalid("peer blob check failed")
				}
				b, err := e.Store.GetBlob(ctx, hash)
				if err != nil {
					return count, err
				}
				f, err := e.CAS.OpenObject(hash)
				if err != nil {
					return count, err
				}
				resp, err = e.call(ctx, p, "PUT", path, f, hash, b.MIME)
				f.Close()
				if err != nil {
					return count, err
				}
				resp.Body.Close()
				if resp.StatusCode/100 != 2 {
					return count, invalid("peer rejected blob")
				}
			} else {
				if e.CAS.Exists(hash) {
					if _, err := e.Store.GetBlob(ctx, hash); err == nil {
						continue
					}
				}
				resp, err := e.call(ctx, p, "GET", path, nil, Digest(nil), "")
				if err != nil {
					return count, err
				}
				if resp.StatusCode != 200 {
					resp.Body.Close()
					return count, invalid("peer blob unavailable")
				}
				err = e.PutBlob(ctx, hash, resp.Header.Get("X-Weft-Blob-Type"), resp.Body)
				resp.Body.Close()
				if err != nil {
					return count, err
				}
			}
			count++
		}
	}
	return count, nil
}

const pageSize = 100

func (e *Engine) Exchange(ctx context.Context, r api.SyncExchangeRequest) (out api.SyncExchangeResponse, err error) {
	if r.SinceSeq < 0 || len(r.Ops) > pageSize {
		return out, invalid("invalid exchange page")
	}
	out.Applied, out.AutoMerged, out.ConflictsCreated, err = e.apply(ctx, r.Ops)
	if err != nil {
		return
	}
	out.Ops, err = e.Store.SyncOps(ctx, r.SinceSeq, pageSize+1)
	if err != nil {
		return
	}
	if len(out.Ops) > pageSize {
		out.More = true
		out.Ops = out.Ops[:pageSize]
	}
	if r.DeviceID != "" {
		_, err = e.Store.DB().ExecContext(ctx, "UPDATE sync_devices SET last_sync_at=?,state='online',updated_at=? WHERE device_id=? AND id<>'local' AND state<>'revoked'", now(), now(), r.DeviceID)
		if err != nil {
			return
		}
		if _, err = e.Store.DB().ExecContext(ctx, "UPDATE sync_devices SET last_sync_at=? WHERE id='local'", now()); err != nil {
			return
		}
		e.emit(ctx, domain.EventSyncStatus, map[string]any{"device_id": r.DeviceID, "applied": out.Applied})
	}
	info, err := e.Info(ctx)
	out.DeviceID, out.ServerHLC = info.DeviceID, info.LastHLC
	return
}
func (e *Engine) Sync(ctx context.Context, id string) (out api.SyncResultDTO, err error) {
	p, err := e.Store.Peer(ctx, id)
	if err != nil {
		return out, err
	}
	if _, err = e.key(ctx, p.DeviceID); err != nil {
		return out, err
	}
	defer func() {
		if err != nil {
			_, _ = e.Store.DB().ExecContext(context.WithoutCancel(ctx), "UPDATE sync_devices SET state='offline' WHERE id=? AND state<>'revoked'", p.ID)
			e.emit(context.WithoutCancel(ctx), domain.EventSyncStatus, map[string]string{"id": p.ID, "state": "offline"})
		}
	}()
	info, err := e.Info(ctx)
	if err != nil {
		return out, err
	}
	var send, receive int64
	if err = e.Store.DB().QueryRowContext(ctx, "SELECT send_seq,receive_seq FROM sync_devices WHERE id=?", p.ID).Scan(&send, &receive); err != nil {
		return out, err
	}
	for {
		ops, err := e.Store.SyncOps(ctx, send, pageSize)
		if err != nil {
			return out, err
		}
		push := []api.SyncOpDTO{}
		for _, op := range ops {
			if op.DeviceID != p.DeviceID {
				push = append(push, op)
			}
		}
		n, err := e.transfer(ctx, p, push, true)
		out.BlobsTransferred += n
		if err != nil {
			return out, err
		}
		data, err := json.Marshal(api.SyncExchangeRequest{DeviceID: info.DeviceID, SinceSeq: receive, Ops: push})
		if err != nil {
			return out, err
		}
		resp, err := e.call(ctx, p, "POST", "/api/v1/sync/exchange", bytes.NewReader(data), Digest(data), "application/json")
		if err != nil {
			return out, err
		}
		if resp.StatusCode != 200 {
			resp.Body.Close()
			return out, invalid("peer rejected sync exchange")
		}
		var result api.SyncExchangeResponse
		err = json.NewDecoder(io.LimitReader(resp.Body, 64<<20)).Decode(&result)
		resp.Body.Close()
		if err != nil || result.DeviceID != p.DeviceID || len(result.Ops) > pageSize || result.More && len(result.Ops) == 0 {
			return out, invalid("invalid exchange response")
		}
		for _, op := range result.Ops {
			if op.Seq <= receive {
				return out, invalid("invalid peer cursor")
			}
			receive = op.Seq
		}
		n, err = e.transfer(ctx, p, result.Ops, false)
		out.BlobsTransferred += n
		if err != nil {
			return out, err
		}
		applied, merged, conflicts, err := e.apply(ctx, result.Ops)
		if err != nil {
			return out, err
		}
		out.Pulled += applied
		out.Pushed += result.Applied
		out.ConflictsCreated += conflicts + result.ConflictsCreated
		out.AutoMerged += merged + result.AutoMerged
		if len(ops) > 0 {
			send = ops[len(ops)-1].Seq
		}
		t := now()
		_, err = e.Store.DB().ExecContext(ctx, "UPDATE sync_devices SET send_seq=max(send_seq,?),receive_seq=max(receive_seq,?),last_sync_at=?,last_hlc=?,state='online' WHERE id=? AND state<>'revoked'", send, receive, t, result.ServerHLC, p.ID)
		if err != nil {
			return out, err
		}
		if _, err = e.Store.DB().ExecContext(ctx, "UPDATE sync_devices SET last_sync_at=? WHERE id='local'", t); err != nil {
			return out, err
		}
		if len(ops) < pageSize && !result.More {
			break
		}
	}
	out.Peer, err = e.Store.Peer(ctx, id)
	out.Peer.HasKey = true
	if err != nil {
		return out, err
	}
	info, err = e.Info(ctx)
	out.LastHLC = info.LastHLC
	e.emit(ctx, domain.EventSyncStatus, out)
	return out, err
}
func (e *Engine) transaction(ctx context.Context, fn func(*sql.Tx) error) error {
	if e.Store.ReadOnly() {
		return domain.NewError(domain.ErrLocked, "read-only vault")
	}
	tx, err := e.Store.DB().BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, "UPDATE sync_devices SET capture_paused=1 WHERE id='local'"); err != nil {
		return err
	}
	if err = fn(tx); err != nil {
		return err
	}
	if _, err = tx.ExecContext(ctx, "UPDATE sync_devices SET capture_paused=0 WHERE id='local'"); err != nil {
		return err
	}
	return tx.Commit()
}
func head(ctx context.Context, tx *sql.Tx, kind, id string) (string, error) {
	var v string
	err := tx.QueryRowContext(ctx, "SELECT COALESCE((SELECT hlc FROM sync_oplog WHERE entity_kind=? AND entity_id=? AND accepted=1 ORDER BY seq DESC LIMIT 1),'')", kind, id).Scan(&v)
	return v, err
}
func advance(ctx context.Context, tx *sql.Tx, n int64) (id, hlc string, err error) {
	var clock int64
	err = tx.QueryRowContext(ctx, "UPDATE sync_devices SET clock_value=max(clock_value+1,?,?) WHERE id='local' RETURNING device_id,clock_value", n+1, time.Now().UnixMilli()<<16).Scan(&id, &clock)
	if err != nil {
		return
	}
	hlc = formatClock(clock, id)
	_, err = tx.ExecContext(ctx, "UPDATE sync_devices SET last_hlc=? WHERE id='local'", hlc)
	return
}
func localOp(ctx context.Context, tx *sql.Tx, kind, id, baseHLC string, base, fields map[string]any) error {
	device, hlc, err := advance(ctx, tx, 0)
	if err != nil {
		return err
	}
	v := api.SyncOpDTO{OpID: store.NewULID(), EntityKind: kind, EntityID: id, DeviceID: device, HLC: hlc, BaseHLC: baseHLC, BaseFields: base, Fields: fields, OpType: "upsert", CreatedAt: now(), BlobHashes: []string{}}
	if fields == nil {
		v.OpType = "delete"
	} else if sha, ok := fields["blob_sha256"].(string); ok {
		v.BlobHashes = []string{sha}
	}
	return store.InsertSyncOp(ctx, tx, v, true)
}
func asJSON(v any) string { raw, _ := json.Marshal(v); return string(raw) }
func (e *Engine) apply(ctx context.Context, ops []api.SyncOpDTO) (applied, merged, conflicts int, err error) {
	if len(ops) == 0 {
		return
	}
	var changed []api.SyncOpDTO
	var notices []string
	err = e.transaction(ctx, func(tx *sql.Tx) error {
		for _, op := range ops {
			if !domain.ValidSlug(op.OpID) || !domain.ValidSlug(op.EntityID) || !domain.ValidSlug(op.DeviceID) || !strings.HasSuffix(op.HLC, "-"+op.DeviceID) || op.OpType != "delete" && op.OpType != "upsert" {
				return invalid("invalid sync operation")
			}
			var exists bool
			if er := tx.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM sync_oplog WHERE op_id=?)", op.OpID).Scan(&exists); er != nil {
				return er
			}
			if exists {
				continue
			}
			n, er := parseClock(op.HLC)
			if er != nil {
				return er
			}
			if _, _, er = advance(ctx, tx, n); er != nil {
				return er
			}
			if op.OpType == "delete" {
				op.Fields = nil
			} else if op.Fields == nil {
				return invalid("upsert requires fields")
			}
			if er = domain.ValidatePublicData(op); er != nil {
				return er
			}
			local, er := store.SyncSnapshot(ctx, tx, op.EntityKind, op.EntityID)
			if er != nil {
				return er
			}
			localHLC, er := head(ctx, tx, op.EntityKind, op.EntityID)
			if er != nil {
				return er
			}
			if op.BaseHLC != "" {
				var raw string
				er = tx.QueryRowContext(ctx, "SELECT fields_json FROM sync_oplog WHERE hlc=? AND entity_id=? AND entity_kind=?", op.BaseHLC, op.EntityID, op.EntityKind).Scan(&raw)
				switch er {
				case nil:
					if er = json.Unmarshal([]byte(raw), &op.BaseFields); er != nil {
						return er
					}
				case sql.ErrNoRows:
					if op.BaseFields == nil {
						return invalid("missing merge base")
					}
				default:
					return er
				}
			}
			result, names := Merge(op.BaseFields, local, op.Fields)
			accepted := len(names) == 0 && reflect.DeepEqual(result, op.Fields)
			if er = store.InsertSyncOp(ctx, tx, op, accepted); er != nil {
				return er
			}
			applied++
			if len(names) > 0 {
				id := "conf-" + store.NewULID()
				title, _ := local["title"].(string)
				if title == "" {
					title, _ = local["name"].(string)
				}
				_, er = tx.ExecContext(ctx, `INSERT INTO sync_conflicts(id,entity_kind,entity_id,entity_title,field_names_json,local_hlc,remote_hlc,remote_device_id,remote_device_name,local_snapshot_json,remote_snapshot_json,base_snapshot_json,created_at)
 VALUES(?,?,?,?,?,?,?,?,COALESCE((SELECT name FROM sync_devices WHERE device_id=?),?),?,?,?,?)`, id, op.EntityKind, op.EntityID, title, asJSON(names), localHLC, op.HLC, op.DeviceID, op.DeviceID, op.DeviceID, asJSON(local), asJSON(op.Fields), asJSON(op.BaseFields), now())
				if er != nil {
					return er
				}
				conflicts++
				notices = append(notices, id)
				continue
			}
			if !reflect.DeepEqual(result, local) {
				if er = store.ApplySyncSnapshot(ctx, tx, op.EntityKind, op.EntityID, result); er != nil {
					return er
				}
				changed = append(changed, op)
				if !accepted {
					if er = localOp(ctx, tx, op.EntityKind, op.EntityID, op.HLC, op.Fields, result); er != nil {
						return er
					}
					merged++
				}
			}
		}
		return nil
	})
	if err != nil {
		return 0, 0, 0, err
	}
	for _, op := range changed {
		if e.Changed != nil {
			e.Changed(ctx, op.EntityKind, op.EntityID)
		}
	}
	for _, id := range notices {
		e.emit(ctx, domain.EventSyncConflict, map[string]string{"id": id, "status": "open"})
	}
	return
}
func (e *Engine) ResolveConflict(ctx context.Context, id, strategy string, fields map[string]any) (v api.SyncConflictDTO, copyID string, err error) {
	err = e.transaction(ctx, func(tx *sql.Tx) error {
		var er error
		v, er = store.ReadConflict(ctx, tx, id)
		if er != nil {
			return er
		}
		if v.Status != "open" {
			return domain.NewError(domain.ErrRevisionConflict, "conflict is already resolved")
		}
		current, er := store.SyncSnapshot(ctx, tx, v.EntityKind, v.EntityID)
		if er != nil {
			return er
		}
		if !reflect.DeepEqual(current, v.LocalSnapshot) && strategy != "keep_local" && strategy != "keep_both" {
			return domain.NewError(domain.ErrRevisionConflict, "local entity changed since conflict")
		}
		chosen := current
		switch strategy {
		case "keep_local":
			v.Status = "resolved_local"
		case "keep_remote":
			chosen = v.RemoteSnapshot
			v.Status = "resolved_remote"
		case "manual_merge":
			if fields == nil {
				return invalid("merged_fields required")
			}
			chosen, _ = Merge(v.BaseSnapshot, current, v.RemoteSnapshot)
			if chosen == nil {
				chosen = map[string]any{}
			}
			maps.Copy(chosen, fields)
			v.Status = "resolved_merged"
		case "keep_both":
			v.Status = "resolved_both"
			if v.RemoteSnapshot != nil {
				copyID = v.EntityID + "-" + strings.ToLower(store.NewULID())
				if len(copyID) > 64 {
					copyID = "copy-" + store.NewULID()
				}
				cp := maps.Clone(v.RemoteSnapshot)
				for _, k := range []string{"name", "title"} {
					if title, ok := cp[k].(string); ok {
						cp[k] = title + " (conflict copy)"
					}
				}
				if _, ok := cp["slug"]; ok {
					cp["slug"] = "copy-" + strings.ToLower(store.NewULID())
				}
				if er = store.ApplySyncSnapshot(ctx, tx, v.EntityKind, copyID, cp); er != nil {
					return er
				}
				if er = localOp(ctx, tx, v.EntityKind, copyID, "", nil, cp); er != nil {
					return er
				}
			}
		default:
			return invalid("invalid conflict strategy")
		}
		if !reflect.DeepEqual(current, chosen) {
			if er = store.ApplySyncSnapshot(ctx, tx, v.EntityKind, v.EntityID, chosen); er != nil {
				return er
			}
		}
		if er = localOp(ctx, tx, v.EntityKind, v.EntityID, v.RemoteHLC, v.RemoteSnapshot, chosen); er != nil {
			return er
		}
		v.ResolvedAt = now()
		_, er = tx.ExecContext(ctx, "UPDATE sync_conflicts SET status=?,resolved_at=? WHERE id=?", v.Status, v.ResolvedAt, id)
		return er
	})
	if err == nil {
		e.emit(ctx, domain.EventSyncConflict, v)
		if e.Changed != nil {
			e.Changed(ctx, v.EntityKind, v.EntityID)
			if copyID != "" {
				e.Changed(ctx, v.EntityKind, copyID)
			}
		}
	}
	return
}
