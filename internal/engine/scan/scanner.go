// Package scan implements Kustos' read-only discovery pipeline.
package scan

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"sort"
	"strings"
	"time"

	"kustos/internal/domain"
	"kustos/internal/engine"
	"kustos/internal/engine/paths"
	"kustos/internal/engine/protect"
	"kustos/internal/engine/rules"
)

const progressEvery = 250

type progressReporter struct {
	callback       func(engine.ScanProgress)
	files          int
	dirs           int
	bytes          int64
	seen           int
	current        string
	completedRules int
	totalRules     int
}

func (p *progressReporter) count(entry domain.FileEntry) {
	if entry.IsDir {
		p.dirs++
	} else {
		p.files++
		p.bytes += entry.Size
	}
	p.seen++
	p.current = entry.Path
	if p.callback != nil && p.seen%progressEvery == 0 {
		p.callback(engine.ScanProgress{
			Phase:          "scan",
			Current:        p.current,
			Files:          p.files,
			Dirs:           p.dirs,
			Bytes:          p.bytes,
			CompletedRules: p.completedRules,
			TotalRules:     p.totalRules,
		})
	}
}

func (p *progressReporter) flush() {
	if p.callback != nil {
		p.callback(engine.ScanProgress{
			Phase:          "scan",
			Current:        p.current,
			Files:          p.files,
			Dirs:           p.dirs,
			Bytes:          p.bytes,
			CompletedRules: p.completedRules,
			TotalRules:     p.totalRules,
		})
	}
}

// Scanner is a read-only scanner. It buffers and merges candidates so a path
// matched by two packs becomes one candidate with the highest risk.
type Scanner struct {
	fs              engine.FileSystem
	clock           engine.Clock
	presets         []domain.Preset
	protection      *protect.Policy
	roots           []string
	rootsConfigured bool
	rootErr         error
}

// New creates a scanner. A nil protection policy falls back to the hard
// built-in policy; callers cannot opt out of protection by passing nil.
func New(fs engine.FileSystem, clock engine.Clock, presets []domain.Preset, protection *protect.Policy) *Scanner {
	return NewWithRoots(fs, clock, presets, protection, nil)
}

// NewWithRoots creates a scanner restricted to the supplied scan roots. Empty
// roots preserve the default behavior of scanning every enabled rule path.
// Invalid roots fail the scan rather than silently broadening its scope.
func NewWithRoots(fs engine.FileSystem, clock engine.Clock, presets []domain.Preset, protection *protect.Policy, roots []string) *Scanner {
	if protection == nil {
		protection = protect.Default()
	}
	scanner := &Scanner{
		fs:              fs,
		clock:           clock,
		presets:         presets,
		protection:      protection,
		rootsConfigured: len(roots) > 0,
	}
	for _, pattern := range roots {
		matches, err := paths.Expand(pattern)
		if err != nil {
			scanner.rootErr = fmt.Errorf("scan root %q: %w", pattern, err)
			break
		}
		scanner.roots = append(scanner.roots, matches...)
	}
	return scanner
}

var _ engine.Scanner = (*Scanner)(nil)

// Scan discovers candidates and emits them after deterministic merging. It
// never modifies the filesystem.
func (s *Scanner) Scan(ctx context.Context, request engine.ScanRequest, sink engine.CandidateSink) (engine.ScanSummary, error) {
	if sink == nil {
		return engine.ScanSummary{}, errors.New("candidate sink is nil")
	}
	if err := ctx.Err(); err != nil {
		return engine.ScanSummary{}, err
	}
	if s.rootErr != nil {
		return engine.ScanSummary{}, s.rootErr
	}

	selected, err := s.selectPresets(request.PresetIDs)
	if err != nil {
		return engine.ScanSummary{}, err
	}

	summary := engine.ScanSummary{}
	if s.rootsConfigured && len(s.roots) == 0 {
		summary.Warnings = append(summary.Warnings, "configured scan roots matched no paths; no rules were scanned")
	}
	candidates := make(map[string]*domain.Candidate)
	totalRules := 0
	for _, preset := range selected {
		totalRules += len(preset.Rules)
	}
	progress := &progressReporter{callback: request.Progress, totalRules: totalRules}
	now := s.clock.Now()

	for _, preset := range selected {
		for _, rule := range preset.Rules {
			// Rule enablement is resolved by the policy layer before scanning.
			// The scanner scans exactly the rules it is given.
			if err := ctx.Err(); err != nil {
				return summary, err
			}
			if err := s.scanRule(ctx, preset, rule, now, &summary, candidates, progress); err != nil {
				return summary, err
			}
			progress.completedRules++
			progress.flush()
		}
	}

	ordered := make([]domain.Candidate, 0, len(candidates))
	for _, candidate := range candidates {
		sort.Strings(candidate.RuleIDs)
		sort.Strings(candidate.Evidence)
		ordered = append(ordered, *candidate)
	}
	sort.Slice(ordered, func(i, j int) bool {
		return paths.Key(ordered[i].Path) < paths.Key(ordered[j].Path)
	})

	summary.Candidates = len(ordered)
	summary.Files = progress.files
	summary.Dirs = progress.dirs
	summary.Bytes = progress.bytes
	progress.flush()

	for _, candidate := range ordered {
		if err := ctx.Err(); err != nil {
			return summary, err
		}
		if err := sink(candidate); err != nil {
			return summary, err
		}
	}
	return summary, nil
}

