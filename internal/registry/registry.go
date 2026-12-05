// Package registry is the sole metadata write adapter for Weft, translating
// whitelisted AuthoringCommands into template-registry CLI argv slices with
// per-repo serialization, bounded execution timeouts, dual 0.1/1.0 JSON
// envelope decoding, and recursive host-path sanitization (S8).
package registry

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/yeisme/weft/internal/domain"
	"github.com/yeisme/weft/internal/fsx"
)

const (
	// DefaultTimeout bounds every template-registry CLI invocation.
	DefaultTimeout = 30 * time.Second
	// EnvRegistryBin overrides non-bundled binary discovery.
	EnvRegistryBin = "WEFT_REGISTRY_BIN"
)

// LookupOptions allows deterministic unit testing of binary lookup precedence.
type LookupOptions struct {
	ExePath  func() (string, error)
	Getenv   func(string) string
	LookPath func(string) (string, error)
	HomeDir  func() (string, error)
	Stat     func(string) (os.FileInfo, error)
	GOOS     string
}

// BinaryResolution describes where template-registry was resolved from.
// Path is strictly internal and must never be serialized to HTTP/WebView clients.
type BinaryResolution struct {
	Path   string
	Source string // "bundled" | "env" | "path" | "local_bin" | "workspace"
}

// FindBinary locates template-registry strictly in priority order:
//  1. Bundled: <exeDir>/../Resources/bin/template-registry or <exeDir>/template-registry
//  2. WEFT_REGISTRY_BIN environment variable
//  3. PATH
//  4. ~/.local/bin/template-registry
//  5. ~/workspace/yeisme-agent-templates/bin/template-registry
func FindBinary(opts LookupOptions) (BinaryResolution, error) {
	goos := opts.GOOS
	if goos == "" {
		goos = runtime.GOOS
	}
	binName := "template-registry"
	if goos == "windows" {
		binName = "template-registry.exe"
	}

	exeFn := opts.ExePath
	if exeFn == nil {
		exeFn = os.Executable
	}
	getenvFn := opts.Getenv
	if getenvFn == nil {
		getenvFn = os.Getenv
	}
	lookPathFn := opts.LookPath
	if lookPathFn == nil {
		lookPathFn = exec.LookPath
	}
	homeFn := opts.HomeDir
	if homeFn == nil {
		homeFn = os.UserHomeDir
	}
	statFn := opts.Stat
	if statFn == nil {
		statFn = os.Stat
	}

	isExecutableFile := func(p string) bool {
		if strings.TrimSpace(p) == "" {
			return false
		}
		info, err := statFn(p)
		if err != nil || info.IsDir() {
			return false
		}
		if goos == "windows" {
			return true
		}
		return info.Mode().Perm()&0o111 != 0
	}

	// 1. Bundled alongside or in macOS app bundle Resources/bin/.
	if exe, err := exeFn(); err == nil && strings.TrimSpace(exe) != "" {
		exeDir := filepath.Dir(filepath.Clean(exe))
		bundledCandidates := []string{
			filepath.Join(exeDir, "..", "Resources", "bin", binName),
			filepath.Join(exeDir, binName),
		}
		for _, cand := range bundledCandidates {
			cleaned := filepath.Clean(cand)
			if isExecutableFile(cleaned) {
				return BinaryResolution{Path: cleaned, Source: "bundled"}, nil
			}
		}
	}

	// 2. Explicit env override.
	if envBin := strings.TrimSpace(getenvFn(EnvRegistryBin)); envBin != "" {
		cleaned := filepath.Clean(envBin)
		if isExecutableFile(cleaned) {
			return BinaryResolution{Path: cleaned, Source: "env"}, nil
		}
	}

	// 3. PATH lookup.
	if found, err := lookPathFn(binName); err == nil && strings.TrimSpace(found) != "" {
		cleaned := filepath.Clean(found)
		if isExecutableFile(cleaned) {
			return BinaryResolution{Path: cleaned, Source: "path"}, nil
		}
	}

	// 4 & 5. Standard user fallbacks.
	if home, err := homeFn(); err == nil && strings.TrimSpace(home) != "" {
		localBin := filepath.Join(home, ".local", "bin", binName)
		if isExecutableFile(localBin) {
			return BinaryResolution{Path: localBin, Source: "local_bin"}, nil
		}
		workspaceBin := filepath.Join(home, "workspace", "yeisme-agent-templates", "bin", binName)
		if isExecutableFile(workspaceBin) {
			return BinaryResolution{Path: workspaceBin, Source: "workspace"}, nil
		}
	}

	return BinaryResolution{}, domain.NewError(
		domain.ErrRegistryUnavailable,
		"template-registry binary is not available",
	).WithRetryable(true)
}

// Envelope models both spec_version "0.1" (maintainer ops) and "1.0" (consume ops)
// template-registry JSON envelopes.
type Envelope struct {
	SpecVersion string         `json:"spec_version"`
	Mode        string         `json:"mode,omitempty"`
	Command     string         `json:"command,omitempty"`
	Status      string         `json:"status"`
	Summary     string         `json:"summary,omitempty"`
	Retryable   bool           `json:"retryable,omitempty"`
	Facts       map[string]any `json:"facts,omitempty"`
	Data        any            `json:"data,omitempty"`
	Error       *EnvelopeError `json:"error,omitempty"`
}

// EnvelopeError is the structured error block inside a template-registry JSON envelope.
type EnvelopeError struct {
	Code      string `json:"code"`
	Message   string `json:"message"`
	Retryable bool   `json:"retryable,omitempty"`
}

