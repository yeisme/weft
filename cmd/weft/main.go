package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"

	"github.com/yeisme/weft/internal/api"
	"github.com/yeisme/weft/internal/service"
	"github.com/yeisme/weft/internal/store"
)

func main() {
	if len(os.Args) < 2 {
		printHelp()
		return
	}

	switch os.Args[1] {
	case "up":
		runUp(os.Args[2:])
	case "serve":
		runServe(os.Args[2:])
	case "ls", "list":
		runList(os.Args[2:])
	case "check", "validate":
		runCheck(os.Args[2:])
	case "sync":
		runSync(os.Args[2:])
	case "doctor":
		runDoctor()
	case "-h", "--help", "help":
		printHelp()
	default:
		fmt.Fprintf(os.Stderr, "unknown command %q\n\n", os.Args[1])
		printHelp()
		os.Exit(2)
	}
}

func printHelp() {
	fmt.Println(`weft — prompt template & contract workbench CLI

Usage:
  weft up [--addr 127.0.0.1:18990]    Start backend + Weft Studio UI together
  weft serve [--addr 127.0.0.1:18990] Start backend API server only
  weft ls [query]                     List or search templates in active project
  weft check                          Validate catalog + check dependencies
  weft sync [pull|push|sync-remote]   Sync active project with origin / s101
  weft doctor                         Inspect local toolchain dependencies`)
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

	log.Printf("weft listening on http://%s", *addr)
	if err := http.ListenAndServe(*addr, srv); err != nil {
		log.Fatalf("server error: %v", err)
	}
}

func runUp(args []string) {
	fs := flag.NewFlagSet("up", flag.ExitOnError)
	addr := fs.String("addr", "127.0.0.1:18990", "Backend listen address")
	_ = fs.Parse(args)

	projects, err := store.NewProjectStore()
	if err != nil {
		log.Fatalf("init project store: %v", err)
	}
	tpl := service.NewTemplateService()
	syncSvc := service.NewSyncService(tpl)
	srv := api.NewServer(projects, tpl, syncSvc)

	go func() {
		log.Printf("weft api listening on http://%s", *addr)
		if err := http.ListenAndServe(*addr, srv); err != nil {
			log.Fatalf("server error: %v", err)
		}
	}()

	home, _ := os.UserHomeDir()
	studioDir := filepath.Join(home, "workspace", "weft-studio")
	var uiCmd *exec.Cmd
	if _, err := os.Stat(filepath.Join(studioDir, "package.json")); err == nil {
		if bunPath, err := exec.LookPath("bun"); err == nil {
			uiCmd = exec.Command(bunPath, "run", "dev")
			uiCmd.Dir = studioDir
			uiCmd.Stdout = os.Stdout
			uiCmd.Stderr = os.Stderr
			if err := uiCmd.Start(); err != nil {
				log.Printf("warn: failed to start weft-studio: %v", err)
				uiCmd = nil
			} else {
				log.Printf("weft studio starting at http://127.0.0.1:5178")
			}
		}
	}

	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	<-sigCh
	if uiCmd != nil && uiCmd.Process != nil {
		_ = uiCmd.Process.Kill()
	}
}

func runList(args []string) {
	projects, err := store.NewProjectStore()
	if err != nil {
		log.Fatalf("init project store: %v", err)
	}
	list := projects.List()
	if len(list) == 0 {
		fmt.Println("No template projects registered.")
		return
	}
	query := strings.Join(args, " ")
	tpl := service.NewTemplateService()
	items, err := tpl.ListSolutions(list[0].RepoPath, query, "", "")
	if err != nil {
		log.Fatalf("list solutions: %v", err)
	}
	for _, it := range items {
		title := it.Locales["zh-CN"].Title
		if title == "" {
			title = it.Locales["en"].Title
		}
		fmt.Printf("%-10s %-38s %s\n", it.Category, it.ID, title)
	}
	fmt.Printf("\nTotal: %d\n", len(items))
}

func runCheck(args []string) {
	projects, err := store.NewProjectStore()
	if err != nil {
		log.Fatalf("init project store: %v", err)
	}
	tpl := service.NewTemplateService()
	syncSvc := service.NewSyncService(tpl)
	for _, p := range projects.List() {
		h := syncSvc.GetProjectHealth(p, false)
		fmt.Printf("[%s] branch=%s head=%s solutions=%d valid=%v (%s)\n",
			p.ID, h.GitBranch, h.GitHead, h.SolutionCount, h.ValidationOK, h.ValidationNote)
	}
}

func runSync(args []string) {
	direction := "sync-remote"
	if len(args) > 0 {
		direction = args[0]
	}
	projects, err := store.NewProjectStore()
	if err != nil {
		log.Fatalf("init project store: %v", err)
	}
	list := projects.List()
	if len(list) == 0 {
		log.Fatal("no projects registered")
	}
	tpl := service.NewTemplateService()
	syncSvc := service.NewSyncService(tpl)
	res := syncSvc.SyncProject(list[0], direction)
	fmt.Print(res.Stdout)
	if res.Stderr != "" {
		fmt.Fprint(os.Stderr, res.Stderr)
	}
	if !res.OK {
		os.Exit(res.ExitCode)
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