func (s *Scanner) allows(path string) bool {
	if !s.rootsConfigured {
		return true
	}
	key := paths.Key(path)
	separator := string(os.PathSeparator)
	for _, root := range s.roots {
		rootKey := strings.TrimSuffix(paths.Key(root), separator)
		if key == rootKey || strings.HasPrefix(key, rootKey+separator) {
			return true
		}
	}
	return false
}

func (s *Scanner) selectPresets(ids []string) ([]domain.Preset, error) {
	if len(ids) == 0 {
		selected := make([]domain.Preset, len(s.presets))
		copy(selected, s.presets)
		return selected, nil
	}
	wanted := make(map[string]bool, len(ids))
	for _, id := range ids {
		wanted[id] = true
	}
	var selected []domain.Preset
	for _, preset := range s.presets {
		if wanted[preset.ID] {
			selected = append(selected, preset)
			delete(wanted, preset.ID)
		}
	}
	if len(wanted) > 0 {
		missing := make([]string, 0, len(wanted))
		for id := range wanted {
			missing = append(missing, id)
		}
		sort.Strings(missing)
		return nil, fmt.Errorf("unknown preset ids: %v", missing)
	}
	return selected, nil
}

func (s *Scanner) scanRule(
	ctx context.Context,
	preset domain.Preset,
	rule domain.Rule,
	now time.Time,
	summary *engine.ScanSummary,
	candidates map[string]*domain.Candidate,
	progress *progressReporter,
) error {
	// A tree rule with excludes would need plan-level handling before a
	// directory can be treated as a single action. Refuse it during scan
	// rather than producing a misleading whole-tree candidate.
	if rule.Scope == domain.ScopeTree && len(rule.Exclude) > 0 {
		summary.Warnings = append(summary.Warnings, fmt.Sprintf("%s: tree rule excludes are not supported in scan yet", rule.ID))
		return nil
	}

	for _, pattern := range rule.Paths {
		if err := ctx.Err(); err != nil {
			return err
		}
		matches, err := paths.Expand(pattern)
		if err != nil {
			summary.Warnings = append(summary.Warnings, fmt.Sprintf("%s: path %q: %v", rule.ID, pattern, err))
			continue
		}
		if len(matches) == 0 {
			summary.Warnings = append(summary.Warnings, fmt.Sprintf("%s: path %q matched nothing", rule.ID, pattern))
			continue
		}
		for _, root := range matches {
			if err := ctx.Err(); err != nil {
				return err
			}
			if !s.allows(root) {
				continue
			}
			if s.protection.IsProtected(root) {
				summary.Warnings = append(summary.Warnings, fmt.Sprintf("%s: protected path skipped: %s", rule.ID, root))
				continue
			}
			stat, err := s.fs.Stat(ctx, root)
			if err != nil {
				summary.Warnings = append(summary.Warnings, fmt.Sprintf("%s: cannot stat %s: %v", rule.ID, root, err))
				continue
			}
			if stat.IsReparse {
				summary.Warnings = append(summary.Warnings, fmt.Sprintf("%s: reparse point skipped: %s", rule.ID, root))
				continue
			}

			switch rule.Scope {
			case domain.ScopeFile:
				if stat.IsDir {
					if err := s.scanFileTree(ctx, preset, rule, root, now, summary, candidates, progress); err != nil {
						return err
					}
				} else {
					progress.count(stat)
					if err := s.considerFile(preset, rule, stat, now, candidates); err != nil {
						summary.Warnings = append(summary.Warnings, fmt.Sprintf("%s: %v", rule.ID, err))
					}
				}
			case domain.ScopeTree:
				if !stat.IsDir {
					summary.Warnings = append(summary.Warnings, fmt.Sprintf("%s: tree rule target is not a directory: %s", rule.ID, root))
					continue
				}
				if err := s.scanTree(ctx, preset, rule, root, stat, now, summary, candidates, progress); err != nil {
					return err
				}
			default:
				summary.Warnings = append(summary.Warnings, fmt.Sprintf("%s: unsupported scope %q", rule.ID, rule.Scope))
			}
		}
	}
	return nil
}

