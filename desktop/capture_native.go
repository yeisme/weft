package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"image/png"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"

	"github.com/egoist/mygo"
	"github.com/yeisme/weft/pkg/apitypes"
)

const (
	maxCapturedPNGBytes = 64 << 20
	macScreencaptureBin = "/usr/sbin/screencapture"
)

var (
	errCaptureCancelled   = errors.New("capture_cancelled")
	errCaptureUnsupported = errors.New("capture_unsupported")
	errCaptureFailed      = errors.New("capture_failed")

	slurpGeometryRe = regexp.MustCompile(`^\d+,\d+\s+\d+x\d+$`)

	EventCapsuleCaptured = mygo.NewEvent[CapsuleCapturedEvent]("capsule.captured")
	EventLoupeReady      = mygo.NewEvent[ScreenFreezeResult]("capsule.loupe_ready")
)

type CapsuleCapturedEvent struct {
	AssetID     string `json:"asset_id"`
	SourceLabel string `json:"source_label"`
}

type CaptureRegionOptions struct {
	Stage          string   `json:"stage,omitempty"`
	CollectionID   string   `json:"collection_id,omitempty"`
	CollectionIDJS string   `json:"collectionId,omitempty"`
	Tags           []string `json:"tags,omitempty"`
	Title          string   `json:"title,omitempty"`
}

func (o CaptureRegionOptions) effectiveCollectionID() string {
	if s := strings.TrimSpace(o.CollectionID); s != "" {
		return s
	}
	return strings.TrimSpace(o.CollectionIDJS)
}

type CaptureRegionResult struct {
	Cancelled   bool                          `json:"cancelled"`
	Unsupported bool                          `json:"unsupported,omitempty"`
	Asset       *apitypes.IngestAssetResponse `json:"asset,omitempty"`
}

type ScreenFreezeResult struct {
	Cancelled     bool   `json:"cancelled"`
	Unsupported   bool   `json:"unsupported,omitempty"`
	OverlayOpened bool   `json:"overlay_opened,omitempty"`
	DataURL       string `json:"data_url,omitempty"`
	Width         int    `json:"width,omitempty"`
	Height        int    `json:"height,omitempty"`
}

type screenCaptureRunner func(ctx context.Context, name string, args ...string) ([]byte, error)
type screenCaptureLookPath func(file string) (string, error)

type screenCapturer interface {
	CaptureRegionPNG(ctx context.Context) ([]byte, error)
	CaptureFullscreenPNG(ctx context.Context) ([]byte, error)
	Supported() bool
}

type nativeCapturer struct {
	goos     string
	runCmd   screenCaptureRunner
	lookPath screenCaptureLookPath
	tempDir  string
}

func newNativeCapturer() *nativeCapturer {
	return &nativeCapturer{
		goos: runtime.GOOS,
		runCmd: func(ctx context.Context, name string, args ...string) ([]byte, error) {
			return exec.CommandContext(ctx, name, args...).CombinedOutput()
		},
		lookPath: exec.LookPath,
	}
}

func (c *nativeCapturer) effectiveOS() string {
	if c != nil && strings.TrimSpace(c.goos) != "" {
		return c.goos
	}
	return runtime.GOOS
}

func (c *nativeCapturer) Supported() bool {
	return c.platformSupported()
}

func (c *nativeCapturer) CaptureRegionPNG(ctx context.Context) ([]byte, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if ctx.Err() != nil {
		return nil, errCaptureCancelled
	}
	return c.captureRegionPlatform(ctx)
}

func (c *nativeCapturer) CaptureFullscreenPNG(ctx context.Context) ([]byte, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	if ctx.Err() != nil {
		return nil, errCaptureCancelled
	}
	return c.captureFullscreenPlatform(ctx)
}