// RunResult is the sanitized output of one template-registry invocation.
// Argv and RawJSON are guaranteed free of host absolute paths.
type RunResult struct {
	OK       bool            `json:"ok"`
	Argv     []string        `json:"argv"`
	Envelope *Envelope       `json:"envelope,omitempty"`
	RawJSON  json.RawMessage `json:"raw_json,omitempty"`
	ExitCode int             `json:"exit_code"`
}

// ApplyOutput captures dry-run argv previews or applied results for AuthoringCommands.
type ApplyOutput struct {
	DryRun         bool            `json:"dry_run"`
	ArgvPreview    [][]string      `json:"argv_preview"`
	Applied        bool            `json:"applied"`
	Results        []RunResult     `json:"results,omitempty"`
	RegistryOutput json.RawMessage `json:"registry_output,omitempty"`
}

// PlannedCommand holds the internal execution argv (with real repoRoot),
// optional stdin bytes, and the sanitized argv preview safe to expose to APIs/UI.
type PlannedCommand struct {
	Op          string
	ExecArgv    []string
	PreviewArgv []string
	Stdin       []byte
}

// ExecFunc abstracts subprocess execution for deterministic unit testing.
type ExecFunc func(ctx context.Context, binPath string, args []string, stdin []byte) (stdout []byte, stderr []byte, exitCode int, err error)

// Adapter executes whitelisted template-registry CLI commands with per-repo
// mutex serialization, timeouts, and S8 absolute-path sanitization.
type Adapter struct {
	Lookup  LookupOptions
	Timeout time.Duration
	Exec    ExecFunc

	mu        sync.Mutex
	repoLocks map[string]*sync.Mutex
}

// NewAdapter constructs a registry Adapter with default 30s timeout.
func NewAdapter(lookup LookupOptions) *Adapter {
	return &Adapter{
		Lookup:    lookup,
		Timeout:   DefaultTimeout,
		repoLocks: make(map[string]*sync.Mutex),
	}
}

func (a *Adapter) repoMutex(repoRoot string) *sync.Mutex {
	key := canonicalLockKey(repoRoot)
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.repoLocks == nil {
		a.repoLocks = make(map[string]*sync.Mutex)
	}
	m, ok := a.repoLocks[key]
	if !ok {
		m = &sync.Mutex{}
		a.repoLocks[key] = m
	}
	return m
}

func canonicalLockKey(repoRoot string) string {
	cleaned := filepath.Clean(repoRoot)
	if resolved, err := filepath.EvalSymlinks(cleaned); err == nil && resolved != "" {
		return resolved
	}
	return cleaned
}

// CheckAvailability resolves template-registry without exposing its host path.
func (a *Adapter) CheckAvailability() (found bool, source string) {
	res, err := FindBinary(a.Lookup)
	if err != nil {
		return false, ""
	}
	return true, res.Source
}

// SupportedOps lists every whitelisted authoring/validation operation supported by PlanCommand.
func SupportedOps() []string {
	return []string{
		"solution.add",
		domain.OpSolutionLocaleDescribe,
		domain.OpSolutionTagSet,
		domain.OpSolutionCapabilitySet,
		"contract.init",
		domain.OpContractInputSet,
		domain.OpContractInputRemove,
		domain.OpContractRefresh,
		domain.OpContractValidate,
		domain.OpFixtureCaseAdd,
		domain.OpFixtureValidate,
		"tutorial.validate",
		"catalog.build",
		"catalog.validate",
		"recipe.conformance",
	}
}

