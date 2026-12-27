package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/yeisme/weft/internal/app"
	"github.com/yeisme/weft/internal/playbook"
	"github.com/yeisme/weft/internal/prototype"
	"github.com/yeisme/weft/internal/vault/store"
	"github.com/yeisme/weft/pkg/apitypes"
)

func runDesignCLI(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		fmt.Fprintln(stderr, "usage: weft design <ls|extract|export> [--name N] [--query Q] [--design-md FILE] [--id ID] [--json]")
		return 2
	}
	sub := args[0]
	fs := flag.NewFlagSet("design "+sub, flag.ContinueOnError)
	fs.SetOutput(stderr)
	var name, query, mdPath, id, locale string
	var asJSON, noDaemon bool
	fs.StringVar(&name, "name", "", "Design system name")
	fs.StringVar(&query, "query", "", "SOOTY asset query for palette extraction")
	fs.StringVar(&mdPath, "design-md", "", "Path to DESIGN.md to import")
	fs.StringVar(&id, "id", "", "Design system ID or slug")
	fs.StringVar(&locale, "locale", "en", "Locale")
	fs.BoolVar(&asJSON, "json", false, "JSON output")
	fs.BoolVar(&noDaemon, "no-daemon", true, "Run locally against vault")
	if err := parseAnywhere(fs, args[1:]); err != nil {
		return 2
	}
	_ = noDaemon
	bundle, err := app.OpenLocal(ctx, "", false)
	if err != nil {
		fmt.Fprintf(stderr, "open vault: %v\n", err)
		return 1
	}
	defer bundle.Close()
	svc := prototype.NewService(prototype.Config{Store: bundle.Vault.Store(), CAS: bundle.Vault.CAS(), Index: bundle.Index})
	_ = svc.EnsureDefaultDesignSystems(ctx)

	switch sub {
	case "ls", "list":
		items, err := bundle.Vault.Store().ListDesignSystems(ctx)
		if err != nil {
			fmt.Fprintf(stderr, "list design systems: %v\n", err)
			return 1
		}
		return printCLIResult(stdout, asJSON, map[string]any{"items": items, "total": len(items)}, func() {
			for _, ds := range items {
				fmt.Fprintf(stdout, "%s\t%s\t%s\t(%s)\n", ds.ID, ds.Slug, ds.Name, ds.SourceKind)
			}
		})
	case "extract", "import":
		var mdRaw string
		if strings.TrimSpace(mdPath) != "" {
			b, err := os.ReadFile(mdPath)
			if err != nil {
				fmt.Fprintf(stderr, "read design-md: %v\n", err)
				return 1
			}
			mdRaw = string(b)
		}
		ds, err := svc.ExtractDesignSystem(ctx, apitypes.ExtractDesignSystemRequest{
			Name: name, Query: query, DesignMD: mdRaw, Locale: locale,
		})
		if err != nil {
			fmt.Fprintf(stderr, "extract design system: %v\n", err)
			return 1
		}
		return printCLIResult(stdout, asJSON, ds, func() {
			fmt.Fprintf(stdout, "created design system %s (%s)\n", ds.ID, ds.Name)
		})
	case "export":
		target := strings.TrimSpace(id)
		if target == "" && fs.NArg() > 0 {
			target = fs.Arg(0)
		}
		ds, err := bundle.Vault.Store().GetDesignSystem(ctx, target)
		if err != nil {
			fmt.Fprintf(stderr, "get design system: %v\n", err)
			return 1
		}
		return printCLIResult(stdout, asJSON, ds, func() {
			fmt.Fprintln(stdout, ds.DesignMD)
		})
	default:
		fmt.Fprintf(stderr, "unknown design subcommand %q\n", sub)
		return 2
	}
}

