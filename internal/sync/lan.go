package sync

import (
	"bytes"
	"context"
	"crypto/ecdh"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"math/big"
	"net"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	api "github.com/yeisme/weft/pkg/apitypes"
)

type offer struct {
	Code     string
	Private  []byte
	Expires  time.Time
	Attempts int
}
type Handshake struct {
	Peer   api.LanBeaconDTO `json:"peer"`
	Public []byte           `json:"public"`
	Proof  string           `json:"proof,omitempty"`
}

func (e *Engine) beacon(ctx context.Context) (api.LanBeaconDTO, error) {
	v, err := e.Info(ctx)
	return api.LanBeaconDTO{DeviceID: v.DeviceID, DeviceName: v.DeviceName, EndpointURL: v.PublicURL, Platform: v.Platform}, err
}
func (e *Engine) CreatePairing(ctx context.Context) (out api.PairingDTO, err error) {
	me, err := e.beacon(ctx)
	if err != nil {
		return out, err
	}
	n, err := rand.Int(rand.Reader, big.NewInt(1000000))
	if err != nil {
		return out, err
	}
	k, err := ecdh.X25519().GenerateKey(rand.Reader)
	if err != nil {
		return out, err
	}
	e.pairMu.Lock()
	defer e.pairMu.Unlock()
	v := offer{Code: fmt.Sprintf("%06d", n), Private: k.Bytes(), Expires: time.Now().UTC().Add(5 * time.Minute)}
	raw, err := json.Marshal(v)
	if err != nil {
		return out, err
	}
	if err = e.creds.SetToken("sync-pairing-offer", string(raw)); err != nil {
		return out, err
	}
	return api.PairingDTO{PairCode: v.Code, DeviceID: me.DeviceID, DeviceName: me.DeviceName, EndpointURL: me.EndpointURL, ExpiresAt: v.Expires.Format(time.RFC3339Nano)}, nil
}
func (e *Engine) offer() (v offer, err error) {
	raw, err := e.creds.GetToken("sync-pairing-offer")
	if err != nil {
		return
	}
	if json.Unmarshal([]byte(raw), &v) != nil || time.Now().After(v.Expires) || v.Attempts >= 8 {
		return v, invalid("pairing unavailable or expired")
	}
	return
}
func (e *Engine) Hello(ctx context.Context) (out Handshake, err error) {
	e.pairMu.Lock()
	defer e.pairMu.Unlock()
	v, err := e.offer()
	if err != nil {
		return out, err
	}
	k, err := ecdh.X25519().NewPrivateKey(v.Private)
	if err != nil {
		return out, err
	}
	out.Public = k.PublicKey().Bytes()
	out.Peer, err = e.beacon(ctx)
	return
}
func pairKey(k *ecdh.PrivateKey, other []byte, code string, a, b api.LanBeaconDTO) (string, error) {
	pub, err := ecdh.X25519().NewPublicKey(other)
	if err != nil {
		return "", invalid("invalid pairing key")
	}
	shared, err := k.ECDH(pub)
	if err != nil {
		return "", invalid("invalid pairing key")
	}
	mac := hmac.New(sha256.New, shared)
	raw, _ := json.Marshal([]api.LanBeaconDTO{a, b})
	mac.Write([]byte("weft-pair-v1:" + code))
	mac.Write(raw)
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil)), nil
}
func proof(key, role string) string {
	m := hmac.New(sha256.New, []byte(key))
	m.Write([]byte(role))
	return hex.EncodeToString(m.Sum(nil))
}
func peerFrom(v api.LanBeaconDTO) api.SyncDeviceDTO {
	return api.SyncDeviceDTO{DeviceID: v.DeviceID, Name: v.DeviceName, EndpointURL: v.EndpointURL, Platform: v.Platform, Mode: "lan_peer"}
}
func (e *Engine) Accept(ctx context.Context, r Handshake) (out Handshake, err error) {
	e.pairMu.Lock()
	defer e.pairMu.Unlock()
	v, err := e.offer()
	if err != nil {
		return out, err
	}
	k, err := ecdh.X25519().NewPrivateKey(v.Private)
	if err != nil {
		return out, err
	}
	me, err := e.beacon(ctx)
	if err != nil {
		return out, err
	}
	key, err := pairKey(k, r.Public, v.Code, r.Peer, me)
	if err != nil {
		return out, err
	}
	if !hmac.Equal([]byte(r.Proof), []byte(proof(key, "claim"))) {
		v.Attempts++
		data, _ := json.Marshal(v)
		if err = e.creds.SetToken("sync-pairing-offer", string(data)); err != nil {
			return out, err
		}
		return out, invalid("pairing failed")
	}
	if _, err = e.AddPeer(ctx, peerFrom(r.Peer), key); err != nil {
		return out, err
	}
	if err = e.creds.DeleteToken("sync-pairing-offer"); err != nil {
		return out, err
	}
	return Handshake{Peer: me, Public: k.PublicKey().Bytes(), Proof: proof(key, "accepted")}, nil
}
func (e *Engine) pairCall(ctx context.Context, endpoint, action string, in any) (v Handshake, err error) {
	var body io.Reader
	method := "GET"
	if in != nil {
		raw, err := json.Marshal(in)
		if err != nil {
			return v, err
		}
		body = bytes.NewReader(raw)
		method = "POST"
	}
	req, err := http.NewRequestWithContext(ctx, method, strings.TrimRight(endpoint, "/")+"/api/v1/sync/pairing:"+action, body)
	if err != nil {
		return v, err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := e.client.Do(req)
	if err != nil {
		return v, invalid("pairing endpoint unavailable")
	}
	defer resp.Body.Close()
	if resp.StatusCode/100 != 2 {
		return v, invalid("pairing rejected")
	}
	err = json.NewDecoder(io.LimitReader(resp.Body, 16<<10)).Decode(&v)
	return
}
func (e *Engine) ClaimPairing(ctx context.Context, endpoint, code string) (p api.SyncDeviceDTO, err error) {
	if !ValidEndpoint(endpoint) || len(code) != 6 || strings.Trim(code, "0123456789") != "" {
		return p, invalid("endpoint and six-digit code required")
	}
	hello, err := e.pairCall(ctx, endpoint, "hello", nil)
	if err != nil {
		return p, err
	}
	me, err := e.beacon(ctx)
	if err != nil {
		return p, err
	}
	if !ValidEndpoint(me.EndpointURL) {
		return p, invalid("local public URL required for pairing")
	}
	k, err := ecdh.X25519().GenerateKey(rand.Reader)
	if err != nil {
		return p, err
	}
	key, err := pairKey(k, hello.Public, code, me, hello.Peer)
	if err != nil {
		return p, err
	}
	ack, err := e.pairCall(ctx, endpoint, "accept", Handshake{me, k.PublicKey().Bytes(), proof(key, "claim")})
	if err != nil {
		return p, err
	}
	if !hmac.Equal([]byte(ack.Proof), []byte(proof(key, "accepted"))) {
		return p, invalid("peer confirmation failed")
	}
	p = peerFrom(hello.Peer)
	p.EndpointURL = endpoint
	return e.AddPeer(ctx, p, key)
}

type discovery struct {
	peer api.LanBeaconDTO
	seen time.Time
}

func (e *Engine) Discovered() []api.LanBeaconDTO {
	e.lanMu.Lock()
	defer e.lanMu.Unlock()
	out := []api.LanBeaconDTO{}
	for id, v := range e.discovered {
		if time.Since(v.seen) > time.Minute {
			delete(e.discovered, id)
		} else {
			out = append(out, v.peer)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].DeviceID < out[j].DeviceID })
	return out
}
func (e *Engine) Close() {
	e.lanMu.Lock()
	defer e.lanMu.Unlock()
	if e.lanHTTP != nil {
		e.lanHTTP.Close()
		e.lanHTTP = nil
		e.lanURL = ""
	}
	if e.lan != nil {
		e.lan.Close()
		e.lan = nil
	}
	clear(e.discovered)
}
func (e *Engine) StartLAN(ctx context.Context) error {
	v, err := e.Info(ctx)
	if err != nil {
		return err
	}
	return e.startLAN(ctx, v)
}
func (e *Engine) startLAN(ctx context.Context, v api.RuntimeInfoDTO) error {
	e.lanMu.Lock()
	defer e.lanMu.Unlock()
	if !v.LANSyncEnabled {
		if e.lanHTTP != nil {
			e.lanHTTP.Close()
			e.lanHTTP = nil
			e.lanURL = ""
		}
		if e.lan != nil {
			e.lan.Close()
			e.lan = nil
		}
		clear(e.discovered)
		return nil
	}
	if e.lan != nil && e.lan.LocalAddr().(*net.UDPAddr).Port == v.LANPort {
		return nil
	}
	group := &net.UDPAddr{IP: net.IPv4(239, 255, 87, 15), Port: v.LANPort}
	conn, err := net.ListenMulticastUDP("udp4", nil, group)
	if err != nil {
		return err
	}
	var listener net.Listener
	if e.Mode == "embedded" && e.LANHandler != nil {
		addrs, er := net.InterfaceAddrs()
		if er != nil {
			conn.Close()
			return er
		}
		var ip net.IP
		for _, addr := range addrs {
			if n, ok := addr.(*net.IPNet); ok && n.IP.To4() != nil && n.IP.IsPrivate() {
				ip = n.IP
				break
			}
		}
		if ip == nil {
			conn.Close()
			return invalid("no private LAN interface available")
		}
		listener, er = net.Listen("tcp4", net.JoinHostPort(ip.String(), strconv.Itoa(v.LANPort)))
		if er != nil {
			conn.Close()
			return er
		}
	}
	if e.lan != nil {
		e.lan.Close()
	}
	if e.lanHTTP != nil {
		e.lanHTTP.Close()
		e.lanHTTP = nil
		e.lanURL = ""
	}
	if listener != nil {
		e.lanURL = "http://" + listener.Addr().String()
		e.lanHTTP = &http.Server{Handler: e.LANHandler, ReadHeaderTimeout: 5 * time.Second, IdleTimeout: time.Minute}
		go e.lanHTTP.Serve(listener)
	}
	e.lan = conn
	go e.listen(conn, group, v.DeviceID)
	return nil
}
func (e *Engine) listen(conn *net.UDPConn, group *net.UDPAddr, id string) {
	var next time.Time
	buf := make([]byte, 2048)
	for {
		if time.Now().After(next) {
			if v, err := e.beacon(context.Background()); err == nil && ValidEndpoint(v.EndpointURL) {
				raw, _ := json.Marshal(v)
				_, _ = conn.WriteToUDP(raw, group)
			}
			next = time.Now().Add(10 * time.Second)
		}
		conn.SetReadDeadline(next)
		n, _, err := conn.ReadFromUDP(buf)
		if err != nil {
			if ne, ok := err.(net.Error); ok && ne.Timeout() {
				continue
			}
			return
		}
		var v api.LanBeaconDTO
		if json.Unmarshal(buf[:n], &v) != nil || v.DeviceID == id || !domain.ValidSlug(v.DeviceID) || !ValidEndpoint(v.EndpointURL) {
			continue
		}
		e.lanMu.Lock()
		if e.lan == conn && len(e.discovered) < 512 {
			e.discovered[v.DeviceID] = discovery{v, time.Now()}
		}
		e.lanMu.Unlock()
	}
}
