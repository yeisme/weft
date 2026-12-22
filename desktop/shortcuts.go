package main

import (
	"log"
	"regexp"
	"strings"
)

var acceleratorPattern = regexp.MustCompile(`^(?i)(CmdOrCtrl|Ctrl|Alt|Shift|Command|Super)(\+(CmdOrCtrl|Ctrl|Alt|Shift|Command|Super))*(\+([A-Za-z0-9]|Space|F[1-9]|F1[0-2]))$`)

func isValidAccelerator(acc string) bool {
	return acceleratorPattern.MatchString(strings.TrimSpace(acc))
}

func resolveCapsuleHotkey(getenv func(string) string) string {
	if getenv != nil {
		if v := strings.TrimSpace(getenv(capsuleHotkeyEnvVar)); v != "" && isValidAccelerator(v) {
			return v
		}
	}
	return defaultCapsuleHotkey
}

func resolveOptionalHotkey(getenv func(string) string, envVar, fallback string) string {
	if getenv != nil {
		raw := strings.TrimSpace(getenv(envVar))
		if raw != "" {
			switch strings.ToLower(raw) {
			case "off", "none", "false", "disabled":
				return ""
			}
			if isValidAccelerator(raw) {
				return raw
			}
		}
	}
	return fallback
}

func resolveCaptureRegionHotkey(getenv func(string) string) string {
	return resolveOptionalHotkey(getenv, captureRegionHotkeyEnvVar, defaultCaptureRegionHotkey)
}

func resolveEyedropperHotkey(getenv func(string) string) string {
	return resolveOptionalHotkey(getenv, eyedropperHotkeyEnvVar, defaultEyedropperHotkey)
}

// registerGlobalShortcut validates acc against acceleratorPattern and invokes
// register. On invalid input or OS registration failure (e.g., shortcut conflict
// or headless session), it logs and returns false so the tray menu remains the
// graceful fallback.
func registerGlobalShortcut(acc string, fn func(), register func(string, func()) error) bool {
	clean := strings.TrimSpace(acc)
	if !isValidAccelerator(clean) || fn == nil || register == nil {
		return false
	}
	if err := register(clean, fn); err != nil {
		log.Printf("global shortcut %q unavailable (use tray menu fallback): %v", clean, err)
		return false
	}
	return true
}