// PlanCommand translates a single whitelisted AuthoringCommand into exact template-registry
// argv slices (no shell concatenation!) and a path-sanitized preview argv.
func PlanCommand(repoRoot string, key domain.SolutionKey, cmd domain.AuthoringCommand) (PlannedCommand, error) {
	if strings.TrimSpace(repoRoot) == "" {
		return PlannedCommand{}, domain.NewError(domain.ErrInvalidArgument, "repository root is required")
	}
	args := cmd.Args
	if args == nil {
		args = map[string]any{}
	}

	pkg := firstNonEmpty(stringArg(args, "package"), key.Package)
	id := firstNonEmpty(stringArg(args, "id"), key.ID)

	var execArgv []string
	var stdinBytes []byte

	switch cmd.Op {
	case "solution.add":
		category := firstNonEmpty(stringArg(args, "category"), pkg)
		promptPath := stringArg(args, "prompt_path")
		title := stringArg(args, "title")
		summary := stringArg(args, "summary")
		if pkg == "" || id == "" || category == "" || promptPath == "" || title == "" || summary == "" {
			return PlannedCommand{}, domain.NewError(domain.ErrInvalidArgument, "solution.add requires package, id, category, prompt_path, title, and summary")
		}
		if _, err := fsx.ResolveInRoot(repoRoot, promptPath); err != nil {
			return PlannedCommand{}, err
		}
		locale := firstNonEmpty(stringArg(args, "locale"), "en")
		role := firstNonEmpty(stringArg(args, "role"), "main")
		version := firstNonEmpty(stringArg(args, "version"), "1.0.0-beta.1")
		maturity := firstNonEmpty(stringArg(args, "maturity"), "exploratory")
		rights := firstNonEmpty(stringArg(args, "rights"), "unknown")

		execArgv = []string{
			"solution", "add",
			"--repository", repoRoot,
			"--package", pkg,
			"--id", id,
			"--version", version,
			"--category", category,
			"--maturity", maturity,
			"--rights", rights,
			"--locale", locale,
			"--role", role,
			"--prompt-path", promptPath,
			"--title", title,
			"--summary", summary,
		}
		if usage := stringArg(args, "usage"); usage != "" {
			execArgv = append(execArgv, "--usage", usage)
		}
		for _, alias := range stringSliceArg(args, "aliases", "alias") {
			execArgv = append(execArgv, "--alias", alias)
		}
		for _, tag := range stringSliceArg(args, "tags", "tag") {
			execArgv = append(execArgv, "--tag", tag)
		}
		for _, capStr := range stringSliceArg(args, "capabilities", "capability") {
			execArgv = append(execArgv, "--capability", capStr)
		}
		execArgv = append(execArgv, "--json")

	case domain.OpSolutionLocaleDescribe:
		title := stringArg(args, "title")
		summary := stringArg(args, "summary")
		if pkg == "" || id == "" || title == "" || summary == "" {
			return PlannedCommand{}, domain.NewError(domain.ErrInvalidArgument, "solution.locale.describe requires package, id, title, and summary")
		}
		locale := firstNonEmpty(stringArg(args, "locale"), "zh-CN")
		execArgv = []string{
			"solution", "locale", "describe",
			"--repository", repoRoot,
			"--package", pkg,
			"--id", id,
			"--locale", locale,
			"--title", title,
			"--summary", summary,
		}
		if usage := stringArg(args, "usage"); usage != "" {
			execArgv = append(execArgv, "--usage", usage)
		}
		for _, alias := range stringSliceArg(args, "aliases", "alias") {
			execArgv = append(execArgv, "--alias", alias)
		}
		execArgv = append(execArgv, "--json")

	case domain.OpSolutionTagSet:
		if pkg == "" || id == "" {
			return PlannedCommand{}, domain.NewError(domain.ErrInvalidArgument, "solution.tag.set requires package and id")
		}
		tags := stringSliceArg(args, "tags", "tag")
		clearFlag := boolArg(args, "clear")
		if len(tags) == 0 && !clearFlag {
			return PlannedCommand{}, domain.NewError(domain.ErrInvalidArgument, "solution.tag.set requires tags or clear=true")
		}
		execArgv = []string{
			"solution", "tag", "set",
			"--repository", repoRoot,
			"--package", pkg,
			"--id", id,
		}
		if clearFlag && len(tags) == 0 {
			execArgv = append(execArgv, "--clear")
		} else {
			for _, t := range tags {
				execArgv = append(execArgv, "--tag", t)
			}
		}
		execArgv = append(execArgv, "--json")

	case domain.OpSolutionCapabilitySet:
		if pkg == "" || id == "" {
			return PlannedCommand{}, domain.NewError(domain.ErrInvalidArgument, "solution.capability.set requires package and id")
		}
		caps := stringSliceArg(args, "capabilities", "capability")
		clearFlag := boolArg(args, "clear")
		if len(caps) == 0 && !clearFlag {
			return PlannedCommand{}, domain.NewError(domain.ErrInvalidArgument, "solution.capability.set requires capabilities or clear=true")
		}
		execArgv = []string{
			"solution", "capability", "set",
			"--repository", repoRoot,
			"--package", pkg,
			"--id", id,
		}
		if clearFlag && len(caps) == 0 {
			execArgv = append(execArgv, "--clear")
		} else {
			for _, c := range caps {
				execArgv = append(execArgv, "--capability", c)
			}
		}
		execArgv = append(execArgv, "--json")

	case "contract.init":
		if pkg == "" || id == "" {
			return PlannedCommand{}, domain.NewError(domain.ErrInvalidArgument, "contract.init requires package and id")
		}
		role := firstNonEmpty(stringArg(args, "role"), "main")
		locale := firstNonEmpty(stringArg(args, "locale"), "en")
		license := firstNonEmpty(stringArg(args, "license"), "internal")
		execArgv = []string{
			"contract", "init",
			"--repository", repoRoot,
			"--package", pkg,
			"--id", id,
			"--role", role,
			"--locale", locale,
			"--license", license,
		}
		for _, perm := range stringSliceArg(args, "permissions", "permission") {
			execArgv = append(execArgv, "--permission", perm)
		}
		execArgv = append(execArgv, "--json")

	case domain.OpContractInputSet:
		name := stringArg(args, "name")
		if pkg == "" || id == "" || name == "" {
			return PlannedCommand{}, domain.NewError(domain.ErrInvalidArgument, "contract.input.set requires package, id, and name")
		}
		role := firstNonEmpty(stringArg(args, "role"), "main")
		locale := firstNonEmpty(stringArg(args, "locale"), "en")
		inType := domain.InputType(firstNonEmpty(stringArg(args, "type"), string(domain.InputTypeString)))
		if !inType.Valid() {
			return PlannedCommand{}, domain.NewError(domain.ErrInvalidArgument, "input type must be one of string, integer, number, boolean, or enum")
		}
		sensitivity := stringArg(args, "sensitivity")
		if sensitivity == "" && boolArg(args, "sensitive") {
			sensitivity = "sensitive"
		}
		if sensitivity != "" && sensitivity != "public" && sensitivity != "sensitive" {
			return PlannedCommand{}, domain.NewError(domain.ErrInvalidArgument, "sensitivity must be public or sensitive")
		}

		defVal, hasDefault := args["default"]
		if defVal == nil || defVal == "" {
			hasDefault = false
		}
		examples := anySliceAsStrings(args, "examples", "example")
		enumVals := anySliceAsStrings(args, "enum")

		if sensitivity == "sensitive" && (hasDefault || len(examples) > 0 || len(enumVals) > 0) {
			return PlannedCommand{}, domain.NewError(domain.ErrInvalidArgument, "sensitive inputs must not set default, examples, or enum")
		}

		execArgv = []string{
			"contract", "input", "set",
			"--repository", repoRoot,
			"--package", pkg,
			"--id", id,
			"--role", role,
			"--locale", locale,
			"--name", name,
			"--type", string(inType),
		}
		if boolArg(args, "required") {
			execArgv = append(execArgv, "--required")
		}
		if hasDefault {
			execArgv = append(execArgv, "--default", formatScalar(defVal))
		}
		for _, ex := range examples {
			execArgv = append(execArgv, "--example", ex)
		}
		for _, ev := range enumVals {
			execArgv = append(execArgv, "--enum", ev)
		}
		if rx := stringArg(args, "regex"); rx != "" {
			execArgv = append(execArgv, "--regex", rx)
		}
		if v, ok := numberArgString(args, "min"); ok {
			execArgv = append(execArgv, "--min", v)
		}
		if v, ok := numberArgString(args, "max"); ok {
			execArgv = append(execArgv, "--max", v)
		}
		if v, ok := intArgString(args, "min_length"); ok {
			execArgv = append(execArgv, "--min-length", v)
		}
		if v, ok := intArgString(args, "max_length"); ok {
			execArgv = append(execArgv, "--max-length", v)
		}
		labelEN, labelZH := localizedArgPair(args, "label_en", "label_zh_cn", "label-zh-CN", "labels")
		if labelEN != "" {
			execArgv = append(execArgv, "--label-en", labelEN)
		}
		if labelZH != "" {
			execArgv = append(execArgv, "--label-zh-CN", labelZH)
		}
		descEN, descZH := localizedArgPair(args, "description_en", "description_zh_cn", "description-zh-CN", "descriptions")
		if descEN != "" {
			execArgv = append(execArgv, "--description-en", descEN)
		}
		if descZH != "" {
			execArgv = append(execArgv, "--description-zh-CN", descZH)
		}
		if sensitivity != "" {
			execArgv = append(execArgv, "--sensitivity", sensitivity)
		}
		execArgv = append(execArgv, "--json")

	case domain.OpContractInputRemove:
		name := stringArg(args, "name")
		if pkg == "" || id == "" || name == "" {
			return PlannedCommand{}, domain.NewError(domain.ErrInvalidArgument, "contract.input.remove requires package, id, and name")
		}
		role := firstNonEmpty(stringArg(args, "role"), "main")
		locale := firstNonEmpty(stringArg(args, "locale"), "en")
		execArgv = []string{
			"contract", "input", "remove",
			"--repository", repoRoot,
			"--package", pkg,
			"--id", id,
			"--role", role,
			"--locale", locale,
			"--name", name,
			"--json",
		}

	case domain.OpContractRefresh:
		if pkg == "" || id == "" {
			return PlannedCommand{}, domain.NewError(domain.ErrInvalidArgument, "contract.refresh requires package and id")
		}
		role := firstNonEmpty(stringArg(args, "role"), "main")
		// CRITICAL: template-registry contract refresh defaults -locale to "zh-CN".
		// Always pass explicit --locale <locale> (defaulting to "en").
		locale := firstNonEmpty(stringArg(args, "locale"), "en")
		execArgv = []string{
			"contract", "refresh",
			"--repository", repoRoot,
			"--package", pkg,
			"--id", id,
			"--role", role,
			"--locale", locale,
			"--json",
		}

	case domain.OpContractValidate:
		if pkg == "" || id == "" {
			return PlannedCommand{}, domain.NewError(domain.ErrInvalidArgument, "contract.validate requires package and id")
		}
		role := firstNonEmpty(stringArg(args, "role"), "main")
		locale := firstNonEmpty(stringArg(args, "locale"), "en")
		execArgv = []string{
			"contract", "validate",
			"--repository", repoRoot,
			"--package", pkg,
			"--id", id,
			"--role", role,
			"--locale", locale,
			"--json",
		}

	case domain.OpFixtureCaseAdd:
		caseID := stringArg(args, "case_id")
		kind := stringArg(args, "kind")
		profile := stringArg(args, "profile")
		if pkg == "" || id == "" || caseID == "" || (kind != "valid" && kind != "invalid") {
			return PlannedCommand{}, domain.NewError(domain.ErrInvalidArgument, "fixture.case.add requires package, id, case_id, and kind (valid|invalid)")
		}
		role := firstNonEmpty(stringArg(args, "role"), "main")
		locale := firstNonEmpty(stringArg(args, "locale"), "en")
		execArgv = []string{
			"fixture", "case", "add",
			"--repository", repoRoot,
			"--package", pkg,
			"--id", id,
			"--role", role,
			"--locale", locale,
			"--case-id", caseID,
			"--kind", kind,
		}
		if profile != "" {
			execArgv = append(execArgv, "--profile", profile)
		}
		for _, code := range stringSliceArg(args, "expected_codes", "expected_code") {
			execArgv = append(execArgv, "--expected-code", code)
		}
		if rawStdin, ok := args["stdin"]; ok && rawStdin != nil {
			switch v := rawStdin.(type) {
			case string:
				stdinBytes = []byte(v)
			default:
				encoded, err := json.Marshal(v)
				if err != nil {
					return PlannedCommand{}, domain.WrapError(domain.ErrInvalidArgument, "invalid fixture stdin payload", err)
				}
				stdinBytes = encoded
			}
			execArgv = append(execArgv, "--stdin")
		}
		execArgv = append(execArgv, "--json")

	case domain.OpFixtureValidate:
		if pkg == "" || id == "" {
			return PlannedCommand{}, domain.NewError(domain.ErrInvalidArgument, "fixture.validate requires package and id")
		}
		role := firstNonEmpty(stringArg(args, "role"), "main")
		locale := firstNonEmpty(stringArg(args, "locale"), "en")
		execArgv = []string{
			"fixture", "validate",
			"--repository", repoRoot,
			"--package", pkg,
			"--id", id,
			"--role", role,
			"--locale", locale,
		}
		if vref := stringArg(args, "validator_command_ref"); vref != "" {
			execArgv = append(execArgv, "--validator-command-ref", vref)
		}
		execArgv = append(execArgv, "--json")

	case "tutorial.validate":
		if pkg == "" || id == "" {
			return PlannedCommand{}, domain.NewError(domain.ErrInvalidArgument, "tutorial.validate requires package and id")
		}
		role := firstNonEmpty(stringArg(args, "role"), "main")
		locale := firstNonEmpty(stringArg(args, "locale"), "en")
		execArgv = []string{
			"tutorial", "case", "validate",
			"--repository", repoRoot,
			"--package", pkg,
			"--id", id,
			"--role", role,
			"--locale", locale,
			"--json",
		}

	case "catalog.build":
		execArgv = []string{
			"catalog", "build",
			"--repository", repoRoot,
			"--json",
		}

	case "catalog.validate":
		execArgv = []string{
			"catalog", "validate",
			"--repository", repoRoot,
			"--json",
		}

	case "recipe.conformance":
		execArgv = []string{
			"prompt", "recipe", "conformance",
			"--project", repoRoot,
		}
		if recipeFile := stringArg(args, "recipe_file"); recipeFile != "" {
			resolved, err := fsx.ResolveInRoot(repoRoot, recipeFile)
			if err != nil {
				return PlannedCommand{}, err
			}
			execArgv = append(execArgv, "--recipe-file", resolved)
		} else if rawStdin, ok := args["stdin"]; ok && rawStdin != nil {
			switch v := rawStdin.(type) {
			case string:
				stdinBytes = []byte(v)
			default:
				encoded, err := json.Marshal(v)
				if err != nil {
					return PlannedCommand{}, domain.WrapError(domain.ErrInvalidArgument, "invalid recipe conformance stdin payload", err)
				}
				stdinBytes = encoded
			}
			execArgv = append(execArgv, "--stdin")
		} else {
			return PlannedCommand{}, domain.NewError(domain.ErrInvalidArgument, "recipe.conformance requires recipe_file or stdin")
		}
		execArgv = append(execArgv, "--json")

	default:
		return PlannedCommand{}, domain.NewError(domain.ErrInvalidArgument, fmt.Sprintf("unsupported authoring operation %q", cmd.Op))
	}

	preview := make([]string, 0, len(execArgv)+1)
	preview = append(preview, "template-registry")
	prefixes := buildSanitizePrefixes(repoRoot, "")
	for _, arg := range execArgv {
		preview = append(preview, sanitizeString(arg, prefixes))
	}

	return PlannedCommand{
		Op:          cmd.Op,
		ExecArgv:    execArgv,
		PreviewArgv: preview,
		Stdin:       stdinBytes,
	}, nil
}

