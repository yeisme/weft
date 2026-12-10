package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/pkg/apitypes"
)

var fallbackAudioAccents = []string{"#8C6D46", "#5E7466", "#5A6578", "#946B54", "#6B5B7B"}

func defaultAudioAccent(seed string) string {
	h := fnv.New32a()
	_, _ = h.Write([]byte(seed))
	return fallbackAudioAccents[int(h.Sum32())%len(fallbackAudioAccents)]
}

func defaultAudioWaveform(seed string) []float64 {
	h := fnv.New32a()
	_, _ = h.Write([]byte(seed))
	base := float64(h.Sum32()%100) / 100.0
	out := make([]float64, 48)
	for i := range out {
		v := 0.35 + 0.45*math.Abs(math.Sin(float64(i)*0.37+base*6.28))
		out[i] = math.Round(v*1000) / 1000
	}
	return out
}

func (s *Store) UpsertAudioAnalysis(ctx context.Context, assetID, sha256Hex string, durationMS int64, palette []string, analysisVersion int, track domain.AudioTrack) error {
	now := formatTime(time.Now().UTC())
	waveJSON, _ := json.Marshal(track.WaveformPeaks)
	if len(track.WaveformPeaks) == 0 {
		waveJSON = []byte("[]")
	}
	var paletteJSON sql.NullString
	if len(palette) > 0 {
		raw, _ := json.Marshal(palette)
		paletteJSON = sql.NullString{String: string(raw), Valid: true}
	}
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if sha256Hex != "" {
			_, _ = conn.ExecContext(ctx,
				`UPDATE blobs SET duration_ms=CASE WHEN ?>0 THEN ? ELSE duration_ms END, palette=COALESCE(?,palette), analysis_version=MAX(analysis_version,?) WHERE sha256=?`,
				durationMS, durationMS, paletteJSON, analysisVersion, sha256Hex,
			)
		}
		if assetID == "" {
			return nil
		}
		isHiResInt := 0
		if track.IsHiRes {
			isHiResInt = 1
		}
		discNum := track.DiscNum
		if discNum <= 0 {
			discNum = 1
		}
		_, err := conn.ExecContext(ctx, `
INSERT INTO audio_tracks (
  asset_id, artist, album, album_artist, track_num, disc_num, genre, release_year,
  codec, sample_rate, bit_depth, bitrate_kbps, channels, is_hires,
  cover_asset_id, accent_color, waveform_json, lyrics_lrc, play_count, last_position_ms, last_played_at, updated_at
) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,0,'',?)
ON CONFLICT(asset_id) DO UPDATE SET
  artist=CASE WHEN audio_tracks.artist='' THEN excluded.artist ELSE audio_tracks.artist END,
  album=CASE WHEN audio_tracks.album='' THEN excluded.album ELSE audio_tracks.album END,
  album_artist=CASE WHEN audio_tracks.album_artist='' THEN excluded.album_artist ELSE audio_tracks.album_artist END,
  track_num=CASE WHEN audio_tracks.track_num=0 THEN excluded.track_num ELSE audio_tracks.track_num END,
  disc_num=CASE WHEN audio_tracks.disc_num<=1 THEN excluded.disc_num ELSE audio_tracks.disc_num END,
  genre=CASE WHEN audio_tracks.genre='' THEN excluded.genre ELSE audio_tracks.genre END,
  release_year=CASE WHEN audio_tracks.release_year=0 THEN excluded.release_year ELSE audio_tracks.release_year END,
  codec=CASE WHEN excluded.codec<>'' THEN excluded.codec ELSE audio_tracks.codec END,
  sample_rate=CASE WHEN excluded.sample_rate>0 THEN excluded.sample_rate ELSE audio_tracks.sample_rate END,
  bit_depth=CASE WHEN excluded.bit_depth>0 THEN excluded.bit_depth ELSE audio_tracks.bit_depth END,
  bitrate_kbps=CASE WHEN excluded.bitrate_kbps>0 THEN excluded.bitrate_kbps ELSE audio_tracks.bitrate_kbps END,
  channels=CASE WHEN excluded.channels>0 THEN excluded.channels ELSE audio_tracks.channels END,
  is_hires=excluded.is_hires,
  cover_asset_id=CASE WHEN audio_tracks.cover_asset_id='' THEN excluded.cover_asset_id ELSE audio_tracks.cover_asset_id END,
  accent_color=CASE WHEN audio_tracks.accent_color='' THEN excluded.accent_color ELSE audio_tracks.accent_color END,
  waveform_json=CASE WHEN excluded.waveform_json<>'[]' THEN excluded.waveform_json ELSE audio_tracks.waveform_json END,
  lyrics_lrc=CASE WHEN audio_tracks.lyrics_lrc='' THEN excluded.lyrics_lrc ELSE audio_tracks.lyrics_lrc END,
  updated_at=excluded.updated_at
`,
			assetID, track.Artist, track.Album, track.AlbumArtist, track.TrackNum, discNum, track.Genre, track.ReleaseYear,
			track.Codec, track.SampleRate, track.BitDepth, track.BitrateKbps, track.Channels, isHiResInt,
			track.CoverAssetID, track.AccentColor, string(waveJSON), track.LyricsLRC, now,
		)
		return err
	})
}

