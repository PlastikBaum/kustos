// Command dmctl is the headless entry point for Kustos.
package main

import (
	"bufio"
	"context"
	"crypto/ed25519"
	"encoding/base64"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"strings"
	"text/tabwriter"

	"kustos/internal/app"
	"kustos/internal/domain"
	"kustos/internal/engine"
	"kustos/internal/engine/policy"
	"kustos/internal/engine/protect"
	"kustos/internal/engine/scan"
	"kustos/internal/platform/local"
	"kustos/internal/store"
	"kustos/presets"
)

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "dmctl:", err)
		os.Exit(1)
	}
}

func run(args []string) error {
	if len(args) == 2 && args[0] == "--elevated-job" {
		return app.RunElevationJob(args[1])
	}
	if len(args) == 0 || args[0] == "-h" || args[0] == "--help" || args[0] == "help" {
		printUsage()
		return nil
	}

	switch args[0] {
	case "version", "info":
		service, err := app.NewLocal()
		if err != nil {
			return err
		}
		info := service.Info()
		fmt.Printf("%s %s\n", info.Name, info.Version)
		fmt.Printf("Description: %s\n", info.Description)
		fmt.Printf("Rule system: %s\n", info.RuleSystem)
		fmt.Printf("Platform: %s/%s (%s)\n", info.OS, info.Arch, info.GoVersion)
		fmt.Printf("Build: %s (%s)\n", info.Commit, info.BuildDate)
		fmt.Printf("Presets: %d, rules: %d\n", info.PresetCount, info.RuleCount)
		return nil
	case "presets":
		return runPresets(args[1:])
	case "scan":
		return runScan(args[1:])
	case "plans":
		return runPlans(args[1:])
	case "execute":
		return runExecute(args[1:])
	default:
		printUsage()
		return fmt.Errorf("unknown command %q", args[0])
	}
}