// withTempCaptureFile allocates a private 0700 temp directory and hands the
// non-existent target PNG file path to fn, always removing the file and temp
// directory on return.
func (c *nativeCapturer) withTempCaptureFile(fn func(tmpPNG string) ([]byte, error)) ([]byte, error) {
	base := ""
	if c != nil {
		base = strings.TrimSpace(c.tempDir)
	}
	dir, err := os.MkdirTemp(base, "weft-cap-*")
	if err != nil {
		return nil, fmt.Errorf("%w: create temp dir: %v", errCaptureFailed, err)
	}
	defer func() { _ = os.RemoveAll(dir) }()
	tmpPNG := filepath.Join(dir, "capture.png")
	defer func() { _ = os.Remove(tmpPNG) }()
	return fn(tmpPNG)
}

func (c *nativeCapturer) captureRegionDarwin(ctx context.Context) ([]byte, error) {
	return c.withTempCaptureFile(func(tmpPNG string) ([]byte, error) {
		out, err := c.runCmd(ctx, macScreencaptureBin, "-i", "-s", "-x", tmpPNG)
		return readCapturedPNGOrClassifyCancel(ctx, tmpPNG, out, err)
	})
}

func (c *nativeCapturer) captureFullscreenDarwin(ctx context.Context) ([]byte, error) {
	return c.withTempCaptureFile(func(tmpPNG string) ([]byte, error) {
		out, err := c.runCmd(ctx, macScreencaptureBin, "-x", "-t", "png", tmpPNG)
		if err != nil {
			if ctx.Err() != nil {
				return nil, errCaptureCancelled
			}
			return nil, classifyCaptureError(out, err)
		}
		return readValidatedPNGFile(tmpPNG)
	})
}

func (c *nativeCapturer) captureRegionLinux(ctx context.Context) ([]byte, error) {
	if c.hasBinary("grim") && c.hasBinary("slurp") {
		return c.withTempCaptureFile(func(tmpPNG string) ([]byte, error) {
			geomOut, err := c.runCmd(ctx, "slurp")
			if err != nil {
				if ctx.Err() != nil {
					return nil, errCaptureCancelled
				}
				if isLikelyCancelExit(geomOut, err) {
					return nil, errCaptureCancelled
				}
				return nil, classifyCaptureError(geomOut, err)
			}
			geom := strings.TrimSpace(string(geomOut))
			if geom == "" {
				return nil, errCaptureCancelled
			}
			if !slurpGeometryRe.MatchString(geom) {
				return nil, fmt.Errorf("%w: invalid selection geometry", errCaptureFailed)
			}
			out, err := c.runCmd(ctx, "grim", "-g", geom, tmpPNG)
			if err != nil {
				if ctx.Err() != nil {
					return nil, errCaptureCancelled
				}
				return nil, classifyCaptureError(out, err)
			}
			return readValidatedPNGFile(tmpPNG)
		})
	}
	if c.hasBinary("gnome-screenshot") {
		return c.withTempCaptureFile(func(tmpPNG string) ([]byte, error) {
			out, err := c.runCmd(ctx, "gnome-screenshot", "-a", "-f", tmpPNG)
			return readCapturedPNGOrClassifyCancel(ctx, tmpPNG, out, err)
		})
	}
	return nil, errCaptureUnsupported
}

func (c *nativeCapturer) captureFullscreenLinux(ctx context.Context) ([]byte, error) {
	if c.hasBinary("grim") {
		return c.withTempCaptureFile(func(tmpPNG string) ([]byte, error) {
			out, err := c.runCmd(ctx, "grim", tmpPNG)
			if err != nil {
				if ctx.Err() != nil {
					return nil, errCaptureCancelled
				}
				return nil, classifyCaptureError(out, err)
			}
			return readValidatedPNGFile(tmpPNG)
		})
	}
	if c.hasBinary("gnome-screenshot") {
		return c.withTempCaptureFile(func(tmpPNG string) ([]byte, error) {
			out, err := c.runCmd(ctx, "gnome-screenshot", "-f", tmpPNG)
			if err != nil {
				if ctx.Err() != nil {
					return nil, errCaptureCancelled
				}
				return nil, classifyCaptureError(out, err)
			}
			return readValidatedPNGFile(tmpPNG)
		})
	}
	return nil, errCaptureUnsupported
}