func (s *Store) listActiveSyncDeviceNames(ctx context.Context) []string {
	rows, err := s.db.QueryContext(ctx, `SELECT name FROM sync_devices WHERE state<>'revoked' ORDER BY CASE WHEN id='local' THEN 0 ELSE 1 END, name`)
	if err != nil {
		return []string{}
	}
	defer rows.Close()
	seen := map[string]struct{}{}
	out := []string{}
	for rows.Next() {
		var name string
		if rows.Scan(&name) == nil {
			name = strings.TrimSpace(name)
			if name != "" {
				if _, ok := seen[name]; !ok {
					seen[name] = struct{}{}
					out = append(out, name)
				}
			}
		}
	}
	return out
}

func (s *Store) loadAudioTracks(ctx context.Context, filterAssetID string) ([]apitypes.AudioTrackDTO, error) {
	q := `
SELECT
  a.id, a.title, a.rating, a.updated_at,
  COALESCE(b.duration_ms, 0), COALESCE(b.palette, ''), COALESCE(b.mime, ''),
  COALESCE(t.artist, ''), COALESCE(t.album, ''), COALESCE(t.album_artist, ''),
  COALESCE(t.track_num, 0), COALESCE(t.disc_num, 1), COALESCE(t.genre, ''), COALESCE(t.release_year, 0),
  COALESCE(t.codec, ''), COALESCE(t.sample_rate, 0), COALESCE(t.bit_depth, 0), COALESCE(t.bitrate_kbps, 0),
  COALESCE(t.channels, 0), COALESCE(t.is_hires, 0), COALESCE(t.cover_asset_id, ''), COALESCE(t.accent_color, ''),
  COALESCE(t.waveform_json, '[]'), COALESCE(t.lyrics_lrc, ''), COALESCE(t.play_count, 0),
  COALESCE(t.last_position_ms, 0), COALESCE(t.last_played_at, ''), COALESCE(t.updated_at, '')
FROM assets a
JOIN blobs b ON b.sha256 = a.blob_sha256
LEFT JOIN audio_tracks t ON t.asset_id = a.id
WHERE a.deleted_at IS NULL AND b.media_kind = 'audio'`
	var args []any
	if filterAssetID != "" {
		q += ` AND a.id = ?`
		args = append(args, filterAssetID)
	}
	q += ` ORDER BY COALESCE(t.album,''), COALESCE(t.disc_num,1), COALESCE(t.track_num,0), a.title, a.created_at DESC`

	rows, err := s.db.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var tracks []apitypes.AudioTrackDTO
	var ids []string
	for rows.Next() {
		var tr apitypes.AudioTrackDTO
		var assetUpdated, paletteRaw, mime, waveJSON, trackUpdated string
		var isHiResInt int
		if err := rows.Scan(
			&tr.AssetID, &tr.Title, &tr.Rating, &assetUpdated,
			&tr.DurationMS, &paletteRaw, &mime,
			&tr.Artist, &tr.Album, &tr.AlbumArtist,
			&tr.TrackNum, &tr.DiscNum, &tr.Genre, &tr.ReleaseYear,
			&tr.Codec, &tr.SampleRate, &tr.BitDepth, &tr.BitrateKbps,
			&tr.Channels, &isHiResInt, &tr.CoverAssetID, &tr.AccentColor,
			&waveJSON, &tr.LyricsLRC, &tr.PlayCount,
			&tr.LastPositionMS, &tr.LastPlayedAt, &trackUpdated,
		); err != nil {
			return nil, err
		}
		if tr.Artist == "" {
			tr.Artist = "Unknown Artist"
		}
		if tr.Album == "" {
			tr.Album = "Single & Demos"
		}
		if tr.AlbumArtist == "" {
			tr.AlbumArtist = tr.Artist
		}
		if tr.DiscNum <= 0 {
			tr.DiscNum = 1
		}
		if tr.Codec == "" {
			switch mime {
			case "audio/wav":
				tr.Codec = "pcm"
			case "audio/mpeg":
				tr.Codec = "mp3"
			case "audio/ogg":
				tr.Codec = "vorbis"
			case "audio/mp4":
				tr.Codec = "aac"
			case "audio/flac":
				tr.Codec = "flac"
			}
		}
		tr.IsHiRes = isHiResInt != 0 || tr.SampleRate >= 48000 || tr.BitDepth >= 24 || tr.Codec == "flac"
		tr.AudioURL = "/api/v1/vault/assets/" + tr.AssetID + "/content?variant=original"
		if tr.CoverAssetID != "" {
			tr.CoverURL = "/api/v1/vault/assets/" + tr.CoverAssetID + "/content?variant=thumb256"
		}
		if paletteRaw != "" {
			_ = json.Unmarshal([]byte(paletteRaw), &tr.Palette)
		}
		if tr.AccentColor == "" {
			if len(tr.Palette) > 0 {
				tr.AccentColor = tr.Palette[0]
			} else {
				tr.AccentColor = defaultAudioAccent(tr.AssetID)
			}
		}
		if waveJSON != "" && waveJSON != "[]" {
			_ = json.Unmarshal([]byte(waveJSON), &tr.WaveformPeaks)
		}
		if len(tr.WaveformPeaks) != 48 {
			tr.WaveformPeaks = defaultAudioWaveform(tr.AssetID)
		}
		if trackUpdated != "" {
			tr.UpdatedAt = trackUpdated
		} else {
			tr.UpdatedAt = assetUpdated
		}
		tr.Tags = []string{}
		tracks = append(tracks, tr)
		ids = append(ids, tr.AssetID)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	_ = rows.Close()
	if len(ids) == 0 {
		return []apitypes.AudioTrackDTO{}, nil
	}
	if conn, err := s.db.Conn(ctx); err == nil {
		tagMap, tagErr := loadAssetsTagsBatch(ctx, conn, ids)
		_ = conn.Close()
		if tagErr == nil {
			for i := range tracks {
				for _, t := range tagMap[tracks[i].AssetID] {
					tracks[i].Tags = append(tracks[i].Tags, t.Key())
				}
			}
		}
	}
	devices := s.listActiveSyncDeviceNames(ctx)
	for i := range tracks {
		if len(devices) > 0 {
			tracks[i].SyncedDevices = devices
		}
	}
	return tracks, nil
}

func (s *Store) GetAudioTrack(ctx context.Context, assetID string) (apitypes.AudioTrackDTO, error) {
	tracks, err := s.loadAudioTracks(ctx, assetID)
	if err != nil {
		return apitypes.AudioTrackDTO{}, err
	}
	if len(tracks) == 0 {
		return apitypes.AudioTrackDTO{}, domain.NewError(domain.ErrNotFound, "audio track not found")
	}
	return tracks[0], nil
}

func (s *Store) ListAudioLibrary(ctx context.Context) (apitypes.AudioLibraryResponse, error) {
	tracks, err := s.loadAudioTracks(ctx, "")
	if err != nil {
		return apitypes.AudioLibraryResponse{}, err
	}
	playlists, err := s.ListAudioPlaylists(ctx)
	if err != nil {
		return apitypes.AudioLibraryResponse{}, err
	}
	devices := s.listActiveSyncDeviceNames(ctx)

	type albumAcc struct {
		dto apitypes.AudioAlbumDTO
	}
	albumMap := map[string]*albumAcc{}
	type artistAcc struct {
		dto    apitypes.AudioArtistDTO
		albums map[string]struct{}
	}
	artistMap := map[string]*artistAcc{}
	hiresCount := 0

	for _, tr := range tracks {
		if tr.IsHiRes {
			hiresCount++
		}
		albArtist := tr.AlbumArtist
		if albArtist == "" {
			albArtist = tr.Artist
		}
		albKey := strings.ToLower(tr.Album) + "::" + strings.ToLower(albArtist)
		alb, ok := albumMap[albKey]
		if !ok {
			alb = &albumAcc{dto: apitypes.AudioAlbumDTO{
				ID:          fmt.Sprintf("alb_%x", fnvHash(albKey)),
				Name:        tr.Album,
				Artist:      albArtist,
				Year:        tr.ReleaseYear,
				CoverURL:    tr.CoverURL,
				AccentColor: tr.AccentColor,
				TrackIDs:    []string{},
			}}
			albumMap[albKey] = alb
		}
		if alb.dto.CoverURL == "" && tr.CoverURL != "" {
			alb.dto.CoverURL = tr.CoverURL
		}
		if alb.dto.Year == 0 && tr.ReleaseYear > 0 {
			alb.dto.Year = tr.ReleaseYear
		}
		alb.dto.TrackIDs = append(alb.dto.TrackIDs, tr.AssetID)
		alb.dto.TrackCount++
		alb.dto.TotalDurationMS += tr.DurationMS
		if tr.IsHiRes {
			alb.dto.IsHiRes = true
		}

		artKey := strings.ToLower(tr.Artist)
		art, ok := artistMap[artKey]
		if !ok {
			art = &artistAcc{
				dto: apitypes.AudioArtistDTO{
					ID:          fmt.Sprintf("art_%x", fnvHash(artKey)),
					Name:        tr.Artist,
					CoverURL:    tr.CoverURL,
					AccentColor: tr.AccentColor,
					TrackIDs:    []string{},
				},
				albums: map[string]struct{}{},
			}
			artistMap[artKey] = art
		}
		if art.dto.CoverURL == "" && tr.CoverURL != "" {
			art.dto.CoverURL = tr.CoverURL
		}
		art.albums[albKey] = struct{}{}
		art.dto.AlbumCount = len(art.albums)
		art.dto.TrackCount++
		art.dto.TrackIDs = append(art.dto.TrackIDs, tr.AssetID)
	}

	albums := make([]apitypes.AudioAlbumDTO, 0, len(albumMap))
	for _, a := range albumMap {
		albums = append(albums, a.dto)
	}
	sort.Slice(albums, func(i, j int) bool {
		if albums[i].Name != albums[j].Name {
			return albums[i].Name < albums[j].Name
		}
		return albums[i].ID < albums[j].ID
	})

	artists := make([]apitypes.AudioArtistDTO, 0, len(artistMap))
	for _, a := range artistMap {
		artists = append(artists, a.dto)
	}
	sort.Slice(artists, func(i, j int) bool {
		if artists[i].Name != artists[j].Name {
			return artists[i].Name < artists[j].Name
		}
		return artists[i].ID < artists[j].ID
	})

	return apitypes.AudioLibraryResponse{
		Tracks:        tracks,
		Albums:        albums,
		Artists:       artists,
		Playlists:     playlists,
		SyncedDevices: devices,
		HiResCount:    hiresCount,
	}, nil
}

func fnvHash(s string) uint64 {
	h := fnv.New64a()
	_, _ = h.Write([]byte(s))
	return h.Sum64()
}

func (s *Store) PatchAudioTrack(ctx context.Context, assetID string, req apitypes.PatchAudioTrackRequest) (apitypes.AudioTrackDTO, error) {
	cur, err := s.GetAudioTrack(ctx, assetID)
	if err != nil {
		return apitypes.AudioTrackDTO{}, err
	}
	now := formatTime(time.Now().UTC())
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if req.Title != nil && strings.TrimSpace(*req.Title) != "" {
			if _, err := conn.ExecContext(ctx, `UPDATE assets SET title=?,updated_at=?,revision=revision+1 WHERE id=?`, strings.TrimSpace(*req.Title), now, assetID); err != nil {
				return err
			}
			_ = refreshAssetRevisionAndFTS(ctx, conn, assetID, now)
		}
		artist := cur.Artist
		if req.Artist != nil {
			artist = strings.TrimSpace(*req.Artist)
		}
		album := cur.Album
		if req.Album != nil {
			album = strings.TrimSpace(*req.Album)
		}
		albumArtist := cur.AlbumArtist
		if req.AlbumArtist != nil {
			albumArtist = strings.TrimSpace(*req.AlbumArtist)
		}
		trackNum := cur.TrackNum
		if req.TrackNum != nil {
			trackNum = *req.TrackNum
		}
		discNum := cur.DiscNum
		if req.DiscNum != nil {
			discNum = *req.DiscNum
		}
		genre := cur.Genre
		if req.Genre != nil {
			genre = strings.TrimSpace(*req.Genre)
		}
		releaseYear := cur.ReleaseYear
		if req.ReleaseYear != nil {
			releaseYear = *req.ReleaseYear
		}
		coverAssetID := cur.CoverAssetID
		if req.CoverAssetID != nil {
			coverAssetID = strings.TrimSpace(*req.CoverAssetID)
		}
		accentColor := cur.AccentColor
		if req.AccentColor != nil {
			accentColor = strings.TrimSpace(*req.AccentColor)
		}
		lyricsLRC := cur.LyricsLRC
		if req.LyricsLRC != nil {
			lyricsLRC = *req.LyricsLRC
		}
		waveJSON, _ := json.Marshal(cur.WaveformPeaks)
		isHiResInt := 0
		if cur.IsHiRes {
			isHiResInt = 1
		}
		_, err := conn.ExecContext(ctx, `
INSERT INTO audio_tracks (
  asset_id, artist, album, album_artist, track_num, disc_num, genre, release_year,
  codec, sample_rate, bit_depth, bitrate_kbps, channels, is_hires,
  cover_asset_id, accent_color, waveform_json, lyrics_lrc, play_count, last_position_ms, last_played_at, updated_at
) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
ON CONFLICT(asset_id) DO UPDATE SET
  artist=excluded.artist, album=excluded.album, album_artist=excluded.album_artist,
  track_num=excluded.track_num, disc_num=excluded.disc_num, genre=excluded.genre, release_year=excluded.release_year,
  cover_asset_id=excluded.cover_asset_id, accent_color=excluded.accent_color, lyrics_lrc=excluded.lyrics_lrc,
  updated_at=excluded.updated_at
`,
			assetID, artist, album, albumArtist, trackNum, discNum, genre, releaseYear,
			cur.Codec, cur.SampleRate, cur.BitDepth, cur.BitrateKbps, cur.Channels, isHiResInt,
			coverAssetID, accentColor, string(waveJSON), lyricsLRC, cur.PlayCount, cur.LastPositionMS, cur.LastPlayedAt, now,
		)
		return err
	})
	if err != nil {
		return apitypes.AudioTrackDTO{}, err
	}
	return s.GetAudioTrack(ctx, assetID)
}