func runPresets(args []string) error {
	if len(args) == 0 || args[0] == "-h" || args[0] == "--help" {
		fmt.Println("Usage: dmctl presets list")
		fmt.Println("       dmctl presets validate [path]")
		fmt.Println("       dmctl presets preview <file>")
		fmt.Println("       dmctl presets import <file>")
		fmt.Println("       dmctl presets trust-key <keyId> <publisher> <publicKeyFile>")
		fmt.Println("       dmctl presets replace-key <keyId> <publisher> <publicKeyFile>")
		fmt.Println("       dmctl presets untrust-key <keyId>")
		fmt.Println("       dmctl presets sign <file> <keyId> <privateKeyFile> <output>")
		fmt.Println("       dmctl presets versions <presetId>")
		fmt.Println("       dmctl presets diff <presetId> <fromVersion> <toVersion>")
		fmt.Println("       dmctl presets rollback <presetId> <version>")
		fmt.Println("       dmctl presets pin <presetId> <on|off>")
		return nil
	}

	switch args[0] {
	case "list":
		service, err := app.NewLocal()
		if err != nil {
			return err
		}
		writer := tabwriter.NewWriter(os.Stdout, 0, 8, 2, ' ', 0)
		fmt.Fprintln(writer, "ID\tVERSION\tRULES\tNAME")
		for _, preset := range service.ListPresets() {
			fmt.Fprintf(writer, "%s\t%s\t%d\t%s\n", preset.ID, preset.Version, preset.RuleCount, preset.Name)
		}
		return writer.Flush()
	case "validate":
		if len(args) > 1 {
			loaded, err := presets.LoadDir(args[1])
			if err != nil {
				return err
			}
			rules := 0
			for _, preset := range loaded {
				rules += len(preset.Rules)
			}
			fmt.Printf("valid: %d presets, %d rules\n", len(loaded), rules)
			return nil
		}
		service, err := app.New()
		if err != nil {
			return err
		}
		info := service.Info()
		fmt.Printf("valid: %d built-in presets, %d rules\n", info.PresetCount, info.RuleCount)
		return nil
	case "preview":
		if len(args) != 2 {
			return errors.New("presets preview requires one file path")
		}
		settingsStore, err := store.OpenDefault()
		if err != nil {
			return err
		}
		inspection, err := presets.InspectUserPack(settingsStore, args[1])
		if err != nil {
			return err
		}
		printInspection(inspection)
		return nil
	case "import":
		if len(args) != 2 {
			return errors.New("presets import requires one file path")
		}
		settingsStore, err := store.OpenDefault()
		if err != nil {
			return err
		}
		inspection, err := presets.InspectUserPack(settingsStore, args[1])
		if err != nil {
			return err
		}
		if !inspection.CanImport {
			return fmt.Errorf("preset %q cannot be imported: %s", inspection.Preset.ID, strings.Join(inspection.Warnings, "; "))
		}
		if _, err := presets.ImportUserPack(settingsStore, args[1]); err != nil {
			return err
		}
		printInspection(inspection)
		fmt.Println("Imported rules are disabled by default; restart Kustos to load the pack.")
		return nil
	case "versions":
		if len(args) != 2 {
			return errors.New("presets versions requires one preset id")
		}
		settingsStore, err := store.OpenDefault()
		if err != nil {
			return err
		}
		versions, err := presets.ListUserPackVersions(settingsStore, args[1])
		if err != nil {
			return err
		}
		writer := tabwriter.NewWriter(os.Stdout, 0, 8, 2, ' ', 0)
		fmt.Fprintln(writer, "VERSION\tCURRENT\tPINNED\tRULES")
		for _, version := range versions {
			fmt.Fprintf(writer, "%s\t%t\t%t\t%d\n", version.Version, version.Current, version.Pinned, version.RuleCount)
		}
		return writer.Flush()
	case "diff":
		if len(args) != 4 {
			return errors.New("presets diff requires preset id, from version and to version")
		}
		settingsStore, err := store.OpenDefault()
		if err != nil {
			return err
		}
		diff, err := presets.DiffUserPackVersions(settingsStore, args[1], args[2], args[3])
		if err != nil {
			return err
		}
		printPresetDiff(diff)
		return nil
	case "rollback":
		if len(args) != 3 {
			return errors.New("presets rollback requires preset id and version")
		}
		settingsStore, err := store.OpenDefault()
		if err != nil {
			return err
		}
		preset, err := presets.RollbackUserPack(settingsStore, args[1], args[2])
		if err != nil {
			return err
		}
		printPresetPreview(preset)
		fmt.Println("Rolled back; restart Kustos to load the pack.")
		return nil
	case "pin":
		if len(args) != 3 {
			return errors.New("presets pin requires preset id and on|off")
		}
		pinned, err := parsePinState(args[2])
		if err != nil {
			return err
		}
		settingsStore, err := store.OpenDefault()
		if err != nil {
			return err
		}
		if err := presets.SetUserPackPinned(settingsStore, args[1], pinned); err != nil {
			return err
		}
		fmt.Printf("Preset %s %s.\n", args[1], map[bool]string{true: "pinned", false: "unpinned"}[pinned])
		return nil
	case "trust-key":
		if len(args) != 4 {
			return errors.New("presets trust-key requires keyId, publisher and publicKeyFile")
		}
		settingsStore, err := store.OpenDefault()
		if err != nil {
			return err
		}
		publicKey, err := os.ReadFile(args[3])
		if err != nil {
			return err
		}
		if err := presets.TrustKey(settingsStore, args[1], args[2], strings.TrimSpace(string(publicKey))); err != nil {
			return err
		}
		fmt.Printf("Trusted publisher %s as key %s.\n", args[2], args[1])
		return nil
	case "replace-key":
		if len(args) != 4 {
			return errors.New("presets replace-key requires keyId, publisher and publicKeyFile")
		}
		settingsStore, err := store.OpenDefault()
		if err != nil {
			return err
		}
		publicKey, err := os.ReadFile(args[3])
		if err != nil {
			return err
		}
		if err := presets.ReplaceTrustedKey(settingsStore, args[1], args[2], strings.TrimSpace(string(publicKey))); err != nil {
			return err
		}
		fmt.Printf("Replaced trusted key %s for publisher %s. Existing signatures using the old key no longer verify.\n", args[1], args[2])
		return nil
	case "untrust-key":
		if len(args) != 2 {
			return errors.New("presets untrust-key requires a keyId")
		}
		settingsStore, err := store.OpenDefault()
		if err != nil {
			return err
		}
		if err := presets.RemoveTrustedKey(settingsStore, args[1]); err != nil {
			return err
		}
		fmt.Printf("Removed trusted key %s. Existing signed packs will no longer verify with it.\n", args[1])
		return nil
	case "sign":
		if len(args) != 5 {
			return errors.New("presets sign requires file, keyId, privateKeyFile and output")
		}
		loaded, err := presets.LoadFile(args[1])
		if err != nil {
			return err
		}
		privateKeyText, err := os.ReadFile(args[3])
		if err != nil {
			return err
		}
		privateKey, err := base64.StdEncoding.DecodeString(strings.TrimSpace(string(privateKeyText)))
		if err != nil || len(privateKey) != ed25519.PrivateKeySize {
			return errors.New("private key must be a base64-encoded 64-byte Ed25519 key")
		}
		signed, err := presets.SignPreset(loaded[0], args[2], ed25519.PrivateKey(privateKey))
		if err != nil {
			return err
		}
		data, err := json.MarshalIndent(signed, "", "  ")
		if err != nil {
			return err
		}
		if err := os.WriteFile(args[4], append(data, '\n'), 0o600); err != nil {
			return err
		}
		fmt.Printf("Signed %s with key %s -> %s\n", signed.ID, args[2], args[4])
		return nil
	default:
		return fmt.Errorf("unknown presets command %q", args[0])
	}
}

