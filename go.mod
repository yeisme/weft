module github.com/yeisme/weft

go 1.26

require github.com/yeisme/promptrepo v0.7.0

require (
	github.com/gowebpki/jcs v1.0.1 // indirect
	github.com/tdewolff/parse/v2 v2.8.16 // indirect
	golang.org/x/text v0.34.0 // indirect
	gopkg.in/yaml.v3 v3.0.1 // indirect
)

replace github.com/yeisme/promptrepo => ../yeisme-agent-templates/shared/promptrepo

ignore studio
