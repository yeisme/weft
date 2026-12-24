// Package format is the one list of file formats Weft knows: how each is recognised, what kind of thing it is,
// and what may be done with it. Storage, import, search, previews and the interface all read this list, so a
// format is added here and nowhere else.
package format

import (
	"path"
	"strings"
)

// Family says what kind of thing a file is to the person who collected it. The interface draws one object per family.
type Family string

const (
	Photo   Family = "photo"   // flat pictures
	Raw     Family = "raw"     // camera negatives
	Vector  Family = "vector"  // scalable drawings
	Design  Family = "design"  // layered or tool-specific artwork
	Video   Family = "video"   //
	Audio   Family = "audio"   //
	Font    Family = "font"    //
	Model   Family = "model"   // 3D
	Book    Family = "book"    // paged reading
	Sheet   Family = "sheet"   // tables
	Slides  Family = "slides"  //
	Doc     Family = "doc"     // notes and word processing
	Code    Family = "code"    //
	Web     Family = "web"     // saved pages and prototypes
	Archive Family = "archive" //
	Other   Family = "other"   // kept, never interpreted
)

// Shows says whether a browser can show the original file itself.
type Shows uint8

const (
	No   Shows = iota // never: show a derived version
	Some              // depends on the browser or the codec: try, then fall back to the derived version
	Yes
)

// Format is one row of the list.
type Format struct {
	ID      string   // stable and lower case: stored in blob_facts.format, matched by `format:`, read by the interface
	Label   string   // what a person calls it, short enough for a badge
	Family  Family   //
	Kind    string   // the coarse media_kind older callers know: image, video, audio, document or interactive
	MIME    string   // stored in blobs.mime
	Exts    []string // lower case with the dot, the usual one first
	Browser Shows    //
	Text    bool     // holds text worth reading out and searching
	Open    bool     // may be handed to the computer's default app
}

// Unknown is what a file is when nothing in the list matches it.
// PreviewVersion is the edition of everything Weft makes from a file: its cover, facts and text. Raising it looks at every
// file again after an upgrade, and gives the covers new addresses, so that no browser goes on showing the old ones.
const PreviewVersion = 5

var Unknown = Format{ID: "other", Label: "FILE", Family: Other, Kind: "document", MIME: "application/octet-stream"}

func row(id, label string, fam Family, kind, mime string, show Shows, flags string, exts ...string) Format {
	return Format{ID: id, Label: label, Family: fam, Kind: kind, MIME: mime, Browser: show, Exts: exts,
		Text: strings.Contains(flags, "t"), Open: strings.Contains(flags, "o")}
}

