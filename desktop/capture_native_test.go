package main

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestNativeCaptureDarwinRegionSuccessAndCleanup(t *testing.T) {
	tmpBase := t.TempDir()
	pngData := samplePNGBytes(t)
	var seenName string
	var seenArgs []string
	var capturedPath string

	capImpl := &nativeCapturer{
		goos:    "darwin",
		tempDir: tmpBase,
		runCmd: func(_ context.Context, name string, args ...string) ([]byte, error) {
			seenName = name
			seenArgs = append([]string(nil), args...)
			capturedPath = args[len(args)-1]
			if err := os.WriteFile(capturedPath, pngData, 0o600); err != nil {
				return nil, err
			}
			return nil, nil
		},
	}

	got, err := capImpl.CaptureRegionPNG(context.Background())
	if err != nil {
		t.Fatalf("CaptureRegionPNG error: %v", err)
	}
	if seenName != macScreencaptureBin {
		t.Fatalf("command=%q, want %q", seenName, macScreencaptureBin)
	}
	if len(seenArgs) != 4 || seenArgs[0] != "-i" || seenArgs[1] != "-s" || seenArgs[2] != "-x" {
		t.Fatalf("args=%v, want [-i -s -x <tmp.png>]", seenArgs)
	}
	if !bytes.Equal(got, pngData) {
		t.Fatal("returned PNG bytes mismatch")
	}
	if _, statErr := os.Stat(capturedPath); !os.IsNotExist(statErr) {
		t.Fatalf("expected temp capture file %q to be cleaned up, statErr=%v", capturedPath, statErr)
	}
	entries, err := os.ReadDir(tmpBase)
	if err != nil || len(entries) != 0 {
		t.Fatalf("expected temp capture dir cleaned up, entries=%v err=%v", entries, err)
	}
}

func TestNativeCaptureDarwinCancelVsPermissionError(t *testing.T) {
	t.Run("esc cancel exits 0 without writing file", func(t *testing.T) {
		capImpl := &nativeCapturer{
			goos:    "darwin",
			tempDir: t.TempDir(),
			runCmd: func(_ context.Context, _ string, _ ...string) ([]byte, error) {
				return nil, nil
			},
		}
		_, err := capImpl.CaptureRegionPNG(context.Background())
		if !errors.Is(err, errCaptureCancelled) {
			t.Fatalf("err=%v, want errCaptureCancelled", err)
		}
	})

	t.Run("screen recording permission error is not misclassified as cancel", func(t *testing.T) {
		capImpl := &nativeCapturer{
			goos:    "darwin",
			tempDir: t.TempDir(),
			runCmd: func(_ context.Context, _ string, _ ...string) ([]byte, error) {
				return []byte("could not create image from display: screen recording permission denied"), errors.New("exit status 1")
			},
		}
		_, err := capImpl.CaptureRegionPNG(context.Background())
		if !errors.Is(err, errCaptureFailed) || errors.Is(err, errCaptureCancelled) {
			t.Fatalf("err=%v, want errCaptureFailed (not cancelled)", err)
		}
	})
}

func TestNativeCaptureDarwinFreezeFrame(t *testing.T) {
	pngData := samplePNGBytes(t)
	var seenArgs []string
	capImpl := &nativeCapturer{
		goos:    "darwin",
		tempDir: t.TempDir(),
		runCmd: func(_ context.Context, name string, args ...string) ([]byte, error) {
			if name != macScreencaptureBin {
				t.Fatalf("unexpected bin %q", name)
			}
			seenArgs = append([]string(nil), args...)
			outPath := args[len(args)-1]
			return nil, os.WriteFile(outPath, pngData, 0o600)
		},
	}

	raw, err := capImpl.CaptureFullscreenPNG(context.Background())
	if err != nil {
		t.Fatalf("CaptureFullscreenPNG error: %v", err)
	}
	if len(seenArgs) != 4 || seenArgs[0] != "-x" || seenArgs[1] != "-t" || seenArgs[2] != "png" {
		t.Fatalf("args=%v, want [-x -t png <tmp.png>]", seenArgs)
	}
	frame, err := encodeScreenFreezeFrame(raw)
	if err != nil {
		t.Fatalf("encodeScreenFreezeFrame error: %v", err)
	}
	if frame.Width != 4 || frame.Height != 4 || !strings.HasPrefix(frame.DataURL, "data:image/png;base64,") {
		t.Fatalf("unexpected frame: %+v", frame)
	}
}