// PlanCommands plans a sequence of AuthoringCommands into sanitized argv previews without mutating disk.
func (a *Adapter) PlanCommands(repoRoot string, key domain.SolutionKey, cmds []domain.AuthoringCommand) ([][]string, error) {
	if len(cmds) == 0 {
		return nil, domain.NewError(domain.ErrInvalidArgument, "at least one authoring command is required")
	}
	previews := make([][]string, 0, len(cmds))
	for _, c := range cmds {
		planned, err := PlanCommand(repoRoot, key, c)
		if err != nil {
			return nil, err
		}
		previews = append(previews, planned.PreviewArgv)
	}
	return previews, nil
}

// ApplyCommands plans all commands upfront, returns exact sanitized argv previews if dryRun is true,
// or executes them sequentially under the repository mutex when dryRun is false.
func (a *Adapter) ApplyCommands(ctx context.Context, repoRoot string, key domain.SolutionKey, cmds []domain.AuthoringCommand, dryRun bool) (ApplyOutput, error) {
	if len(cmds) == 0 {
		return ApplyOutput{}, domain.NewError(domain.ErrInvalidArgument, "at least one authoring command is required")
	}
	planned := make([]PlannedCommand, 0, len(cmds))
	previews := make([][]string, 0, len(cmds))
	for _, c := range cmds {
		p, err := PlanCommand(repoRoot, key, c)
		if err != nil {
			return ApplyOutput{}, err
		}
		planned = append(planned, p)
		previews = append(previews, p.PreviewArgv)
	}
	if dryRun {
		return ApplyOutput{
			DryRun:      true,
			ArgvPreview: previews,
			Applied:     false,
		}, nil
	}

	lock := a.repoMutex(repoRoot)
	lock.Lock()
	defer lock.Unlock()

	results := make([]RunResult, 0, len(planned))
	var lastRaw json.RawMessage
	for _, p := range planned {
		res, err := a.execPlannedLocked(ctx, repoRoot, p)
		if err != nil {
			return ApplyOutput{
				DryRun:         false,
				ArgvPreview:    previews,
				Applied:        false,
				Results:        results,
				RegistryOutput: res.RawJSON,
			}, err
		}
		results = append(results, res)
		lastRaw = res.RawJSON
	}

	return ApplyOutput{
		DryRun:         false,
		ArgvPreview:    previews,
		Applied:        true,
		Results:        results,
		RegistryOutput: lastRaw,
	}, nil
}

