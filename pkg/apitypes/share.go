package apitypes

type ShareVisibility string

const (
	SharePublic   ShareVisibility = "public"
	ShareUnlisted ShareVisibility = "unlisted"
	ShareSealed   ShareVisibility = "sealed"
)

type ShareAuditRequest struct {
	SourceKind string          `json:"source_kind"`
	SourceID   string          `json:"source_id"`
	Visibility ShareVisibility `json:"visibility"`
}
type ShareAuditResponse struct {
	SourceKind    string          `json:"source_kind"`
	SourceID      string          `json:"source_id"`
	Visibility    ShareVisibility `json:"visibility"`
	EligibleCount int             `json:"eligible_count"`
	ExcludedCount int             `json:"excluded_count"`
	TotalBytes    int64           `json:"total_bytes"`
	HasSummary    bool            `json:"has_summary"`
	Ready         bool            `json:"ready"`
	Warnings      []string        `json:"warnings"`
}
type ShareExportRequest struct {
	SourceKind string          `json:"source_kind"`
	SourceID   string          `json:"source_id"`
	Title      string          `json:"title,omitempty"`
	SeriesID   string          `json:"series_id,omitempty"`
	Visibility ShareVisibility `json:"visibility"`
	Locale     string          `json:"locale,omitempty"`
	OutputDir  string          `json:"output_dir,omitempty"`
	ZipPath    string          `json:"zip_path,omitempty"`
}
type ShareSeriesDTO struct {
	ID            string          `json:"id"`
	SourceKind    string          `json:"source_kind"`
	SourceID      string          `json:"source_id"`
	Title         string          `json:"title"`
	Visibility    ShareVisibility `json:"visibility"`
	Locale        string          `json:"locale"`
	SiteURL       string          `json:"site_url"`
	LatestVersion int             `json:"latest_version"`
	CreatedAt     string          `json:"created_at"`
	UpdatedAt     string          `json:"updated_at"`
}
type ListShareSeriesResponse struct {
	Items []ShareSeriesDTO `json:"items"`
}
type ShareVersionDTO struct {
	SeriesID      string `json:"series_id"`
	Version       int    `json:"version"`
	ExportedAt    string `json:"exported_at"`
	ContentSHA256 string `json:"content_sha256"`
	AssetCount    int    `json:"asset_count"`
	Bytes         int64  `json:"bytes"`
}
type ListShareVersionsResponse struct {
	Items []ShareVersionDTO `json:"items"`
}
type ShareCodeDTO struct {
	ID        string `json:"id"`
	SeriesID  string `json:"series_id"`
	Label     string `json:"label"`
	CreatedAt string `json:"created_at"`
	RevokedAt string `json:"revoked_at,omitempty"`
	Code      string `json:"code,omitempty"`
	Link      string `json:"link,omitempty"`
}
type CreateShareCodeRequest struct {
	Label string `json:"label,omitempty"`
}
type ListShareCodesResponse struct {
	Items []ShareCodeDTO `json:"items"`
}
type ShareExportResponse struct {
	Series  ShareSeriesDTO  `json:"series"`
	Version ShareVersionDTO `json:"version"`
	Codes   []ShareCodeDTO  `json:"codes,omitempty"`
}
type ShareImportRequest struct {
	Source       string `json:"source"`
	Code         string `json:"code,omitempty"`
	DryRun       bool   `json:"dry_run,omitempty"`
	AcceptNewKey bool   `json:"accept_new_key,omitempty"`
}
