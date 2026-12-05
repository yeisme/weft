package main

import (
	"context"
	"fmt"
	"net"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"runtime"
	"strings"

	"github.com/egoist/mygo"
)

const (
	appOrigin    = "mygo://localhost"
	altAppOrigin = "http://mygo.localhost"
	capsulePath  = "/capsule.html"
)

// pageScope restricts which WebView page paths may invoke a bound Host method.
type pageScope uint8

const (
	// scopeMainOnly permits calls ONLY from the main Studio window (NOT /capsule.html).
	scopeMainOnly pageScope = iota + 1
	// scopeMainOrCapsule permits calls from both the main Studio window and /capsule.html.
	scopeMainOrCapsule
)

type desktopConfig struct {
	startURL         string
	devOrigin        string
	dataDir          string
	endpointOverride string
	endpointLocked   bool
	dev              bool
}

func resolveConfig(getenv func(string) string, dev bool) (desktopConfig, error) {
	if getenv == nil {
		getenv = os.Getenv
	}
	dataDir, err := resolveDataDir(runtime.GOOS, getenv, os.UserHomeDir)
	if err != nil {
		return desktopConfig{}, err
	}

	cfg := desktopConfig{
		startURL: appOrigin + "/",
		dataDir:  dataDir,
		dev:      dev,
	}

	if ep := strings.TrimSpace(getenv("WEFT_ENDPOINT")); ep != "" {
		normalized, err := validateControlEndpoint(ep)
		if err != nil {
			return desktopConfig{}, fmt.Errorf("invalid WEFT_ENDPOINT: %w", err)
		}
		cfg.endpointOverride = normalized
		cfg.endpointLocked = true
	}

	if dev {
		devRaw := strings.TrimSpace(getenv("WEFT_DESKTOP_DEV_URL"))
		if devRaw == "" {
			devRaw = strings.TrimSpace(getenv("MYGO_DEV_URL"))
		}
		if devRaw != "" {
			u, err := url.Parse(devRaw)
			if err != nil || u.User != nil || (u.Scheme != "http" && u.Scheme != "https") || !isLoopbackHost(u.Hostname()) {
				return desktopConfig{}, fmt.Errorf("dev URL must be a loopback HTTP(S) URL without credentials")
			}
			cfg.startURL = devRaw
			cfg.devOrigin = strings.ToLower(u.Scheme + "://" + u.Host)
		}
	}

	return cfg, nil
}

func resolveDataDir(goos string, getenv func(string) string, userHomeDir func() (string, error)) (string, error) {
	if getenv != nil {
		if override := strings.TrimSpace(getenv("WEFT_DATA")); override != "" {
			return filepath.Clean(override), nil
		}
	}
	switch goos {
	case "darwin":
		home, err := userHomeDir()
		if err != nil || strings.TrimSpace(home) == "" {
			return "", fmt.Errorf("resolve home directory: %w", err)
		}
		return filepath.Join(home, "Library", "Application Support", "weft"), nil
	case "windows":
		if getenv != nil {
			if local := strings.TrimSpace(getenv("LOCALAPPDATA")); local != "" {
				return filepath.Join(local, "weft"), nil
			}
			if appData := strings.TrimSpace(getenv("APPDATA")); appData != "" {
				return filepath.Join(appData, "weft"), nil
			}
		}
		home, err := userHomeDir()
		if err != nil || strings.TrimSpace(home) == "" {
			return "", fmt.Errorf("resolve home directory: %w", err)
		}
		return filepath.Join(home, "AppData", "Local", "weft"), nil
	default:
		if getenv != nil {
			if xdg := strings.TrimSpace(getenv("XDG_DATA_HOME")); xdg != "" {
				return filepath.Join(filepath.Clean(xdg), "weft"), nil
			}
		}
		home, err := userHomeDir()
		if err != nil || strings.TrimSpace(home) == "" {
			return "", fmt.Errorf("resolve home directory: %w", err)
		}
		return filepath.Join(home, ".local", "share", "weft"), nil
	}
}