func (s *Scanner) scanFileTree(
	ctx context.Context,
	preset domain.Preset,
	rule domain.Rule,
	root string,
	now time.Time,
	summary *engine.ScanSummary,
	candidates map[string]*domain.Candidate,
	progress *progressReporter,
) error {
	walkResult, err := s.fs.Walk(ctx, root, func(entry domain.FileEntry) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		progress.count(entry)
		if entry.IsDir {
			return nil
		}
		if s.protection.IsProtected(entry.Path) {
			summary.Warnings = append(summary.Warnings, fmt.Sprintf("%s: protected file skipped: %s", rule.ID, entry.Path))
			return nil
		}
		if err := s.considerFile(preset, rule, entry, now, candidates); err != nil {
			summary.Warnings = append(summary.Warnings, fmt.Sprintf("%s: %v", rule.ID, err))
		}
		return nil
	})
	summary.Warnings = append(summary.Warnings, walkResult.Warnings...)
	return err
}

func (s *Scanner) scanTree(
	ctx context.Context,
	preset domain.Preset,
	rule domain.Rule,
	root string,
	rootStat domain.FileEntry,
	now time.Time,
	summary *engine.ScanSummary,
	candidates map[string]*domain.Candidate,
	progress *progressReporter,
) error {
	var files int
	var bytes int64
	var blocked bool
	walkResult, err := s.fs.Walk(ctx, root, func(entry domain.FileEntry) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		progress.count(entry)
		if s.protection.IsProtected(entry.Path) {
			blocked = true
			return nil
		}
		if entry.IsReparse {
			blocked = true
			return nil
		}
		if !entry.IsDir {
			files++
			bytes += entry.Size
		}
		return nil
	})
	summary.Warnings = append(summary.Warnings, walkResult.Warnings...)
	if err != nil {
		return err
	}
	if blocked {
		summary.Warnings = append(summary.Warnings, fmt.Sprintf("%s: tree candidate skipped because it contains a protected/reparse entry: %s", rule.ID, root))
		return nil
	}

	matched, err := rules.Matches(rule, rules.Input{Path: root, Size: bytes, ModTime: rootStat.ModTime}, now)
	if err != nil {
		summary.Warnings = append(summary.Warnings, fmt.Sprintf("%s: %v", rule.ID, err))
		return nil
	}
	if !matched {
		return nil
	}
	candidate := domain.Candidate{
		Path:     root,
		Scope:    domain.ScopeTree,
		Size:     bytes,
		Files:    files,
		Risk:     rule.Risk,
		Modified: rootStat.ModTime,
	}
	s.addCandidate(preset, rule, candidate, candidates)
	return nil
}

func (s *Scanner) considerFile(
	preset domain.Preset,
	rule domain.Rule,
	entry domain.FileEntry,
	now time.Time,
	candidates map[string]*domain.Candidate,
) error {
	matched, err := rules.Matches(rule, rules.Input{Path: entry.Path, Size: entry.Size, ModTime: entry.ModTime}, now)
	if err != nil {
		return err
	}
	if !matched {
		return nil
	}
	s.addCandidate(preset, rule, domain.Candidate{
		Path:     entry.Path,
		Scope:    domain.ScopeFile,
		Size:     entry.Size,
		Files:    1,
		Risk:     rule.Risk,
		Modified: entry.ModTime,
	}, candidates)
	return nil
}

func (s *Scanner) addCandidate(preset domain.Preset, rule domain.Rule, candidate domain.Candidate, candidates map[string]*domain.Candidate) {
	candidate.ID = candidateID(candidate.Scope, candidate.Path)
	candidate.RuleIDs = []string{rule.ID}
	candidate.Evidence = []string{preset.ID + "/" + rule.ID}
	candidate.Protected = false

	if existing, ok := candidates[candidate.ID]; ok {
		existing.RuleIDs = append(existing.RuleIDs, rule.ID)
		existing.Evidence = append(existing.Evidence, preset.ID+"/"+rule.ID)
		existing.Risk = domain.HigherRisk(existing.Risk, candidate.Risk)
		existing.Requires = mergeRequires(existing.Requires, rule.Requires)
		return
	}
	candidate.Requires = cloneRequires(rule.Requires)
	candidates[candidate.ID] = &candidate
}

func cloneRequires(requires domain.Requires) domain.Requires {
	return domain.Requires{
		Elevation: requires.Elevation,
		AppClosed: append([]string(nil), requires.AppClosed...),
	}
}

func mergeRequires(a, b domain.Requires) domain.Requires {
	merged := domain.Requires{Elevation: a.Elevation || b.Elevation}
	seen := make(map[string]bool, len(a.AppClosed)+len(b.AppClosed))
	for _, app := range append(append([]string(nil), a.AppClosed...), b.AppClosed...) {
		if !seen[app] {
			seen[app] = true
			merged.AppClosed = append(merged.AppClosed, app)
		}
	}
	sort.Strings(merged.AppClosed)
	return merged
}

func candidateID(scope domain.Scope, path string) string {
	sum := sha256.Sum256([]byte(string(scope) + "\x00" + paths.Key(path)))
	return "cand_" + hex.EncodeToString(sum[:8])
}