// The flags column: t = has text to read out, o = may be opened in the default app. Pages, drawings with scripts,
// source code and archives are never handed to another app, because opening them can run something.
var table = []Format{
	row("jpeg", "JPG", Photo, "image", "image/jpeg", Yes, "o", ".jpg", ".jpeg", ".jpe", ".jfif"),
	row("png", "PNG", Photo, "image", "image/png", Yes, "o", ".png", ".apng"),
	row("gif", "GIF", Photo, "image", "image/gif", Yes, "o", ".gif"),
	row("webp", "WEBP", Photo, "image", "image/webp", Yes, "o", ".webp"),
	row("avif", "AVIF", Photo, "image", "image/avif", Yes, "o", ".avif", ".avifs"),
	row("bmp", "BMP", Photo, "image", "image/bmp", Yes, "o", ".bmp", ".dib"),
	row("ico", "ICO", Photo, "image", "image/x-icon", Yes, "o", ".ico", ".cur"),
	row("heic", "HEIC", Photo, "image", "image/heic", Some, "o", ".heic", ".heif", ".hif"),
	row("jxl", "JXL", Photo, "image", "image/jxl", Some, "o", ".jxl"),
	row("tiff", "TIFF", Photo, "image", "image/tiff", Some, "o", ".tiff", ".tif"),
	row("jp2", "JP2", Photo, "image", "image/jp2", Some, "o", ".jp2", ".j2k", ".jpf", ".jpx"),
	row("icns", "ICNS", Photo, "image", "image/icns", No, "o", ".icns"),
	row("exr", "EXR", Photo, "image", "image/x-exr", No, "o", ".exr"),
	row("hdr", "HDR", Photo, "image", "image/vnd.radiance", No, "o", ".hdr"),
	row("tga", "TGA", Photo, "image", "image/x-tga", No, "o", ".tga"),
	row("dds", "DDS", Photo, "image", "image/vnd-ms.dds", No, "o", ".dds"),

	row("dng", "DNG", Raw, "image", "image/x-adobe-dng", No, "o", ".dng"),
	row("cr2", "CR2", Raw, "image", "image/x-canon-cr2", No, "o", ".cr2"),
	row("cr3", "CR3", Raw, "image", "image/x-canon-cr3", No, "o", ".cr3"),
	row("nef", "NEF", Raw, "image", "image/x-nikon-nef", No, "o", ".nef", ".nrw"),
	row("arw", "ARW", Raw, "image", "image/x-sony-arw", No, "o", ".arw", ".sr2", ".srf"),
	row("raf", "RAF", Raw, "image", "image/x-fuji-raf", No, "o", ".raf"),
	row("orf", "ORF", Raw, "image", "image/x-olympus-orf", No, "o", ".orf"),
	row("rw2", "RW2", Raw, "image", "image/x-panasonic-rw2", No, "o", ".rw2"),
	row("pef", "PEF", Raw, "image", "image/x-pentax-pef", No, "o", ".pef"),
	row("srw", "SRW", Raw, "image", "image/x-samsung-srw", No, "o", ".srw"),

	row("svg", "SVG", Vector, "image", "image/svg+xml", Yes, "", ".svg"),
	row("eps", "EPS", Vector, "image", "application/postscript", No, "o", ".eps", ".ps"),

	row("psd", "PSD", Design, "image", "image/vnd.adobe.photoshop", No, "o", ".psd", ".psb"),
	row("ai", "AI", Design, "image", "application/illustrator", No, "o", ".ai"),
	row("sketch", "SKETCH", Design, "image", "application/x-sketch", No, "o", ".sketch"),
	row("fig", "FIG", Design, "image", "application/x-figma", No, "o", ".fig"),
	row("procreate", "PROCREATE", Design, "image", "application/x-procreate", No, "o", ".procreate"),
	row("xd", "XD", Design, "image", "application/vnd.adobe.xd", No, "o", ".xd"),
	row("kra", "KRITA", Design, "image", "application/x-krita", No, "o", ".kra", ".ora"),
	row("affinity", "AFFINITY", Design, "image", "application/x-affinity", No, "o", ".afphoto", ".afdesign", ".afpub", ".af"),
	row("indd", "INDD", Design, "image", "application/x-indesign", No, "o", ".indd", ".idml"),

	row("mp4", "MP4", Video, "video", "video/mp4", Yes, "o", ".mp4", ".m4v"),
	row("webm", "WEBM", Video, "video", "video/webm", Yes, "o", ".webm"),
	row("mov", "MOV", Video, "video", "video/quicktime", Some, "o", ".mov", ".qt"),
	row("mkv", "MKV", Video, "video", "video/x-matroska", Some, "o", ".mkv"),
	row("3gp", "3GP", Video, "video", "video/3gpp", Some, "o", ".3gp", ".3g2"),
	row("avi", "AVI", Video, "video", "video/x-msvideo", No, "o", ".avi"),
	row("mpeg", "MPEG", Video, "video", "video/mpeg", No, "o", ".mpg", ".mpeg", ".m2v"),
	row("mts", "MTS", Video, "video", "video/mp2t", No, "o", ".mts", ".m2ts"),
	row("wmv", "WMV", Video, "video", "video/x-ms-wmv", No, "o", ".wmv"),
	row("flv", "FLV", Video, "video", "video/x-flv", No, "o", ".flv"),

	row("mp3", "MP3", Audio, "audio", "audio/mpeg", Yes, "o", ".mp3"),
	row("wav", "WAV", Audio, "audio", "audio/wav", Yes, "o", ".wav", ".wave"),
	row("m4a", "M4A", Audio, "audio", "audio/mp4", Yes, "o", ".m4a", ".m4b"),
	row("aac", "AAC", Audio, "audio", "audio/aac", Yes, "o", ".aac"),
	row("flac", "FLAC", Audio, "audio", "audio/flac", Yes, "o", ".flac"),
	row("ogg", "OGG", Audio, "audio", "audio/ogg", Some, "o", ".ogg", ".oga", ".opus"),
	row("weba", "WEBA", Audio, "audio", "audio/webm", Yes, "o", ".weba"),
	row("alac", "ALAC", Audio, "audio", "audio/x-m4a", Some, "o"), // Apple Lossless inside an .m4a, told apart by its codec
	row("aiff", "AIFF", Audio, "audio", "audio/aiff", Some, "o", ".aiff", ".aif", ".aifc"),
	row("caf", "CAF", Audio, "audio", "audio/x-caf", Some, "o", ".caf"),
	row("wma", "WMA", Audio, "audio", "audio/x-ms-wma", No, "o", ".wma"),
	row("midi", "MIDI", Audio, "audio", "audio/midi", No, "o", ".mid", ".midi"),

	row("ttf", "TTF", Font, "document", "font/ttf", Yes, "o", ".ttf"),
	row("otf", "OTF", Font, "document", "font/otf", Yes, "o", ".otf"),
	row("woff", "WOFF", Font, "document", "font/woff", Yes, "", ".woff"),
	row("woff2", "WOFF2", Font, "document", "font/woff2", Yes, "", ".woff2"),
	row("ttc", "TTC", Font, "document", "font/collection", Some, "o", ".ttc", ".otc"),

	row("glb", "GLB", Model, "document", "model/gltf-binary", No, "o", ".glb"),
	row("gltf", "GLTF", Model, "document", "model/gltf+json", No, "o", ".gltf"),
	row("obj", "OBJ", Model, "document", "model/obj", No, "o", ".obj"),
	row("stl", "STL", Model, "document", "model/stl", No, "o", ".stl"),
	row("ply", "PLY", Model, "document", "model/ply", No, "o", ".ply"),
	row("fbx", "FBX", Model, "document", "model/fbx", No, "o", ".fbx"),
	row("3ds", "3DS", Model, "document", "model/3ds", No, "o", ".3ds"),
	row("usdz", "USDZ", Model, "document", "model/vnd.usdz+zip", No, "o", ".usdz"),
	row("blend", "BLEND", Model, "document", "application/x-blender", No, "o", ".blend"),

	row("pdf", "PDF", Book, "document", "application/pdf", Yes, "to", ".pdf"),
	row("epub", "EPUB", Book, "document", "application/epub+zip", No, "to", ".epub"),

	row("xlsx", "XLSX", Sheet, "document", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", No, "to", ".xlsx", ".xlsm"),
	row("xls", "XLS", Sheet, "document", "application/vnd.ms-excel", No, "o", ".xls"),
	row("ods", "ODS", Sheet, "document", "application/vnd.oasis.opendocument.spreadsheet", No, "to", ".ods"),
	row("numbers", "NUMBERS", Sheet, "document", "application/x-iwork-numbers", No, "o", ".numbers"),
	row("csv", "CSV", Sheet, "document", "text/csv", Yes, "to", ".csv"),
	row("tsv", "TSV", Sheet, "document", "text/tab-separated-values", Yes, "to", ".tsv", ".tab"),

	row("pptx", "PPTX", Slides, "document", "application/vnd.openxmlformats-officedocument.presentationml.presentation", No, "to", ".pptx", ".ppsx", ".pptm"),
	row("ppt", "PPT", Slides, "document", "application/vnd.ms-powerpoint", No, "o", ".ppt", ".pps"),
	row("odp", "ODP", Slides, "document", "application/vnd.oasis.opendocument.presentation", No, "to", ".odp"),
	row("key", "KEY", Slides, "document", "application/x-iwork-keynote", No, "o", ".key"),

	row("md", "MD", Doc, "document", "text/markdown", Yes, "to", ".md", ".markdown", ".mdx"),
	row("txt", "TXT", Doc, "document", "text/plain", Yes, "to", ".txt", ".text", ".log"),
	row("docx", "DOCX", Doc, "document", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", No, "to", ".docx", ".docm"),
	row("doc", "DOC", Doc, "document", "application/msword", No, "to", ".doc"),
	row("rtf", "RTF", Doc, "document", "application/rtf", No, "to", ".rtf"),
	row("odt", "ODT", Doc, "document", "application/vnd.oasis.opendocument.text", No, "to", ".odt"),
	row("pages", "PAGES", Doc, "document", "application/x-iwork-pages", No, "o", ".pages"),

	row("json", "JSON", Code, "document", "application/json", Yes, "t", ".json"),
	row("code", "CODE", Code, "document", "text/plain", Yes, "t",
		".go", ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".py", ".rs", ".css", ".scss", ".less", ".sql",
		".sh", ".zsh", ".bash", ".fish", ".ps1", ".bat", ".yaml", ".yml", ".toml", ".ini", ".xml", ".c", ".h", ".cc", ".cpp", ".hpp",
		".cs", ".java", ".swift", ".kt", ".rb", ".php", ".lua", ".dart", ".vue", ".svelte", ".glsl", ".wgsl", ".hlsl", ".mtl"),

	row("html", "HTML", Web, "interactive", "text/html", Yes, "t", ".html", ".htm", ".xhtml"),
	row("mhtml", "MHTML", Web, "document", "multipart/related", No, "t", ".mhtml", ".mht"),

	row("zip", "ZIP", Archive, "document", "application/zip", No, "", ".zip"),
	row("7z", "7Z", Archive, "document", "application/x-7z-compressed", No, "", ".7z"),
	row("rar", "RAR", Archive, "document", "application/vnd.rar", No, "", ".rar"),
	row("tar", "TAR", Archive, "document", "application/x-tar", No, "", ".tar"),
	row("gz", "GZ", Archive, "document", "application/gzip", No, "", ".gz", ".tgz"),
}

var (
	byID  = map[string]Format{}
	byExt = map[string]Format{}
)

func init() {
	for _, f := range append([]Format{Unknown}, table...) {
		byID[f.ID] = f
		for _, e := range f.Exts {
			byExt[e] = f
		}
	}
}

// All returns every known format in display order. Unknown is not part of it.
func All() []Format { return append([]Format(nil), table...) }

// ByID looks a format up by its stable ID. Unknown is found under "other".
func ByID(id string) (Format, bool) {
	f, ok := byID[strings.ToLower(strings.TrimSpace(id))]
	return f, ok
}

// ForName guesses from the file name alone. Only a hint: Detect looks at the content.
func ForName(name string) (Format, bool) {
	f, ok := byExt[Ext(name)]
	return f, ok
}

// Ext returns the lower-case extension of a file name written with either kind of slash, or "".
func Ext(name string) string {
	return strings.ToLower(path.Ext(path.Base(strings.ReplaceAll(strings.TrimSpace(name), `\`, "/"))))
}

// Known reports whether a bulk import or a watched folder should pick this file up by itself. Dropping a file by hand
// does not ask: everything dropped is kept.
func Known(name string) bool {
	base := path.Base(strings.ReplaceAll(strings.TrimSpace(name), `\`, "/"))
	if base == "" || strings.HasPrefix(base, ".") || strings.HasPrefix(base, "~$") {
		return false
	}
	_, ok := ForName(base)
	return ok
}
