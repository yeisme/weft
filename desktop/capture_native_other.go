//go:build !darwin

package main

import "context"

func (c *nativeCapturer) platformSupported() bool {
	switch c.effectiveOS() {
	case "linux":
		return (c.hasBinary("grim") && c.hasBinary("slurp")) || c.hasBinary("gnome-screenshot")
	default:
		return false
	}
}

func (c *nativeCapturer) captureRegionPlatform(ctx context.Context) ([]byte, error) {
	switch c.effectiveOS() {
	case "linux":
		return c.captureRegionLinux(ctx)
	default:
		return nil, errCaptureUnsupported
	}
}

func (c *nativeCapturer) captureFullscreenPlatform(ctx context.Context) ([]byte, error) {
	switch c.effectiveOS() {
	case "linux":
		return c.captureFullscreenLinux(ctx)
	default:
		return nil, errCaptureUnsupported
	}
}
