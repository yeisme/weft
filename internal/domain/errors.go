package domain

import (
	"errors"
	"fmt"
	"net/http"
)

// ErrorCode is a stable machine-readable error identifier returned across
// the Weft kernel, HTTP /api/v1 responses, and MCP tools.
type ErrorCode string

const (
	ErrValidationFailed            ErrorCode = "VALIDATION_FAILED"
	ErrInvalidArgument             ErrorCode = "INVALID_ARGUMENT"
	ErrPathDenied                  ErrorCode = "PATH_DENIED"
	ErrMetadataFileReadonly        ErrorCode = "METADATA_FILE_READONLY"
	ErrForbiddenOrigin             ErrorCode = "FORBIDDEN_ORIGIN"
	ErrNotFound                    ErrorCode = "NOT_FOUND"
	ErrSolutionExists              ErrorCode = "SOLUTION_EXISTS"
	ErrRepoBusy                    ErrorCode = "REPO_BUSY"
	ErrEvidenceImmutable           ErrorCode = "EVIDENCE_IMMUTABLE"
	ErrStaleTemplateDigest         ErrorCode = "STALE_TEMPLATE_DIGEST"
	ErrRevisionConflict            ErrorCode = "REVISION_CONFLICT"
	ErrPayloadTooLarge             ErrorCode = "PAYLOAD_TOO_LARGE"
	ErrUnsupportedMedia            ErrorCode = "UNSUPPORTED_MEDIA"
	ErrRegistryFailed              ErrorCode = "REGISTRY_FAILED"
	ErrLocked                      ErrorCode = "LOCKED"
	ErrPreconditionRequired        ErrorCode = "PRECONDITION_REQUIRED"
	ErrHistoryConfirmationRequired ErrorCode = "HISTORY_CONFIRMATION_REQUIRED"
	ErrInternal                    ErrorCode = "INTERNAL"
	ErrRegistryUnavailable         ErrorCode = "REGISTRY_UNAVAILABLE"
	ErrDaemonRequired              ErrorCode = "DAEMON_REQUIRED"
	ErrDaemonVersionSkew           ErrorCode = "DAEMON_VERSION_SKEW"
	ErrDaemonBusyUpgrade           ErrorCode = "DAEMON_BUSY_UPGRADE"
	ErrDaemonUnhealthy             ErrorCode = "DAEMON_UNHEALTHY"
)

// HTTPStatus maps each stable ErrorCode to its canonical HTTP status code.
func (c ErrorCode) HTTPStatus() int {
	switch c {
	case ErrInvalidArgument:
		return http.StatusBadRequest
	case ErrPathDenied, ErrMetadataFileReadonly, ErrForbiddenOrigin:
		return http.StatusForbidden
	case ErrNotFound:
		return http.StatusNotFound
	case ErrSolutionExists, ErrRepoBusy, ErrEvidenceImmutable, ErrStaleTemplateDigest:
		return http.StatusConflict
	case ErrRevisionConflict:
		return http.StatusPreconditionFailed
	case ErrPayloadTooLarge:
		return http.StatusRequestEntityTooLarge
	case ErrUnsupportedMedia:
		return http.StatusUnsupportedMediaType
	case ErrRegistryFailed, ErrValidationFailed:
		return http.StatusUnprocessableEntity
	case ErrLocked:
		return http.StatusLocked
	case ErrPreconditionRequired, ErrHistoryConfirmationRequired:
		return http.StatusPreconditionRequired
	case ErrRegistryUnavailable, ErrDaemonRequired, ErrDaemonVersionSkew, ErrDaemonBusyUpgrade, ErrDaemonUnhealthy:
		return http.StatusServiceUnavailable
	case ErrInternal:
		return http.StatusInternalServerError
	default:
		return http.StatusInternalServerError
	}
}

// DefaultRetryable returns true when a caller may safely retry the operation.
func (c ErrorCode) DefaultRetryable() bool {
	switch c {
	case ErrRepoBusy, ErrRegistryUnavailable, ErrDaemonBusyUpgrade, ErrDaemonUnhealthy:
		return true
	default:
		return false
	}
}

// APIError is a sanitized, structured domain error suitable for HTTP/MCP
// translation. Cause is intentionally omitted from JSON serialization so host
// filesystem paths and raw OS errors are never leaked to clients.
type APIError struct {
	Code      ErrorCode      `json:"code"`
	Message   string         `json:"message"`
	Details   map[string]any `json:"details,omitempty"`
	Retryable bool           `json:"retryable"`
	Cause     error          `json:"-"`
}

// NewError creates a new sanitized APIError for the given code and message.
func NewError(code ErrorCode, message string) *APIError {
	return &APIError{
		Code:      code,
		Message:   message,
		Retryable: code.DefaultRetryable(),
	}
}

// WrapError creates an APIError that retains an internal Cause for logging
// and errors.Is/As inspection while keeping Message safe for external output.
func WrapError(code ErrorCode, message string, cause error) *APIError {
	return &APIError{
		Code:      code,
		Message:   message,
		Retryable: code.DefaultRetryable(),
		Cause:     cause,
	}
}

// Error implements the error interface using only the sanitized code and message.
func (e *APIError) Error() string {
	if e == nil {
		return ""
	}
	if e.Message == "" {
		return string(e.Code)
	}
	return fmt.Sprintf("%s: %s", e.Code, e.Message)
}

// Unwrap returns the underlying internal error cause.
func (e *APIError) Unwrap() error {
	if e == nil {
		return nil
	}
	return e.Cause
}

// HTTPStatus returns the HTTP status code associated with this error.
func (e *APIError) HTTPStatus() int {
	if e == nil {
		return http.StatusOK
	}
	return e.Code.HTTPStatus()
}

// WithDetails attaches structured, path-free metadata to the error.
func (e *APIError) WithDetails(details map[string]any) *APIError {
	if e == nil {
		return nil
	}
	e.Details = details
	return e
}

// WithRetryable overrides the default retryable flag.
func (e *APIError) WithRetryable(retryable bool) *APIError {
	if e == nil {
		return nil
	}
	e.Retryable = retryable
	return e
}

// AsAPIError extracts an *APIError from err if present.
func AsAPIError(err error) (*APIError, bool) {
	if err == nil {
		return nil, false
	}
	var apiErr *APIError
	if errors.As(err, &apiErr) {
		return apiErr, true
	}
	return nil, false
}
