package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"

	"github.com/yeisme/template-manager/internal/api"
	"github.com/yeisme/template-manager/internal/service"
	"github.com/yeisme/template-manager/internal/store"
)

func main() {
	if len(os.Args) < 2 {
		runServe(os.Args[1:])
		return
	}

	switch os.Args[1] {
	case "serve":
		runServe(os.Args[2:])
	case "doctor":
		runDoctor()
	default:
		fmt.Fprintf(os.Stderr, "Usage: template-manager <serve|doctor> [flags]\n")
		os.Exit(2)
	}
}

func runServe(args []string) {
	fs := flag.NewFlagSet("serve", flag.ExitOnError)
	addr := fs.String("addr", "127.0.0.1:18990", "HTTP listen address")
	_ = fs.Parse(args)

	projects, err := store.NewProjectStore()
	if err != nil {
		log.Fatalf("init project store: %v", err)
	}
	tpl := service.NewTemplateService()
	syncSvc := service.NewSyncService(tpl)
	srv := api.NewServer(projects, tpl, syncSvc)

	log.Printf("template-manager listening on http://%s", *addr)
	if err := http.ListenAndServe(*addr, srv); err != nil {
		log.Fatalf("server error: %v", err)
	}
}

func runDoctor() {
	tpl := service.NewTemplateService()
	syncSvc := service.NewSyncService(tpl)
	deps := syncSvc.CheckDependencies()
	enc := json.NewEncoder(os.Stdout)
	enc.SetIndent("", "  ")
	_ = enc.Encode(map[string]any{"dependencies": deps})
}