func (c *nativeCapturer) hasBinary(name string) bool {
	if c == nil || c.lookPath == nil {
		return false
	}
	_, err := c.lookPath(name)
	return err == nil
}

func readCapturedPNGOrClassifyCancel(ctx context.Context, tmpPNG string, cmdOut []byte, cmdErr error) ([]byte, error) {
	if ctx.Err() != nil {
		return nil, errCaptureCancelled
	}
	info, statErr := os.Stat(tmpPNG)
	if cmdErr != nil {
		if (os.IsNotExist(statErr) || (statErr == nil && info.Size() == 0)) && isLikelyCancelExit(cmdOut, cmdErr) {
			return nil, errCaptureCancelled
		}
		return nil, classifyCaptureError(cmdOut, cmdErr)
	}
	if os.IsNotExist(statErr) || (statErr == nil && info.Size() == 0) {
		// macOS screencapture -i exits 0 without writing the output file when user presses Esc.
		return nil, errCaptureCancelled
	}
	if statErr != nil {
		return nil, fmt.Errorf("%w: stat capture file: %v", errCaptureFailed, statErr)
	}
	return readValidatedPNGFile(tmpPNG)
}

func readValidatedPNGFile(tmpPNG string) ([]byte, error) {
	info, err := os.Stat(tmpPNG)
	if err != nil {
		return nil, fmt.Errorf("%w: missing capture output", errCaptureFailed)
	}
	if info.Size() <= 0 || info.Size() > maxCapturedPNGBytes {
		return nil, fmt.Errorf("%w: invalid capture size", errCaptureFailed)
	}
	raw, err := os.ReadFile(tmpPNG)
	if err != nil {
		return nil, fmt.Errorf("%w: read capture output", errCaptureFailed)
	}
	pngBytes, err := ensurePNGBytes(raw)
	if err != nil {
		return nil, fmt.Errorf("%w: invalid image output", errCaptureFailed)
	}
	return pngBytes, nil
}

func isLikelyCancelExit(cmdOut []byte, err error) bool {
	msg := strings.ToLower(strings.TrimSpace(string(cmdOut)))
	for _, fatal := range []string{"permission", "not authorized", "could not create image", "screen recording", "no such file", "cannot open display", "wayland", "failed to connect"} {
		if strings.Contains(msg, fatal) {
			return false
		}
	}
	if strings.Contains(msg, "cancel") || strings.Contains(msg, "abort") {
		return true
	}
	var exitErr *exec.ExitError
	if errors.As(err, &exitErr) && exitErr.ExitCode() == 1 {
		return true
	}
	return msg == "" && errors.Is(err, errCaptureCancelled)
}

func classifyCaptureError(cmdOut []byte, err error) error {
	if errors.Is(err, errCaptureCancelled) {
		return errCaptureCancelled
	}
	if errors.Is(err, errCaptureUnsupported) {
		return errCaptureUnsupported
	}
	msg := strings.ToLower(strings.TrimSpace(string(cmdOut)))
	if strings.Contains(msg, "permission") || strings.Contains(msg, "not authorized") || strings.Contains(msg, "screen recording") {
		return fmt.Errorf("%w: screen recording permission required", errCaptureFailed)
	}
	return fmt.Errorf("%w: %v", errCaptureFailed, err)
}

func encodeScreenFreezeFrame(pngBytes []byte) (ScreenFreezeResult, error) {
	if len(pngBytes) == 0 || len(pngBytes) > maxCapturedPNGBytes {
		return ScreenFreezeResult{}, fmt.Errorf("%w: invalid freeze frame size", errCaptureFailed)
	}
	cfg, err := png.DecodeConfig(bytes.NewReader(pngBytes))
	if err != nil || cfg.Width <= 0 || cfg.Height <= 0 {
		return ScreenFreezeResult{}, fmt.Errorf("%w: invalid png frame", errCaptureFailed)
	}
	return ScreenFreezeResult{
		Cancelled: false,
		DataURL:   "data:image/png;base64," + base64.StdEncoding.EncodeToString(pngBytes),
		Width:     cfg.Width,
		Height:    cfg.Height,
	}, nil
}
