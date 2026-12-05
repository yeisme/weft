package daemon

import (
	"os"
	"strings"

	"github.com/yeisme/weft/internal/platform"
)

// EnvEndpoint overrides weftd.json and default UDS socket resolution.
const EnvEndpoint = "WEFT_ENDPOINT"

// EndpointSource describes where a resolved control-plane endpoint originated.
type EndpointSource string

const (
	EndpointSourceEnv       EndpointSource = "env"
	EndpointSourceDiscovery EndpointSource = "discovery"
	EndpointSourceDefault   EndpointSource = "default"
)

// ResolvedEndpoint holds the selected daemon endpoint, optional token, and source.
type ResolvedEndpoint struct {
	Endpoint  string
	Token     string
	Discovery *Discovery
	Source    EndpointSource
	Paths     platform.Paths
}

// ResolveEndpoint resolves the daemon control-plane endpoint for dataDir using
// strict precedence:
//  1. WEFT_ENDPOINT environment variable
//  2. ${WEFT_DATA}/run/weftd.json discovery record
//  3. Default unix://${WEFT_DATA}/run/weftd.sock
//
// If dataDir is empty, platform.ResolvePaths() is used.
func ResolveEndpoint(dataDir string) (ResolvedEndpoint, error) {
	return ResolveEndpointWithEnv(dataDir, os.Getenv)
}

// ResolveEndpointWithEnv resolves the control-plane endpoint using an injectable
// environment lookup for deterministic unit tests.
func ResolveEndpointWithEnv(dataDir string, getenv func(string) string) (ResolvedEndpoint, error) {
	if getenv == nil {
		getenv = os.Getenv
	}
	paths, err := resolvePaths(dataDir)
	if err != nil {
		return ResolvedEndpoint{}, err
	}

	defaultToken := readOptionalToken(paths.TokenPath)

	if envEP := strings.TrimSpace(getenv(EnvEndpoint)); envEP != "" {
		return ResolvedEndpoint{
			Endpoint: envEP,
			Token:    defaultToken,
			Source:   EndpointSourceEnv,
			Paths:    paths,
		}, nil
	}

	if disc, err := ReadDiscovery(paths.DiscoveryPath); err == nil {
		tok := ""
		if disc.TokenPath != "" {
			tok = readOptionalToken(disc.TokenPath)
		}
		if tok == "" {
			tok = defaultToken
		}
		cp := disc
		return ResolvedEndpoint{
			Endpoint:  strings.TrimSpace(disc.Endpoint),
			Token:     tok,
			Discovery: &cp,
			Source:    EndpointSourceDiscovery,
			Paths:     paths,
		}, nil
	}

	return ResolvedEndpoint{
		Endpoint: UnixEndpoint(paths.SocketPath),
		Token:    defaultToken,
		Source:   EndpointSourceDefault,
		Paths:    paths,
	}, nil
}

func resolvePaths(dataDir string) (platform.Paths, error) {
	if strings.TrimSpace(dataDir) != "" {
		return platform.ResolvePathsFor(dataDir), nil
	}
	return platform.ResolvePaths()
}

func readOptionalToken(tokenPath string) string {
	if strings.TrimSpace(tokenPath) == "" {
		return ""
	}
	tok, err := ReadTokenFile(tokenPath)
	if err != nil {
		return ""
	}
	return tok
}