func (s *Store) RecordAudioTrackPlay(ctx context.Context, assetID string, req apitypes.RecordTrackPlayRequest) (apitypes.AudioTrackDTO, error) {
	cur, err := s.GetAudioTrack(ctx, assetID)
	if err != nil {
		return apitypes.AudioTrackDTO{}, err
	}
	now := formatTime(time.Now().UTC())
	playCount := cur.PlayCount
	if req.IncrementPlay {
		playCount++
	}
	posMS := cur.LastPositionMS
	if req.PositionMS != nil {
		posMS = max(int64(0), *req.PositionMS)
	}
	waveJSON, _ := json.Marshal(cur.WaveformPeaks)
	isHiResInt := 0
	if cur.IsHiRes {
		isHiResInt = 1
	}
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		_, err := conn.ExecContext(ctx, `
INSERT INTO audio_tracks (
  asset_id, artist, album, album_artist, track_num, disc_num, genre, release_year,
  codec, sample_rate, bit_depth, bitrate_kbps, channels, is_hires,
  cover_asset_id, accent_color, waveform_json, lyrics_lrc, play_count, last_position_ms, last_played_at, updated_at
) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
ON CONFLICT(asset_id) DO UPDATE SET
  play_count=excluded.play_count,
  last_position_ms=excluded.last_position_ms,
  last_played_at=excluded.last_played_at,
  updated_at=excluded.updated_at
`,
			assetID, cur.Artist, cur.Album, cur.AlbumArtist, cur.TrackNum, cur.DiscNum, cur.Genre, cur.ReleaseYear,
			cur.Codec, cur.SampleRate, cur.BitDepth, cur.BitrateKbps, cur.Channels, isHiResInt,
			cur.CoverAssetID, cur.AccentColor, string(waveJSON), cur.LyricsLRC, playCount, posMS, now, now,
		)
		return err
	})
	if err != nil {
		return apitypes.AudioTrackDTO{}, err
	}
	return s.GetAudioTrack(ctx, assetID)
}