func parsePinState(value string) (bool, error) {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "on", "true", "yes":
		return true, nil
	case "off", "false", "no":
		return false, nil
	default:
		return false, fmt.Errorf("pin state must be on or off, got %q", value)
	}
}

func printPresetDiff(diff presets.UserPackDiff) {
	fmt.Printf("Pack: %s\n", diff.PresetID)
	fmt.Printf("From: %s\nTo: %s\n", diff.FromVersion, diff.ToVersion)
	for _, change := range diff.PackChanges {
		fmt.Printf("Pack change: %s\n", change)
	}
	for _, added := range diff.Added {
		fmt.Printf("Added: %s (%s, %s)\n", added.RuleID, added.Name, added.Risk)
	}
	for _, removed := range diff.Removed {
		fmt.Printf("Removed: %s (%s, %s)\n", removed.RuleID, removed.Name, removed.Risk)
	}
	for _, changed := range diff.Changed {
		fmt.Printf("Changed: %s (%s)\n", changed.RuleID, changed.Name)
		for _, change := range changed.Changes {
			fmt.Printf("  - %s\n", change)
		}
	}
	if len(diff.PackChanges) == 0 && len(diff.Added) == 0 && len(diff.Removed) == 0 && len(diff.Changed) == 0 {
		fmt.Println("No rule or pack fields changed.")
	}
}

func printInspection(inspection presets.UserPackInspection) {
	printPresetPreview(inspection.Preset)
	if inspection.Signed {
		fmt.Printf("Signature: verified by %s\n", inspection.Publisher)
	} else {
		fmt.Println("Signature: unsigned")
	}
	for _, warning := range inspection.Warnings {
		fmt.Printf("Warning: %s\n", warning)
	}
	if !inspection.CanImport {
		fmt.Println("Import: blocked")
	}
}

func printPresetPreview(preset domain.Preset) {
	fmt.Printf("ID: %s\n", preset.ID)
	fmt.Printf("Name: %s\n", preset.Name)
	fmt.Printf("Version: %s\n", preset.Version)
	fmt.Printf("License: %s\n", preset.License)
	if preset.Description != "" {
		fmt.Printf("Description: %s\n", preset.Description)
	}
	fmt.Printf("Rules: %d\n", len(preset.Rules))
	for _, rule := range preset.Rules {
		fmt.Printf("  - %s (%s, %s, paths=%d)\n", rule.ID, rule.Risk, rule.Scope, len(rule.Paths))
	}
}

type stringList []string

func (s *stringList) String() string {
	return strings.Join(*s, ",")
}

func (s *stringList) Set(value string) error {
	value = strings.TrimSpace(value)
	if value == "" {
		return fmt.Errorf("preset id must not be empty")
	}
	*s = append(*s, value)
	return nil
}

type scanOutput struct {
	Summary    engine.ScanSummary `json:"summary"`
	Candidates []domain.Candidate `json:"candidates"`
}