func runProtoCLI(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		fmt.Fprintln(stderr, "usage: weft proto <ls|create|critique|handoff> [--title T] [--kind prototype|deck|decision_room|visual_kit|micro_tool] [--id ID] [--out DIR] [--json]")
		return 2
	}
	sub := args[0]
	fs := flag.NewFlagSet("proto "+sub, flag.ContinueOnError)
	fs.SetOutput(stderr)
	var title, kind, device, prompt, id, screenID, outDir, locale string
	var asJSON, noDaemon bool
	fs.StringVar(&title, "title", "", "Prototype title")
	fs.StringVar(&kind, "kind", "prototype", "Artifact kind")
	fs.StringVar(&device, "device", "desktop", "Device type")
	fs.StringVar(&prompt, "prompt", "", "Generation brief")
	fs.StringVar(&id, "id", "", "Prototype ID or slug")
	fs.StringVar(&screenID, "screen", "", "Screen ID")
	fs.StringVar(&outDir, "out", "", "Handoff output directory")
	fs.StringVar(&locale, "locale", "en", "Locale")
	fs.BoolVar(&asJSON, "json", false, "JSON output")
	fs.BoolVar(&noDaemon, "no-daemon", true, "Run locally against vault")
	if err := fs.Parse(reorderFlagArgs(args[1:])); err != nil {
		return 2
	}
	_ = noDaemon
	bundle, err := app.OpenLocal(ctx, "", false)
	if err != nil {
		fmt.Fprintf(stderr, "open vault: %v\n", err)
		return 1
	}
	defer bundle.Close()
	svc := prototype.NewService(prototype.Config{Store: bundle.Vault.Store(), CAS: bundle.Vault.CAS(), Index: bundle.Index})

	switch sub {
	case "ls", "list":
		items, err := bundle.Vault.Store().ListPrototypes(ctx, store.PrototypeFilter{ArtifactKind: kind})
		if err != nil {
			fmt.Fprintf(stderr, "list prototypes: %v\n", err)
			return 1
		}
		return printCLIResult(stdout, asJSON, map[string]any{"items": items, "total": len(items)}, func() {
			for _, p := range items {
				fmt.Fprintf(stdout, "%s\t%s\t[%s/%s]\t%d screens\n", p.ID, p.Title, p.ArtifactKind, p.DeviceType, len(p.Screens))
			}
		})
	case "create":
		p, err := svc.CreatePrototype(ctx, apitypes.CreatePrototypeRequest{
			Title: title, ArtifactKind: kind, DeviceType: device, Prompt: prompt, Locale: locale,
		})
		if err != nil {
			fmt.Fprintf(stderr, "create prototype: %v\n", err)
			return 1
		}
		return printCLIResult(stdout, asJSON, p, func() {
			fmt.Fprintf(stdout, "created prototype %s (%s, %d screens)\n", p.ID, p.Title, len(p.Screens))
		})
	case "critique":
		target := strings.TrimSpace(id)
		if target == "" && fs.NArg() > 0 {
			target = fs.Arg(0)
		}
		p, err := bundle.Vault.Store().GetPrototype(ctx, target)
		if err != nil {
			fmt.Fprintf(stderr, "get prototype: %v\n", err)
			return 1
		}
		sid := strings.TrimSpace(screenID)
		if sid == "" && len(p.Screens) > 0 {
			sid = p.Screens[0].ID
		}
		rep, err := svc.CritiqueScreen(ctx, p.ID, sid)
		if err != nil {
			fmt.Fprintf(stderr, "critique: %v\n", err)
			return 1
		}
		return printCLIResult(stdout, asJSON, rep, func() {
			fmt.Fprintf(stdout, "%s\n", rep.Summary)
		})
	case "handoff":
		target := strings.TrimSpace(id)
		if target == "" && fs.NArg() > 0 {
			target = fs.Arg(0)
		}
		res, err := svc.ExportHandoff(ctx, target, outDir)
		if err != nil {
			fmt.Fprintf(stderr, "handoff: %v\n", err)
			return 1
		}
		return printCLIResult(stdout, asJSON, res, func() {
			fmt.Fprintf(stdout, "exported %d handoff files for %s\n", len(res.Files), res.Title)
		})
	default:
		fmt.Fprintf(stderr, "unknown proto subcommand %q\n", sub)
		return 2
	}
}

// reorderFlagArgs keeps Go's FlagSet from stopping at a positional ID. It preserves
// flag/value pairs while moving them ahead of positional arguments.
func reorderFlagArgs(args []string) []string {
	flags, positional := make([]string, 0, len(args)), make([]string, 0, len(args))
	for i := 0; i < len(args); i++ {
		arg := args[i]
		if strings.HasPrefix(arg, "-") {
			flags = append(flags, arg)
			name := strings.TrimLeft(strings.SplitN(arg, "=", 2)[0], "-")
			boolFlag := name == "json" || name == "no-daemon" || strings.HasPrefix(name, "no-")
			if !boolFlag && !strings.Contains(arg, "=") && i+1 < len(args) && !strings.HasPrefix(args[i+1], "-") {
				flags = append(flags, args[i+1])
				i++
			}
			continue
		}
		positional = append(positional, arg)
	}
	return append(flags, positional...)
}