// RunCommand plans and executes a single whitelisted command under the repository mutex.
func (a *Adapter) RunCommand(ctx context.Context, repoRoot string, key domain.SolutionKey, cmd domain.AuthoringCommand) (RunResult, error) {
	planned, err := PlanCommand(repoRoot, key, cmd)
	if err != nil {
		return RunResult{}, err
	}
	lock := a.repoMutex(repoRoot)
	lock.Lock()
	defer lock.Unlock()
	return a.execPlannedLocked(ctx, repoRoot, planned)
}

// InitRepository scaffolds a fresh repository via `template-registry repository init`.
func (a *Adapter) InitRepository(ctx context.Context, repoRoot, id, name, defaultLocale, taxonomyVersion string) (RunResult, error) {
	if strings.TrimSpace(repoRoot) == "" || strings.TrimSpace(id) == "" {
		return RunResult{}, domain.NewError(domain.ErrInvalidArgument, "repository root and id are required")
	}
	if name == "" {
		name = id
	}
	if defaultLocale == "" {
		defaultLocale = "en"
	}
	if taxonomyVersion == "" {
		taxonomyVersion = "v1"
	}
	execArgv := []string{
		"repository", "init",
		"--repository", repoRoot,
		"--id", id,
		"--name", name,
		"--default-locale", defaultLocale,
		"--taxonomy-version", taxonomyVersion,
		"--json",
	}
	prefixes := buildSanitizePrefixes(repoRoot, "")
	preview := make([]string, 0, len(execArgv)+1)
	preview = append(preview, "template-registry")
	for _, arg := range execArgv {
		preview = append(preview, sanitizeString(arg, prefixes))
	}
	planned := PlannedCommand{
		Op:          "repository.init",
		ExecArgv:    execArgv,
		PreviewArgv: preview,
	}
	lock := a.repoMutex(repoRoot)
	lock.Lock()
	defer lock.Unlock()
	return a.execPlannedLocked(ctx, repoRoot, planned)
}

