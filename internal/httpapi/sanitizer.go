package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"strconv"
	"strings"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/mcpserver"
	"github.com/yeisme/weft/pkg/apitypes"
)

func ContainsHostAbsolutePath(s string) bool      { return mcpserver.ContainsHostAbsolutePath(s) }
func SanitizeString(s string) string              { return mcpserver.SanitizeString(s) }
func SanitizeMap(m map[string]any) map[string]any { return mcpserver.SanitizeMap(m) }

func WriteJSON(w http.ResponseWriter, status int, payload any) {
	studioV2 := w.Header().Get("X-Weft-Internal-Protocol") == "v2"
	w.Header().Del("X-Weft-Internal-Protocol")
	if studioV2 {
		w.Header().Set("Content-Type", apitypes.StudioV2Accept)
		w.Header().Add("Vary", "Accept")
		payload = apitypes.StudioResponseEnvelope{
			Data: payload,
			Meta: apitypes.StudioResponseMeta{
				API:       apitypes.APIVersion,
				RequestID: w.Header().Get("X-Request-ID"),
			},
		}
	}
	writeJSONBody(w, status, payload)
}

func writeJSONBody(w http.ResponseWriter, status int, payload any) {
	if w.Header().Get("Content-Type") == "" {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
	}
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if w.Header().Get("Cache-Control") == "" {
		w.Header().Set("Cache-Control", "no-store")
	}
	w.WriteHeader(status)
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(payload)
}

func WriteError(w http.ResponseWriter, err error) {
	if err == nil {
		return
	}
	var maxBytesErr *http.MaxBytesError
	switch {
	case errors.As(err, &maxBytesErr):
		writeErrorCode(w, domain.ErrPayloadTooLarge, "request body exceeds maximum allowed size", nil)
	case errors.Is(err, context.DeadlineExceeded):
		writeErrorCode(w, domain.ErrRepoBusy, "operation timed out", nil)
	case errors.Is(err, os.ErrNotExist):
		writeErrorCode(w, domain.ErrNotFound, "resource not found", nil)
	case errors.Is(err, os.ErrPermission):
		writeErrorCode(w, domain.ErrPathDenied, "access denied", nil)
	default:
		if apiErr, ok := domain.AsAPIError(err); ok {
			code := apiErr.Code
			if code == "" {
				code = domain.ErrInternal
			}
			msg := SanitizeString(apiErr.Message)
			if msg == "" {
				msg = defaultMessageForCode(code)
			}
			writeErrorPayload(w, code.HTTPStatus(), apitypes.ErrorDetail{
				Code: string(code), Message: msg, Details: SanitizeMap(apiErr.Details), Retryable: apiErr.Retryable,
			})
			return
		}
		writeErrorCode(w, domain.ErrInternal, "internal server error", nil)
	}
}

func writeErrorCode(w http.ResponseWriter, code domain.ErrorCode, message string, details map[string]any) {
	if message == "" {
		message = defaultMessageForCode(code)
	}
	writeErrorPayload(w, code.HTTPStatus(), apitypes.ErrorDetail{
		Code: string(code), Message: SanitizeString(message), Details: SanitizeMap(details), Retryable: code.DefaultRetryable(),
	})
}

func writeErrorPayload(w http.ResponseWriter, status int, detail apitypes.ErrorDetail) {
	if w.Header().Get("X-Weft-Internal-Protocol") == "v2" {
		w.Header().Del("X-Weft-Internal-Protocol")
		w.Header().Set("Content-Type", apitypes.StudioV2Accept)
		w.Header().Add("Vary", "Accept")
		writeJSONBody(w, status, apitypes.StudioErrorEnvelope{
			Error: detail,
			Meta: apitypes.StudioResponseMeta{
				API:       apitypes.APIVersion,
				RequestID: w.Header().Get("X-Request-ID"),
			},
		})
		return
	}
	WriteJSON(w, status, apitypes.ErrorEnvelope{Error: detail})
}

func acceptsStudioV2(raw string) bool {
	for _, mediaType := range strings.Split(raw, ",") {
		parts := strings.Split(mediaType, ";")
		if strings.TrimSpace(parts[0]) != apitypes.StudioV2Accept {
			continue
		}
		quality := 1.0
		for _, param := range parts[1:] {
			keyValue := strings.SplitN(strings.TrimSpace(param), "=", 2)
			if len(keyValue) == 2 && strings.EqualFold(strings.TrimSpace(keyValue[0]), "q") {
				if parsed, err := strconv.ParseFloat(strings.TrimSpace(keyValue[1]), 64); err == nil {
					quality = parsed
				}
			}
		}
		if quality > 0 {
			return true
		}
	}
	return false
}

var defaultErrMessages = map[domain.ErrorCode]string{
	domain.ErrInvalidArgument:             "invalid request argument",
	domain.ErrPathDenied:                  "path denied",
	domain.ErrMetadataFileReadonly:        "metadata file is read-only",
	domain.ErrForbiddenOrigin:             "forbidden origin or credentials",
	domain.ErrNotFound:                    "resource not found",
	domain.ErrSolutionExists:              "solution already exists",
	domain.ErrRepoBusy:                    "repository is busy",
	domain.ErrRevisionConflict:            "revision conflict",
	domain.ErrPayloadTooLarge:             "request body too large",
	domain.ErrUnsupportedMedia:            "unsupported media type",
	domain.ErrRegistryFailed:              "registry command failed",
	domain.ErrPreconditionRequired:        "If-Match header is required",
	domain.ErrHistoryConfirmationRequired: "refresh and confirm history sharing before sending",
	domain.ErrDaemonRequired:              "daemon control plane is required",
}

func defaultMessageForCode(code domain.ErrorCode) string {
	if msg, ok := defaultErrMessages[code]; ok {
		return msg
	}
	return "internal server error"
}