func validateControlEndpoint(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", fmt.Errorf("endpoint is empty")
	}
	if strings.HasPrefix(raw, "unix://") {
		sock := strings.TrimPrefix(raw, "unix://")
		if strings.TrimSpace(sock) == "" || strings.ContainsAny(sock, "\r\n\x00") {
			return "", fmt.Errorf("invalid unix socket endpoint")
		}
		return "unix://" + filepath.ToSlash(filepath.Clean(sock)), nil
	}
	u, err := url.Parse(raw)
	if err != nil || u.User != nil || u.Hostname() == "" || u.Opaque != "" || u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || (u.Path != "" && u.Path != "/") {
		return "", fmt.Errorf("endpoint must be unix:// or an HTTP(S) origin without credentials, path, or query")
	}
	switch u.Scheme {
	case "https":
	case "http":
		if !isLoopbackHost(u.Hostname()) {
			return "", fmt.Errorf("plain HTTP endpoint is only permitted on loopback hosts")
		}
	default:
		return "", fmt.Errorf("unsupported endpoint scheme")
	}
	return u.Scheme + "://" + strings.ToLower(u.Host), nil
}

func isLoopbackHost(h string) bool {
	if strings.EqualFold(h, "localhost") {
		return true
	}
	ip := net.ParseIP(h)
	return ip != nil && ip.IsLoopback()
}

func allowedOrigin(pageURL, devOrigin string) bool {
	u, err := url.Parse(pageURL)
	if err != nil || u.User != nil || u.Opaque != "" {
		return false
	}
	origin := strings.ToLower(u.Scheme + "://" + u.Host)
	if origin == appOrigin || origin == altAppOrigin {
		return true
	}
	return devOrigin != "" && origin == strings.ToLower(devOrigin)
}

func allowedNavigation(raw, devOrigin string) bool {
	return allowedOrigin(raw, devOrigin)
}

func isCapsulePagePath(rawPath string) bool {
	cleaned := path.Clean("/" + strings.TrimPrefix(rawPath, "/"))
	return cleaned == capsulePath || strings.HasPrefix(cleaned, capsulePath+"/")
}

// pagePathAllowed enforces least-privilege page path scoping:
// /capsule.html is ONLY allowed for scopeMainOrCapsule methods.
func pagePathAllowed(pageURL string, scope pageScope) bool {
	u, err := url.Parse(pageURL)
	if err != nil || u.User != nil || u.Opaque != "" {
		return false
	}
	isCapsule := isCapsulePagePath(u.Path)
	switch scope {
	case scopeMainOrCapsule:
		return true
	case scopeMainOnly:
		return !isCapsule
	default:
		return false
	}
}

// trustedCallURL verifies BOTH page origin AND page path against scope.
func trustedCallURL(pageURL, devOrigin string, scope pageScope) bool {
	return allowedOrigin(pageURL, devOrigin) && pagePathAllowed(pageURL, scope)
}

// trustedCall verifies that a MyGo Bind invocation came from the active page of
// its owning window AND matches both the allowed origin and page path scope.
func trustedCall(ctx context.Context, devOrigin string, scope pageScope) bool {
	if ctx == nil {
		return false
	}
	p, w := mygo.CallerPage(ctx), mygo.CallerWindow(ctx)
	return p != nil && w != nil && p == w.Page() && trustedCallURL(p.URL(), devOrigin, scope)
}

func wireWindowGuards(win *mygo.Window, devOrigin string) {
	win.Page().OnWillNavigate(func(e *mygo.NavigateEvent) {
		if !allowedNavigation(e.URL, devOrigin) {
			e.PreventDefault()
		}
	})
	win.Page().SetWindowOpenHandler(func(mygo.WindowOpenRequest) *mygo.WindowOptions { return nil })
	win.Page().SetPermissionHandler(func(mygo.PermissionRequest) bool { return false })
}
