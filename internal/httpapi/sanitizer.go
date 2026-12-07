package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/mcpserver"
	"github.com/yeisme/weft/pkg/apitypes"
)

func ContainsHostAbsolutePath(s string) bool      { return mcpserver.ContainsHostAbsolutePath(s) }
func SanitizeString(s string) string              { return mcpserver.SanitizeString(s) }
func SanitizeMap(m map[string]any) map[string]any { return mcpserver.SanitizeMap(m) }

func WriteJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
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
			WriteJSON(w, code.HTTPStatus(), apitypes.ErrorEnvelope{Error: apitypes.ErrorDetail{
				Code: string(code), Message: msg, Details: SanitizeMap(apiErr.Details), Retryable: apiErr.Retryable,
			}})
			return
		}
		writeErrorCode(w, domain.ErrInternal, "internal server error", nil)
	}
}

func writeErrorCode(w http.ResponseWriter, code domain.ErrorCode, message string, details map[string]any) {
	if message == "" {
		message = defaultMessageForCode(code)
	}
	WriteJSON(w, code.HTTPStatus(), apitypes.ErrorEnvelope{Error: apitypes.ErrorDetail{
		Code: string(code), Message: SanitizeString(message), Details: SanitizeMap(details), Retryable: code.DefaultRetryable(),
	}})
}

var defaultErrMessages = map[domain.ErrorCode]string{
	domain.ErrInvalidArgument:      "invalid request argument",
	domain.ErrPathDenied:           "path denied",
	domain.ErrMetadataFileReadonly: "metadata file is read-only",
	domain.ErrForbiddenOrigin:      "forbidden origin or credentials",
	domain.ErrNotFound:             "resource not found",
	domain.ErrSolutionExists:       "solution already exists",
	domain.ErrRepoBusy:             "repository is busy",
	domain.ErrRevisionConflict:     "revision conflict",
	domain.ErrPayloadTooLarge:      "request body too large",
	domain.ErrUnsupportedMedia:     "unsupported media type",
	domain.ErrRegistryFailed:       "registry command failed",
	domain.ErrPreconditionRequired: "If-Match header is required",
	domain.ErrDaemonRequired:       "daemon control plane is required",
}

func defaultMessageForCode(code domain.ErrorCode) string {
	if msg, ok := defaultErrMessages[code]; ok {
		return msg
	}
	return "internal server error"
}
