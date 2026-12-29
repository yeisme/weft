package apitypes

type ProjectShareDTO struct {
	ID            string `json:"id"`
	ProjectID     string `json:"project_id"`
	Token         string `json:"token"`
	ShareURL      string `json:"share_url"`
	TitleOverride string `json:"title_override,omitempty"`
	Locale        string `json:"locale"`
	ShowTOC       bool   `json:"show_toc"`
	AllowDownload bool   `json:"allow_download"`
	HasPasscode   bool   `json:"has_passcode"`
	ExpiresAt     string `json:"expires_at,omitempty"`
	RevokedAt     string `json:"revoked_at,omitempty"`
	ViewCount     int    `json:"view_count"`
	CreatedAt     string `json:"created_at"`
	UpdatedAt     string `json:"updated_at"`
}

type ListProjectSharesResponse struct {
	Items []ProjectShareDTO `json:"items"`
	// BaseURL is where the links lead, also while there is none yet.
	BaseURL string `json:"base_url"`
}

type CreateProjectShareRequest struct {
	TitleOverride  string `json:"title_override,omitempty"`
	Locale         string `json:"locale,omitempty"`
	ShowTOC        *bool  `json:"show_toc,omitempty"`
	AllowDownload  *bool  `json:"allow_download,omitempty"`
	ExpiresInHours *int   `json:"expires_in_hours,omitempty"`
	Passcode       string `json:"passcode,omitempty"`
}

type PatchProjectShareRequest struct {
	TitleOverride  *string `json:"title_override,omitempty"`
	Locale         *string `json:"locale,omitempty"`
	ShowTOC        *bool   `json:"show_toc,omitempty"`
	AllowDownload  *bool   `json:"allow_download,omitempty"`
	ExpiresInHours *int    `json:"expires_in_hours,omitempty"`
	Passcode       *string `json:"passcode,omitempty"`
	Revoked        *bool   `json:"revoked,omitempty"`
}

type PublicShareAssetDTO struct {
	AssetID    string `json:"asset_id"`
	Title      string `json:"title"`
	Summary    string `json:"summary,omitempty"`
	MediaKind  string `json:"media_kind"`
	Role       string `json:"role,omitempty"`
	ContentURL string `json:"content_url"`
	ThumbURL   string `json:"thumb_url,omitempty"`
	PreviewURL string `json:"preview_url,omitempty"`
}

type PublicShareTranslationDTO struct {
	Locale      string `json:"locale"`
	Title       string `json:"title"`
	Summary     string `json:"summary"`
	MarkdownDoc string `json:"markdown_doc"`
}

type PublicShareViewResponse struct {
	Share            ProjectShareDTO             `json:"share"`
	ProjectID        string                      `json:"project_id"`
	Slug             string                      `json:"slug"`
	Title            string                      `json:"title"`
	Summary          string                      `json:"summary"`
	Stage            string                      `json:"stage"`
	MarkdownDoc      string                      `json:"markdown_doc"`
	CoverURL         string                      `json:"cover_url,omitempty"`
	Tags             []string                    `json:"tags"`
	Assets           []PublicShareAssetDTO       `json:"assets"`
	Translations     []PublicShareTranslationDTO `json:"translations,omitempty"`
	PasscodeRequired bool                        `json:"passcode_required,omitempty"`
}