func runScan(args []string) error {
	flags := flag.NewFlagSet("scan", flag.ContinueOnError)
	flags.SetOutput(os.Stderr)
	var presetIDs stringList
	var asJSON bool
	var limit int
	flags.Var(&presetIDs, "preset", "preset id to scan; repeat for multiple packs")
	flags.BoolVar(&asJSON, "json", false, "write the result as JSON to stdout")
	flags.IntVar(&limit, "limit", 0, "maximum number of candidates to output; 0 means all")
	flags.Usage = func() {
		fmt.Fprintln(flags.Output(), "Usage: dmctl scan [--preset ID ...] [--json] [--limit N]")
		flags.PrintDefaults()
	}
	if err := flags.Parse(args); err != nil {
		return err
	}

	settingsStore, err := store.OpenDefault()
	if err != nil {
		return err
	}
	loaded, err := presets.LoadWithUser(settingsStore)
	if err != nil {
		return err
	}
	settings, err := settingsStore.LoadSettings()
	if err != nil {
		return err
	}
	resolved, err := policy.New(loaded).Resolve(settings.RuleOverrides)
	if err != nil {
		return err
	}
	scanner := scan.NewWithRoots(
		local.FileSystem{},
		local.SystemClock{},
		resolved.Presets,
		protect.Default().WithExtensions(settings.ProtectedExtensions),
		settings.ScanRoots,
	)

	// Human-readable output gets a small progress line on stderr; JSON output
	// keeps stdout clean for piping.
	var progress func(engine.ScanProgress)
	if !asJSON {
		progress = func(update engine.ScanProgress) {
			fmt.Fprintf(os.Stderr, "\rscan: %d files, %d dirs, %d bytes", update.Files, update.Dirs, update.Bytes)
		}
	}

	candidates := make([]domain.Candidate, 0)
	summary, err := scanner.Scan(context.Background(), engine.ScanRequest{
		PresetIDs: presetIDs,
		Progress:  progress,
	}, func(candidate domain.Candidate) error {
		candidates = append(candidates, candidate)
		return nil
	})
	if !asJSON && progress != nil {
		fmt.Fprintln(os.Stderr)
	}
	if err != nil {
		return err
	}

	total := len(candidates)
	if limit > 0 && len(candidates) > limit {
		candidates = candidates[:limit]
	}

	if asJSON {
		output := scanOutput{Summary: summary, Candidates: candidates}
		encoder := json.NewEncoder(os.Stdout)
		encoder.SetEscapeHTML(false)
		encoder.SetIndent("", "  ")
		return encoder.Encode(output)
	}

	writer := tabwriter.NewWriter(os.Stdout, 0, 8, 2, ' ', 0)
	fmt.Fprintln(writer, "RISK\tSCOPE\tSIZE\tFILES\tPATH\tRULES")
	for _, candidate := range candidates {
		fmt.Fprintf(writer, "%s\t%s\t%d\t%d\t%s\t%s\n",
			candidate.Risk, candidate.Scope, candidate.Size, candidate.Files, candidate.Path, strings.Join(candidate.RuleIDs, ","))
	}
	if err := writer.Flush(); err != nil {
		return err
	}
	fmt.Printf("\n%d candidates", total)
	if total != len(candidates) {
		fmt.Printf(" (%d shown)", len(candidates))
	}
	fmt.Println()
	if len(summary.Warnings) > 0 {
		fmt.Printf("%d warnings:\n", len(summary.Warnings))
		for _, warning := range summary.Warnings {
			fmt.Println("  -", warning)
		}
	}
	return nil
}

func runPlans(args []string) error {
	if len(args) == 0 || args[0] == "-h" || args[0] == "--help" {
		fmt.Println("Usage: dmctl plans list")
		return nil
	}
	if args[0] != "list" {
		return fmt.Errorf("unknown plans command %q", args[0])
	}
	service, err := app.NewLocal()
	if err != nil {
		return err
	}
	plans, err := service.ListPlans()
	if err != nil {
		return err
	}
	writer := tabwriter.NewWriter(os.Stdout, 0, 8, 2, ' ', 0)
	fmt.Fprintln(writer, "ID\tRISK\tCANDIDATES\tCREATED\tHASH")
	for _, plan := range plans {
		fmt.Fprintf(writer, "%s\t%s\t%d\t%s\t%s\n",
			plan.ID, plan.Risk, plan.CandidateCount, plan.CreatedAt.Format("2006-01-02 15:04:05"), plan.Hash)
	}
	return writer.Flush()
}