// BuildCatalog runs `template-registry catalog build --repository <repoRoot> --json`.
func (a *Adapter) BuildCatalog(ctx context.Context, repoRoot string) (RunResult, error) {
	return a.RunCommand(ctx, repoRoot, domain.SolutionKey{}, domain.AuthoringCommand{Op: "catalog.build"})
}

// ValidateCatalog runs `template-registry catalog validate --repository <repoRoot> --json`.
func (a *Adapter) ValidateCatalog(ctx context.Context, repoRoot string) (RunResult, error) {
	return a.RunCommand(ctx, repoRoot, domain.SolutionKey{}, domain.AuthoringCommand{Op: "catalog.validate"})
}

// RefreshContract runs `template-registry contract refresh` with explicit --locale.
func (a *Adapter) RefreshContract(ctx context.Context, repoRoot string, key domain.SolutionKey, role, locale string) (RunResult, error) {
	if role == "" {
		role = "main"
	}
	if locale == "" {
		locale = "en"
	}
	return a.RunCommand(ctx, repoRoot, key, domain.AuthoringCommand{
		Op: domain.OpContractRefresh,
		Args: map[string]any{
			"role":   role,
			"locale": locale,
		},
	})
}

// ValidateContract runs `template-registry contract validate` with explicit --locale.
func (a *Adapter) ValidateContract(ctx context.Context, repoRoot string, key domain.SolutionKey, role, locale string) (RunResult, error) {
	if role == "" {
		role = "main"
	}
	if locale == "" {
		locale = "en"
	}
	return a.RunCommand(ctx, repoRoot, key, domain.AuthoringCommand{
		Op: domain.OpContractValidate,
		Args: map[string]any{
			"role":   role,
			"locale": locale,
		},
	})
}

// ValidateFixtures runs `template-registry fixture validate`.
func (a *Adapter) ValidateFixtures(ctx context.Context, repoRoot string, key domain.SolutionKey, role, locale string) (RunResult, error) {
	if role == "" {
		role = "main"
	}
	if locale == "" {
		locale = "en"
	}
	return a.RunCommand(ctx, repoRoot, key, domain.AuthoringCommand{
		Op: domain.OpFixtureValidate,
		Args: map[string]any{
			"role":   role,
			"locale": locale,
		},
	})
}

// ValidateTutorials runs `template-registry tutorial case validate`.
func (a *Adapter) ValidateTutorials(ctx context.Context, repoRoot string, key domain.SolutionKey, role, locale string) (RunResult, error) {
	if role == "" {
		role = "main"
	}
	if locale == "" {
		locale = "en"
	}
	return a.RunCommand(ctx, repoRoot, key, domain.AuthoringCommand{
		Op: "tutorial.validate",
		Args: map[string]any{
			"role":   role,
			"locale": locale,
		},
	})
}

