package domain

import (
	"encoding/json"
	"net/netip"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode"
)

type RemoteSource struct {
	ID                string          `json:"id"`
	Name              string          `json:"name"`
	Kind              string          `json:"kind"`
	URL               string          `json:"url"`
	BranchOrTag       string          `json:"branch_or_tag"`
	Tier              string          `json:"tier"`
	AuthMode          string          `json:"auth_mode"`
	LocalRepoID       string          `json:"local_repo_id"`
	LastSyncAt        string          `json:"last_sync_at"`
	RemoteHead        string          `json:"remote_head"`
	UpdatesAvailable  int             `json:"updates_available"`
	CreatedAt         time.Time       `json:"created_at"`
	UpdatedAt         time.Time       `json:"updated_at"`
	CachedCatalogJSON json.RawMessage `json:"cached_catalog_json"`
}

var remoteID = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$`)
var remoteHost = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9.-]*$`)
var remoteBranch = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._/-]*$`)
var remoteGitPath = regexp.MustCompile(`^/?[a-zA-Z0-9._-]+(/[a-zA-Z0-9._-]+)*/?$`)
var sharedAddressSpace = netip.MustParsePrefix("100.64.0.0/10")

func ValidRemoteID(id string) bool { return remoteID.MatchString(id) && !strings.Contains(id, "..") }
func PublicRegistryIP(ip netip.Addr) bool {
	ip = ip.Unmap()
	return ip.IsGlobalUnicast() && !ip.IsPrivate() && !ip.IsLoopback() && !ip.IsLinkLocalUnicast() && !sharedAddressSpace.Contains(ip)
}

func ValidateRemoteURL(kind, raw string) error {
	bad := NewError(ErrInvalidArgument, "invalid or disallowed remote URL")
	if strings.IndexFunc(raw, unicode.IsSpace) >= 0 || strings.IndexFunc(raw, unicode.IsControl) >= 0 || raw == "" || strings.HasPrefix(raw, "-") || strings.Contains(raw, "..") || strings.ContainsAny(raw, " \t\r\n\\;$|`&<>!{}()'\"%?#*") {
		return bad
	}
	if kind == "git" && strings.HasPrefix(raw, "git@") {
		host, path, ok := strings.Cut(raw[4:], ":")
		if ok && remoteHost.MatchString(host) && remoteGitPath.MatchString(path) && !strings.HasPrefix(path, "-") {
			return nil
		}
		return bad
	}
	u, e := url.Parse(raw)
	if e != nil || u.Hostname() == "" || u.Opaque != "" {
		return bad
	}
	if strings.HasSuffix(u.Host, ":") {
		return bad
	}
	if port := u.Port(); port != "" {
		n, err := strconv.ParseUint(port, 10, 16)
		if err != nil || n == 0 {
			return bad
		}
	}
	host := strings.ToLower(u.Hostname())
	ip, ipErr := netip.ParseAddr(host)
	if ipErr != nil && !remoteHost.MatchString(host) {
		return bad
	}
	if kind == "git" {
		if u.Scheme != "https" && u.Scheme != "ssh" || !remoteGitPath.MatchString(u.Path) {
			return bad
		}
		if u.User != nil {
			if _, pwd := u.User.Password(); pwd || u.Scheme != "ssh" || !ValidRemoteID(u.User.Username()) {
				return bad
			}
		}
		return nil
	}
	if kind != "registry_http" || u.User != nil {
		return bad
	}
	local := host == "127.0.0.1" || host == "localhost"
	if local {
		if (u.Scheme == "http" || u.Scheme == "https") && u.Port() != "" {
			return nil
		}
		return bad
	}
	if u.Scheme != "https" || ipErr == nil && !PublicRegistryIP(ip) {
		return bad
	}
	return nil
}

func (r RemoteSource) Validate() error {
	if !remoteBranch.MatchString(r.BranchOrTag) || strings.Contains(r.BranchOrTag, "..") || strings.Contains(r.BranchOrTag, "//") {
		return NewError(ErrInvalidArgument, "invalid branch or tag")
	}
	return ValidateRemoteURL(r.Kind, r.URL)
}
