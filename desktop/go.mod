module github.com/yeisme/weft/desktop

go 1.27.1

require (
	github.com/egoist/mygo v0.6.3
	github.com/yeisme/weft v0.0.0
)

require (
	github.com/ebitengine/purego v0.11.1 // indirect
	golang.org/x/net v0.59.0 // indirect
	golang.org/x/text v0.43.0 // indirect
)

tool github.com/egoist/mygo/cmd/mygo

replace github.com/yeisme/weft => ..