func (s *Store) ListAudioPlaylists(ctx context.Context) ([]apitypes.AudioPlaylistDTO, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT id, name, description, cover_asset_id, accent_color, created_at, updated_at FROM audio_playlists ORDER BY created_at ASC, id ASC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []apitypes.AudioPlaylistDTO{}
	for rows.Next() {
		var pl apitypes.AudioPlaylistDTO
		if err := rows.Scan(&pl.ID, &pl.Name, &pl.Description, &pl.CoverAssetID, &pl.AccentColor, &pl.CreatedAt, &pl.UpdatedAt); err != nil {
			return nil, err
		}
		if pl.CoverAssetID != "" {
			pl.CoverURL = "/api/v1/vault/assets/" + pl.CoverAssetID + "/content?variant=thumb256"
		}
		if pl.AccentColor == "" {
			pl.AccentColor = defaultAudioAccent(pl.ID)
		}
		pl.TrackIDs = []string{}
		out = append(out, pl)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	_ = rows.Close()
	for i := range out {
		itemRows, err := s.db.QueryContext(ctx, `
SELECT i.asset_id, COALESCE(b.duration_ms, 0)
FROM audio_playlist_items i
JOIN assets a ON a.id = i.asset_id AND a.deleted_at IS NULL
LEFT JOIN blobs b ON b.sha256 = a.blob_sha256
WHERE i.playlist_id = ?
ORDER BY i.position ASC, i.added_at ASC`, out[i].ID)
		if err != nil {
			return nil, err
		}
		for itemRows.Next() {
			var tid string
			var dur int64
			if itemRows.Scan(&tid, &dur) == nil {
				out[i].TrackIDs = append(out[i].TrackIDs, tid)
				out[i].TotalDurationMS += dur
			}
		}
		_ = itemRows.Close()
		out[i].TrackCount = len(out[i].TrackIDs)
	}
	return out, nil
}

func (s *Store) GetAudioPlaylist(ctx context.Context, id string) (apitypes.AudioPlaylistDTO, error) {
	pls, err := s.ListAudioPlaylists(ctx)
	if err != nil {
		return apitypes.AudioPlaylistDTO{}, err
	}
	for _, pl := range pls {
		if pl.ID == id {
			return pl, nil
		}
	}
	return apitypes.AudioPlaylistDTO{}, domain.NewError(domain.ErrNotFound, "playlist not found")
}

func (s *Store) CreateAudioPlaylist(ctx context.Context, req apitypes.CreateAudioPlaylistRequest) (apitypes.AudioPlaylistDTO, error) {
	name := strings.TrimSpace(req.Name)
	if name == "" {
		return apitypes.AudioPlaylistDTO{}, domain.NewError(domain.ErrInvalidArgument, "playlist name is required")
	}
	id := "pl_" + NewULID()
	now := formatTime(time.Now().UTC())
	accent := strings.TrimSpace(req.AccentColor)
	if accent == "" {
		accent = defaultAudioAccent(id)
	}
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		if _, err := conn.ExecContext(ctx,
			`INSERT INTO audio_playlists(id, name, description, cover_asset_id, accent_color, created_at, updated_at) VALUES(?,?,?,?,?,?,?)`,
			id, name, strings.TrimSpace(req.Description), strings.TrimSpace(req.CoverAssetID), accent, now, now,
		); err != nil {
			return err
		}
		for idx, tid := range req.TrackIDs {
			tid = strings.TrimSpace(tid)
			if tid == "" {
				continue
			}
			_, _ = conn.ExecContext(ctx,
				`INSERT OR IGNORE INTO audio_playlist_items(playlist_id, asset_id, position, added_at) VALUES(?,?,?,?)`,
				id, tid, float64(idx), now,
			)
		}
		return nil
	})
	if err != nil {
		return apitypes.AudioPlaylistDTO{}, err
	}
	return s.GetAudioPlaylist(ctx, id)
}