func (a *Adapter) execPlannedLocked(ctx context.Context, repoRoot string, planned PlannedCommand) (RunResult, error) {
	timeout := a.Timeout
	if timeout <= 0 {
		timeout = DefaultTimeout
	}
	runCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	var binPath string
	if a.Exec == nil {
		resolved, err := FindBinary(a.Lookup)
		if err != nil {
			return RunResult{Argv: planned.PreviewArgv}, err
		}
		binPath = resolved.Path
	}

	execFn := a.Exec
	if execFn == nil {
		execFn = defaultExec
	}

	stdout, stderr, exitCode, runErr := execFn(runCtx, binPath, planned.ExecArgv, planned.Stdin)
	if errors.Is(runCtx.Err(), context.DeadlineExceeded) {
		return RunResult{Argv: planned.PreviewArgv, ExitCode: -1}, domain.WrapError(
			domain.ErrRepoBusy,
			"template-registry command timed out",
			context.DeadlineExceeded,
		).WithRetryable(true)
	}
	if errors.Is(runCtx.Err(), context.Canceled) {
		return RunResult{Argv: planned.PreviewArgv, ExitCode: -1}, domain.WrapError(
			domain.ErrInternal,
			"template-registry command cancelled",
			context.Canceled,
		)
	}

	prefixes := buildSanitizePrefixes(repoRoot, binPath)
	rawPayload := bytes.TrimSpace(stdout)
	if len(rawPayload) == 0 {
		rawPayload = bytes.TrimSpace(stderr)
	}

	env, sanitizedRaw, parseOK := parseAndSanitizeEnvelope(rawPayload, prefixes)

	res := RunResult{
		OK:       runErr == nil && exitCode == 0 && (!parseOK || env.Status == "success"),
		Argv:     planned.PreviewArgv,
		Envelope: env,
		RawJSON:  sanitizedRaw,
		ExitCode: exitCode,
	}

	// Check for SQLITE_BUSY / database lock anywhere in envelope or stderr -> retryable 409 REPO_BUSY.
	if isSQLiteBusy(env, string(stderr), string(stdout)) {
		details := map[string]any{}
		if env != nil {
			details["registry"] = env
		}
		return res, domain.NewError(
			domain.ErrRepoBusy,
			"repository metadata store is busy; please retry",
		).WithRetryable(true).WithDetails(details)
	}

	if !res.OK {
		msg := "template-registry command failed"
		retryable := false
		if env != nil {
			if env.Error != nil && env.Error.Message != "" {
				msg = env.Error.Message
				retryable = env.Retryable || env.Error.Retryable
			} else if env.Summary != "" {
				msg = env.Summary
				retryable = env.Retryable
			}
		} else if s := sanitizeString(strings.TrimSpace(string(stderr)), prefixes); s != "" {
			if nl := strings.IndexByte(s, '\n'); nl >= 0 {
				s = s[:nl]
			}
			msg = s
		}

		apiErr := domain.NewError(domain.ErrRegistryFailed, msg).WithRetryable(retryable)
		if env != nil {
			apiErr.WithDetails(map[string]any{"registry": env})
		} else if len(sanitizedRaw) > 0 {
			apiErr.WithDetails(map[string]any{"registry": string(sanitizedRaw)})
		}
		return res, apiErr
	}

	return res, nil
}

func defaultExec(ctx context.Context, binPath string, args []string, stdin []byte) ([]byte, []byte, int, error) {
	cmd := exec.CommandContext(ctx, binPath, args...)
	cmd.WaitDelay = 500 * time.Millisecond
	if len(stdin) > 0 {
		cmd.Stdin = bytes.NewReader(stdin)
	}
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	err := cmd.Run()
	exitCode := 0
	if err != nil {
		var exitErr *exec.ExitError
		if errors.As(err, &exitErr) {
			exitCode = exitErr.ExitCode()
		} else {
			exitCode = -1
		}
	}
	return stdout.Bytes(), stderr.Bytes(), exitCode, err
}

// SanitizeEnvelopeBytes parses a template-registry JSON envelope (spec_version 0.1 or 1.0)
// and recursively strips/relativizes repoRoot and EvalSymlinks(repoRoot) across all strings.
func SanitizeEnvelopeBytes(raw []byte, repoRoot string) (*Envelope, json.RawMessage, bool) {
	prefixes := buildSanitizePrefixes(repoRoot, "")
	return parseAndSanitizeEnvelope(raw, prefixes)
}

func parseAndSanitizeEnvelope(raw []byte, prefixes []string) (*Envelope, json.RawMessage, bool) {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 {
		return nil, nil, false
	}

	// Decode generically first so EVERY string nested inside data/facts/error/summary is sanitized.
	var generic any
	if err := json.Unmarshal(trimmed, &generic); err != nil {
		return nil, nil, false
	}
	sanitizedAny := sanitizeValue(generic, prefixes)
	sanitizedBytes, err := json.Marshal(sanitizedAny)
	if err != nil {
		return nil, nil, false
	}

	var env Envelope
	if err := json.Unmarshal(sanitizedBytes, &env); err != nil {
		return nil, sanitizedBytes, false
	}
	if env.SpecVersion == "" && env.Status == "" && env.Command == "" {
		return nil, sanitizedBytes, false
	}
	return &env, sanitizedBytes, true
}

func buildSanitizePrefixes(repoRoot, binPath string) []string {
	seen := map[string]struct{}{}
	add := func(p string) {
		p = strings.TrimSpace(p)
		if p == "" || p == "/" || p == "." {
			return
		}
		cleaned := filepath.Clean(p)
		seen[cleaned] = struct{}{}
		slashed := filepath.ToSlash(cleaned)
		seen[slashed] = struct{}{}
		// macOS often exposes /var -> /private/var or /tmp -> /private/tmp; cover both directions.
		if strings.HasPrefix(slashed, "/private/") {
			seen[strings.TrimPrefix(slashed, "/private")] = struct{}{}
		} else if strings.HasPrefix(slashed, "/var/") || strings.HasPrefix(slashed, "/tmp/") {
			seen["/private"+slashed] = struct{}{}
		}
	}

	if repoRoot != "" {
		add(repoRoot)
		if abs, err := filepath.Abs(repoRoot); err == nil {
			add(abs)
		}
		if eval, err := filepath.EvalSymlinks(repoRoot); err == nil {
			add(eval)
		}
	}
	if binPath != "" {
		add(binPath)
		if eval, err := filepath.EvalSymlinks(binPath); err == nil {
			add(eval)
		}
	}
	if home, err := os.UserHomeDir(); err == nil && home != "" {
		add(home)
		if eval, err := filepath.EvalSymlinks(home); err == nil {
			add(eval)
		}
	}

	out := make([]string, 0, len(seen))
	for p := range seen {
		out = append(out, p)
	}
	// Sort longest first so /private/var/... matches before /var/...
	sort.Slice(out, func(i, j int) bool {
		if len(out[i]) != len(out[j]) {
			return len(out[i]) > len(out[j])
		}
		return out[i] < out[j]
	})
	return out
}