func runPlaybookCLI(ctx context.Context, args []string, stdout, stderr io.Writer) int {
	if len(args) == 0 {
		fmt.Fprintln(stderr, "usage: weft playbook <patterns|prompts|taste|inbox|synthesize|taxonomy> [--tag T] [--query Q] [--save-build] [--json]")
		return 2
	}
	sub := args[0]
	fs := flag.NewFlagSet("playbook "+sub, flag.ContinueOnError)
	fs.SetOutput(stderr)
	var tag, query, title, locale string
	var asJSON, saveBuild, noDaemon bool
	fs.StringVar(&tag, "tag", "", "Filter by scoped tag")
	fs.StringVar(&query, "query", "", "Filter query")
	fs.StringVar(&title, "title", "", "Synthesis title")
	fs.StringVar(&locale, "locale", "en", "Locale")
	fs.BoolVar(&saveBuild, "save-build", false, "Save synthesis as Build project")
	fs.BoolVar(&asJSON, "json", false, "JSON output")
	fs.BoolVar(&noDaemon, "no-daemon", true, "Run locally against vault")
	if err := parseAnywhere(fs, args[1:]); err != nil {
		return 2
	}
	_ = noDaemon
	bundle, err := app.OpenLocal(ctx, "", false)
	if err != nil {
		fmt.Fprintf(stderr, "open vault: %v\n", err)
		return 1
	}
	defer bundle.Close()
	svc := playbook.NewService(playbook.Config{Store: bundle.Vault.Store(), CAS: bundle.Vault.CAS(), Index: bundle.Index})
	_ = svc.EnsureDefaults(ctx)

	switch sub {
	case "patterns":
		items, err := bundle.Vault.Store().ListPatternCards(ctx, store.PlaybookFilter{Tag: tag, Query: query, IncludePrivate: true})
		if err != nil {
			fmt.Fprintf(stderr, "patterns: %v\n", err)
			return 1
		}
		return printCLIResult(stdout, asJSON, map[string]any{"items": items, "total": len(items)}, func() {
			for _, it := range items {
				fmt.Fprintf(stdout, "%s\t%s\t%v\n", it.ID, it.Title, it.Tags)
			}
		})
	case "prompts":
		items, err := bundle.Vault.Store().ListPromptRecipes(ctx, store.PlaybookFilter{Tag: tag, Query: query, IncludePrivate: true})
		if err != nil {
			fmt.Fprintf(stderr, "prompts: %v\n", err)
			return 1
		}
		return printCLIResult(stdout, asJSON, map[string]any{"items": items, "total": len(items)}, func() {
			for _, it := range items {
				fmt.Fprintf(stdout, "%s\t%s\t[%s]\tuses=%d\n", it.ID, it.Title, it.Category, it.UseCount)
			}
		})
	case "taste":
		md, err := svc.CompileTasteMD(ctx, "", true)
		if err != nil {
			fmt.Fprintf(stderr, "taste: %v\n", err)
			return 1
		}
		return printCLIResult(stdout, asJSON, map[string]any{"markdown": md}, func() { fmt.Fprintln(stdout, md) })
	case "inbox":
		items, err := bundle.Vault.Store().ListDistillInbox(ctx, "pending", "")
		if err != nil {
			fmt.Fprintf(stderr, "inbox: %v\n", err)
			return 1
		}
		return printCLIResult(stdout, asJSON, map[string]any{"items": items, "total": len(items)}, func() {
			for _, it := range items {
				fmt.Fprintf(stdout, "%s\t[%s]\t%s\n", it.ID, it.ProposalKind, it.Title)
			}
		})
	case "synthesize":
		res, err := svc.SynthesizePlaybook(ctx, apitypes.SynthesizePlaybookRequest{
			Title: title, Tag: tag, Query: query, SaveAsBuild: saveBuild, Locale: locale,
		})
		if err != nil {
			fmt.Fprintf(stderr, "synthesize: %v\n", err)
			return 1
		}
		return printCLIResult(stdout, asJSON, res, func() { fmt.Fprintln(stdout, res.Markdown) })
	case "taxonomy":
		aliases, err := bundle.Vault.Store().ListTagAliases(ctx)
		if err != nil {
			fmt.Fprintf(stderr, "taxonomy: %v\n", err)
			return 1
		}
		return printCLIResult(stdout, asJSON, map[string]any{"aliases": aliases, "total": len(aliases)}, func() {
			for _, a := range aliases {
				fmt.Fprintf(stdout, "%s -> %s\n", a.AliasKey, a.CanonicalKey)
			}
		})
	default:
		fmt.Fprintf(stderr, "unknown playbook subcommand %q\n", sub)
		return 2
	}
}

func printCLIResult(stdout io.Writer, asJSON bool, payload any, textFn func()) int {
	if asJSON {
		enc := json.NewEncoder(stdout)
		enc.SetIndent("", "  ")
		enc.SetEscapeHTML(false)
		_ = enc.Encode(payload)
		return 0
	}
	textFn()
	return 0
}