func TestNativeCaptureLinuxAndWindowsFallbacks(t *testing.T) {
	pngData := samplePNGBytes(t)

	t.Run("linux grim+slurp", func(t *testing.T) {
		var calls []string
		capImpl := &nativeCapturer{
			goos:    "linux",
			tempDir: t.TempDir(),
			lookPath: func(file string) (string, error) {
				if file == "grim" || file == "slurp" {
					return "/usr/bin/" + file, nil
				}
				return "", errors.New("not found")
			},
			runCmd: func(_ context.Context, name string, args ...string) ([]byte, error) {
				calls = append(calls, name)
				if name == "slurp" {
					return []byte("10,20 200x120\n"), nil
				}
				if name == "grim" {
					return nil, os.WriteFile(args[len(args)-1], pngData, 0o600)
				}
				return nil, errors.New("unexpected")
			},
		}
		if !capImpl.Supported() {
			t.Fatal("expected grim+slurp linux capturer to report Supported()=true")
		}
		got, err := capImpl.CaptureRegionPNG(context.Background())
		if err != nil || !bytes.Equal(got, pngData) {
			t.Fatalf("linux grim+slurp = (%d bytes, %v)", len(got), err)
		}
		if len(calls) != 2 || calls[0] != "slurp" || calls[1] != "grim" {
			t.Fatalf("calls=%v, want [slurp grim]", calls)
		}
	})

	t.Run("linux gnome-screenshot fallback", func(t *testing.T) {
		capImpl := &nativeCapturer{
			goos:    "linux",
			tempDir: t.TempDir(),
			lookPath: func(file string) (string, error) {
				if file == "gnome-screenshot" {
					return "/usr/bin/gnome-screenshot", nil
				}
				return "", errors.New("not found")
			},
			runCmd: func(_ context.Context, name string, args ...string) ([]byte, error) {
				if name != "gnome-screenshot" {
					t.Fatalf("unexpected bin %q", name)
				}
				return nil, os.WriteFile(args[len(args)-1], pngData, 0o600)
			},
		}
		got, err := capImpl.CaptureRegionPNG(context.Background())
		if err != nil || !bytes.Equal(got, pngData) {
			t.Fatalf("linux gnome-screenshot = (%d bytes, %v)", len(got), err)
		}
		gotFull, err := capImpl.CaptureFullscreenPNG(context.Background())
		if err != nil || !bytes.Equal(gotFull, pngData) {
			t.Fatalf("linux gnome-screenshot fullscreen = (%d bytes, %v)", len(gotFull), err)
		}
	})

	t.Run("windows returns graceful unsupported error", func(t *testing.T) {
		capImpl := &nativeCapturer{
			goos:     "windows",
			tempDir:  t.TempDir(),
			lookPath: func(string) (string, error) { return "", errors.New("not found") },
		}
		if capImpl.Supported() {
			t.Fatal("expected windows capturer to report Supported()=false")
		}
		if _, err := capImpl.CaptureRegionPNG(context.Background()); !errors.Is(err, errCaptureUnsupported) {
			t.Fatalf("windows region err=%v, want errCaptureUnsupported", err)
		}
		if _, err := capImpl.CaptureFullscreenPNG(context.Background()); !errors.Is(err, errCaptureUnsupported) {
			t.Fatalf("windows fullscreen err=%v, want errCaptureUnsupported", err)
		}
	})

	t.Run("linux rejects unsafe slurp geometry", func(t *testing.T) {
		capImpl := &nativeCapturer{
			goos:    "linux",
			tempDir: t.TempDir(),
			lookPath: func(file string) (string, error) {
				if file == "grim" || file == "slurp" {
					return "/usr/bin/" + file, nil
				}
				return "", errors.New("not found")
			},
			runCmd: func(_ context.Context, name string, _ ...string) ([]byte, error) {
				if name == "slurp" {
					return []byte("$(rm -rf /)"), nil
				}
				t.Fatal("grim must not be invoked with invalid geometry")
				return nil, nil
			},
		}
		if _, err := capImpl.CaptureRegionPNG(context.Background()); !errors.Is(err, errCaptureFailed) {
			t.Fatalf("invalid geometry err=%v, want errCaptureFailed", err)
		}
	})

	// Sanity check: temp directory cleanup also works when runCmd errors.
	tmpErrBase := t.TempDir()
	failCap := &nativeCapturer{
		goos:    "darwin",
		tempDir: tmpErrBase,
		runCmd: func(_ context.Context, _ string, args ...string) ([]byte, error) {
			_ = os.WriteFile(args[len(args)-1], []byte("not-a-png"), 0o600)
			return nil, nil
		},
	}
	if _, err := failCap.CaptureRegionPNG(context.Background()); !errors.Is(err, errCaptureFailed) {
		t.Fatalf("corrupt file err=%v, want errCaptureFailed", err)
	}
	if left, _ := os.ReadDir(filepath.Clean(tmpErrBase)); len(left) != 0 {
		t.Fatalf("expected temp dir clean after error, got %v", left)
	}
}
