// Command dmctl is the headless entry point for Kustos.
package main

import (
	"fmt"
	"os"
	"text/tabwriter"

	"kustos/internal/app"
	"kustos/presets"
)

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "dmctl:", err)
		os.Exit(1)
	}
}

func run(args []string) error {
	if len(args) == 0 || args[0] == "-h" || args[0] == "--help" || args[0] == "help" {
		printUsage()
		return nil
	}

	switch args[0] {
	case "version", "info":
		service, err := app.New()
		if err != nil {
			return err
		}
		info := service.Info()
		fmt.Printf("%s %s\n", info.Name, info.Version)
		fmt.Printf("Description: %s\n", info.Description)
		fmt.Printf("Rule system: %s\n", info.RuleSystem)
		fmt.Printf("Platform: %s/%s (%s)\n", info.OS, info.Arch, info.GoVersion)
		fmt.Printf("Presets: %d, rules: %d\n", info.PresetCount, info.RuleCount)
		return nil
	case "presets":
		return runPresets(args[1:])
	default:
		printUsage()
		return fmt.Errorf("unknown command %q", args[0])
	}
}

func runPresets(args []string) error {
	if len(args) == 0 || args[0] == "-h" || args[0] == "--help" {
		fmt.Println("Usage: dmctl presets list")
		fmt.Println("       dmctl presets validate [path]")
		return nil
	}

	switch args[0] {
	case "list":
		service, err := app.New()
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
	default:
		return fmt.Errorf("unknown presets command %q", args[0])
	}
}

func printUsage() {
	fmt.Println("Kustos command line")
	fmt.Println()
	fmt.Println("Usage:")
	fmt.Println("  dmctl version                 Show build and Regelwerk summary")
	fmt.Println("  dmctl presets list            List installed presets")
	fmt.Println("  dmctl presets validate [path] Validate built-in or external presets")
	fmt.Println()
	fmt.Println("Destructive operations are not implemented in this foundation build.")
}