func sanitizeValue(v any, prefixes []string) any {
	switch typed := v.(type) {
	case string:
		return sanitizeString(typed, prefixes)
	case []any:
		out := make([]any, len(typed))
		for i, item := range typed {
			out[i] = sanitizeValue(item, prefixes)
		}
		return out
	case map[string]any:
		out := make(map[string]any, len(typed))
		for k, val := range typed {
			out[k] = sanitizeValue(val, prefixes)
		}
		return out
	default:
		return v
	}
}

func sanitizeString(s string, prefixes []string) string {
	if s == "" || len(prefixes) == 0 {
		return s
	}
	out := s
	for _, prefix := range prefixes {
		// First strip prefix + "/" or prefix + "\" to turn "<repoRoot>/solutions/..." into "solutions/...".
		out = strings.ReplaceAll(out, prefix+"/", "")
		out = strings.ReplaceAll(out, prefix+`\`, "")
		// Then replace any bare occurrence of the root itself with "<repo>".
		out = strings.ReplaceAll(out, prefix, "<repo>")
	}
	return out
}

func isSQLiteBusy(env *Envelope, stderr, stdout string) bool {
	check := func(s string) bool {
		u := strings.ToUpper(s)
		return strings.Contains(u, "SQLITE_BUSY") || strings.Contains(u, "DATABASE IS LOCKED")
	}
	if env != nil && env.Error != nil {
		if check(env.Error.Code) || check(env.Error.Message) {
			return true
		}
	}
	if env != nil && check(env.Summary) {
		return true
	}
	return check(stderr) || check(stdout)
}

func stringArg(args map[string]any, key string) string {
	v, ok := args[key]
	if !ok || v == nil {
		return ""
	}
	switch t := v.(type) {
	case string:
		return strings.TrimSpace(t)
	default:
		return strings.TrimSpace(fmt.Sprint(t))
	}
}

func boolArg(args map[string]any, key string) bool {
	v, ok := args[key]
	if !ok || v == nil {
		return false
	}
	switch t := v.(type) {
	case bool:
		return t
	case string:
		b, _ := strconv.ParseBool(strings.TrimSpace(t))
		return b
	default:
		return false
	}
}

func numberArgString(args map[string]any, key string) (string, bool) {
	v, ok := args[key]
	if !ok || v == nil {
		return "", false
	}
	switch t := v.(type) {
	case float64:
		return strconv.FormatFloat(t, 'f', -1, 64), true
	case float32:
		return strconv.FormatFloat(float64(t), 'f', -1, 32), true
	case int:
		return strconv.Itoa(t), true
	case int64:
		return strconv.FormatInt(t, 10), true
	case json.Number:
		return t.String(), true
	case string:
		s := strings.TrimSpace(t)
		return s, s != ""
	default:
		return "", false
	}
}

func intArgString(args map[string]any, key string) (string, bool) {
	v, ok := args[key]
	if !ok || v == nil {
		return "", false
	}
	switch t := v.(type) {
	case int:
		return strconv.Itoa(t), true
	case int64:
		return strconv.FormatInt(t, 10), true
	case float64:
		return strconv.FormatInt(int64(t), 10), true
	case json.Number:
		if i, err := t.Int64(); err == nil {
			return strconv.FormatInt(i, 10), true
		}
		return "", false
	case string:
		s := strings.TrimSpace(t)
		return s, s != ""
	default:
		return "", false
	}
}

func stringSliceArg(args map[string]any, keys ...string) []string {
	for _, key := range keys {
		v, ok := args[key]
		if !ok || v == nil {
			continue
		}
		switch t := v.(type) {
		case []string:
			out := make([]string, 0, len(t))
			for _, item := range t {
				if s := strings.TrimSpace(item); s != "" {
					out = append(out, s)
				}
			}
			return out
		case []any:
			out := make([]string, 0, len(t))
			for _, item := range t {
				if item == nil {
					continue
				}
				if s := strings.TrimSpace(fmt.Sprint(item)); s != "" {
					out = append(out, s)
				}
			}
			return out
		case string:
			if s := strings.TrimSpace(t); s != "" {
				return []string{s}
			}
		}
	}
	return nil
}

func anySliceAsStrings(args map[string]any, keys ...string) []string {
	for _, key := range keys {
		v, ok := args[key]
		if !ok || v == nil {
			continue
		}
		switch t := v.(type) {
		case []string:
			return append([]string(nil), t...)
		case []any:
			out := make([]string, 0, len(t))
			for _, item := range t {
				if item != nil {
					out = append(out, formatScalar(item))
				}
			}
			return out
		}
	}
	return nil
}

func localizedArgPair(args map[string]any, enKey, zhKey1, zhKey2, mapKey string) (en, zh string) {
	en = stringArg(args, enKey)
	zh = firstNonEmpty(stringArg(args, zhKey1), stringArg(args, zhKey2))
	if m, ok := args[mapKey]; ok && m != nil {
		switch typed := m.(type) {
		case map[string]string:
			if en == "" {
				en = strings.TrimSpace(typed["en"])
			}
			if zh == "" {
				zh = strings.TrimSpace(typed["zh-CN"])
			}
		case map[string]any:
			if en == "" {
				en = stringArg(typed, "en")
			}
			if zh == "" {
				zh = stringArg(typed, "zh-CN")
			}
		}
	}
	return en, zh
}

func formatScalar(v any) string {
	switch t := v.(type) {
	case string:
		return t
	case bool:
		return strconv.FormatBool(t)
	case int:
		return strconv.Itoa(t)
	case int64:
		return strconv.FormatInt(t, 10)
	case float64:
		return strconv.FormatFloat(t, 'f', -1, 64)
	default:
		return fmt.Sprint(t)
	}
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if s := strings.TrimSpace(v); s != "" {
			return s
		}
	}
	return ""
}
