package domain

// PreviewState says what the library can show for a file.
type PreviewState string

const (
	PreviewPending PreviewState = "pending" // waiting for its turn on this computer
	PreviewReady   PreviewState = "ready"   // there is a picture, or the file is its own picture
	PreviewClient  PreviewState = "client"  // only an open Studio window can draw it
	PreviewNone    PreviewState = "none"    // nothing here can draw it; PreviewNote says why
)

// BlobFacts is what a file says about itself. Every field is read from the file and left out when the file does not
// carry it. Nothing here is estimated.
type BlobFacts struct {
	// Pictures
	Camera   string   `json:"camera,omitempty"`
	Lens     string   `json:"lens,omitempty"`
	Shutter  string   `json:"shutter,omitempty"` // "1/250"
	Aperture float64  `json:"aperture,omitempty"`
	ISO      int      `json:"iso,omitempty"`
	FocalMM  float64  `json:"focal_mm,omitempty"`
	TakenAt  string   `json:"taken_at,omitempty"` // as written by the camera, without a zone
	Layers   []string `json:"layers,omitempty"`   // top first, at most 200
	Frames   int      `json:"frames,omitempty"`   // animated pictures

	// Film and sound
	FPS        float64 `json:"fps,omitempty"`
	VideoCodec string  `json:"video_codec,omitempty"`
	AudioCodec string  `json:"audio_codec,omitempty"`

	// Reading
	Title  string      `json:"title,omitempty"`
	Author string      `json:"author,omitempty"`
	Pages  int         `json:"pages,omitempty"`
	Slides int         `json:"slides,omitempty"`
	Words  int         `json:"words,omitempty"` // CJK characters count as one word each
	Sheets []SheetFact `json:"sheets,omitempty"`
	Grid   [][]string  `json:"grid,omitempty"` // the first cells of the first sheet, at most 6 rows by 5 columns of 24 characters

	// Fonts
	FontFamily string     `json:"font_family,omitempty"`
	FontStyle  string     `json:"font_style,omitempty"`
	Faces      int        `json:"faces,omitempty"`
	Glyphs     int        `json:"glyphs,omitempty"`
	Axes       []FontAxis `json:"axes,omitempty"`

	// 3D
	Triangles  int `json:"triangles,omitempty"`
	Vertices   int `json:"vertices,omitempty"`
	Materials  int `json:"materials,omitempty"`
	Animations int `json:"animations,omitempty"`

	// Archives
	Entries int `json:"entries,omitempty"`

	// Other views kept next to the cover, by the name of their content variant: strip, turntable, sheet
	Views []string `json:"views,omitempty"`
}

type SheetFact struct {
	Name string `json:"name"`
	Rows int    `json:"rows"`
	Cols int    `json:"cols"`
}

type FontAxis struct {
	Tag     string  `json:"tag"` // "wght"
	Min     float64 `json:"min"`
	Default float64 `json:"default"`
	Max     float64 `json:"max"`
}