func (s *Store) PatchAudioPlaylist(ctx context.Context, id string, req apitypes.PatchAudioPlaylistRequest) (apitypes.AudioPlaylistDTO, error) {
	cur, err := s.GetAudioPlaylist(ctx, id)
	if err != nil {
		return apitypes.AudioPlaylistDTO{}, err
	}
	name := cur.Name
	if req.Name != nil && strings.TrimSpace(*req.Name) != "" {
		name = strings.TrimSpace(*req.Name)
	}
	desc := cur.Description
	if req.Description != nil {
		desc = strings.TrimSpace(*req.Description)
	}
	coverID := cur.CoverAssetID
	if req.CoverAssetID != nil {
		coverID = strings.TrimSpace(*req.CoverAssetID)
	}
	accent := cur.AccentColor
	if req.AccentColor != nil {
		accent = strings.TrimSpace(*req.AccentColor)
	}
	now := formatTime(time.Now().UTC())
	err = s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx,
			`UPDATE audio_playlists SET name=?, description=?, cover_asset_id=?, accent_color=?, updated_at=? WHERE id=?`,
			name, desc, coverID, accent, now, id,
		)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return domain.NewError(domain.ErrNotFound, "playlist not found")
		}
		return nil
	})
	if err != nil {
		return apitypes.AudioPlaylistDTO{}, err
	}
	return s.GetAudioPlaylist(ctx, id)
}