func runExecute(args []string) error {
	flags := flag.NewFlagSet("execute", flag.ContinueOnError)
	flags.SetOutput(os.Stderr)
	var elevate bool
	flags.BoolVar(&elevate, "elevate", false, "request the UAC helper for a plan that needs elevation")
	flags.Usage = func() {
		fmt.Fprintln(flags.Output(), "Usage: dmctl execute [--elevate] <planId>")
		fmt.Fprintln(flags.Output(), "Requires the exact confirmation phrase printed by the challenge.")
		fmt.Fprintln(flags.Output(), "--elevate writes a job-scoped elevation request and launches the helper via UAC.")
		flags.PrintDefaults()
	}
	if err := flags.Parse(args); err != nil {
		return err
	}
	if flags.NArg() != 1 {
		flags.Usage()
		return fmt.Errorf("execute requires exactly one plan ID")
	}
	planID := strings.TrimSpace(flags.Arg(0))
	service, err := app.NewLocal()
	if err != nil {
		return err
	}
	plan, err := service.GetPlan(planID)
	if err != nil {
		return err
	}
	info := service.Info()
	if plan.RequiresRoot && !info.Elevated && !elevate {
		return fmt.Errorf("plan %s requires an elevated process; use --elevate or restart dmctl from an administrator terminal", planID)
	}
	settings, err := service.GetPolicySettings()
	if err != nil {
		return err
	}
	fmt.Printf("Plan: %s\n", plan.ID)
	fmt.Printf("Hash: %s\n", plan.Hash)
	fmt.Printf("Risk: %s\n", plan.Risk)
	fmt.Printf("Candidates: %d\n", len(plan.Candidates))
	fmt.Printf("Requires elevation: %t\n", plan.RequiresRoot)
	fmt.Printf("Execution strategy: %s\n", settings.ExecutionStrategy)

	challenge, err := service.PlanChallenge(planID)
	if err != nil {
		return err
	}
	fmt.Println("Confirmation phrase:")
	fmt.Println("  " + challenge)
	fmt.Print("Type the exact phrase: ")
	reader := bufio.NewReader(os.Stdin)
	answer, err := reader.ReadString('\n')
	if err != nil && strings.TrimSpace(answer) == "" {
		return fmt.Errorf("read confirmation phrase: %w", err)
	}
	token, err := service.ConfirmPlan(planID, strings.TrimSpace(answer))
	if err != nil {
		return err
	}
	if plan.RequiresRoot && !info.Elevated {
		jobID, err := service.PrepareElevationJob(planID, token)
		if err != nil {
			return err
		}
		if err := service.LaunchElevationJob(jobID); err != nil {
			return err
		}
		fmt.Printf("Elevation job %s requested. Accept the UAC prompt; the helper will execute it.\n", jobID)
		fmt.Printf("Audit: execution results will appear in Kustos History.\n")
		return nil
	}
	summary, executeErr := service.ExecutePlan(planID, token)
	if summary.ID != "" {
		fmt.Println(executionSummaryLine(summary))
	}
	if executeErr != nil {
		return executeErr
	}
	fmt.Printf("Audit: execution %s is available in Kustos History.\n", summary.ID)
	return nil
}

func executionSummaryLine(summary app.ExecutionSummary) string {
	parts := []string{
		fmt.Sprintf("Execution: %s", summary.ID),
		fmt.Sprintf("Status: %s", summary.Status),
		fmt.Sprintf("Strategy: %s", summary.Strategy),
		fmt.Sprintf("Applied: %d", summary.Applied),
		fmt.Sprintf("Recycled: %d", summary.Recycled),
		fmt.Sprintf("Restored: %d", summary.Restored),
		fmt.Sprintf("Skipped: %d", summary.Skipped),
		fmt.Sprintf("Failed: %d", summary.Failed),
		fmt.Sprintf("Purged: %d", summary.Purged),
	}
	return strings.Join(parts, " | ")
}

func printUsage() {
	fmt.Println("Kustos command line")
	fmt.Println()
	fmt.Println("Usage:")
	fmt.Println("  dmctl version                         Show build and Regelwerk summary")
	fmt.Println("  dmctl presets list                    List installed presets")
	fmt.Println("  dmctl presets validate [path]         Validate built-in or external presets")
	fmt.Println("  dmctl presets preview <file>          Preview one preset before import")
	fmt.Println("  dmctl presets import <file>           Import a licensed user pack (rules disabled)")
	fmt.Println("  dmctl presets trust-key <id> <pub> <pubKeyFile>  Trust a publisher key")
	fmt.Println("  dmctl presets sign <file> <keyId> <privKeyFile> <out>  Sign a preset")
	fmt.Println("  dmctl scan [--preset ID ...]          Read-only scan (flags: --json, --limit N)")
	fmt.Println("  dmctl plans list                      List valid plans for the current policy")
	fmt.Println("  dmctl execute [--elevate] <planId>    Confirm and execute one valid plan")
	fmt.Println()
	fmt.Println("Scanning is read-only. Execution requires the exact confirmation phrase.")
}