func (s *Store) DeleteAudioPlaylist(ctx context.Context, id string) error {
	return s.withWriteTx(ctx, func(conn *sql.Conn) error {
		res, err := conn.ExecContext(ctx, `DELETE FROM audio_playlists WHERE id=?`, id)
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n == 0 {
			return domain.NewError(domain.ErrNotFound, "playlist not found")
		}
		return nil
	})
}

func (s *Store) ReplaceAudioPlaylistItems(ctx context.Context, id string, trackIDs []string) (apitypes.AudioPlaylistDTO, error) {
	now := formatTime(time.Now().UTC())
	err := s.withWriteTx(ctx, func(conn *sql.Conn) error {
		var exists int
		if err := conn.QueryRowContext(ctx, `SELECT COUNT(*) FROM audio_playlists WHERE id=?`, id).Scan(&exists); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return domain.NewError(domain.ErrNotFound, "playlist not found")
			}
			return err
		}
		if exists == 0 {
			return domain.NewError(domain.ErrNotFound, "playlist not found")
		}
		if _, err := conn.ExecContext(ctx, `DELETE FROM audio_playlist_items WHERE playlist_id=?`, id); err != nil {
			return err
		}
		for idx, tid := range trackIDs {
			tid = strings.TrimSpace(tid)
			if tid == "" {
				continue
			}
			if _, err := conn.ExecContext(ctx,
				`INSERT OR IGNORE INTO audio_playlist_items(playlist_id, asset_id, position, added_at) VALUES(?,?,?,?)`,
				id, tid, float64(idx), now,
			); err != nil {
				return err
			}
		}
		_, err := conn.ExecContext(ctx, `UPDATE audio_playlists SET updated_at=? WHERE id=?`, now, id)
		return err
	})
	if err != nil {
		return apitypes.AudioPlaylistDTO{}, err
	}
	return s.GetAudioPlaylist(ctx, id)
}
