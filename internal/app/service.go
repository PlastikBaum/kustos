// Package app contains Kustos application use cases and UI-agnostic DTOs.
package app

import (
	"context"
	"errors"
	"path/filepath"
	"runtime"
	"sort"
	"sync"

	"kustos/internal/domain"
	"kustos/internal/engine"
	"kustos/internal/engine/policy"
	"kustos/internal/engine/protect"
	scanengine "kustos/internal/engine/scan"
	"kustos/internal/kernel"
	"kustos/internal/platform/local"
	windowsplatform "kustos/internal/platform/windows"
	"kustos/internal/store"
	"kustos/internal/version"
	"kustos/presets"
)

const (
	Name        = "Kustos"
	Description = "A careful custodian for your disk."
	RuleSystem  = "Regelwerk"
)

// Info is the application summary exposed to hosts.
type Info struct {
	Name        string `json:"name"`
	Version     string `json:"version"`
	Commit      string `json:"commit"`
	BuildDate   string `json:"buildDate"`
	Description string `json:"description"`
	RuleSystem  string `json:"ruleSystem"`
	OS          string `json:"os"`
	Arch        string `json:"arch"`
	GoVersion   string `json:"goVersion"`
	PresetCount int    `json:"presetCount"`
	RuleCount   int    `json:"ruleCount"`
	Elevated    bool   `json:"elevated"`
}

// PresetSummary is the lightweight form of a preset used by list views.
type PresetSummary struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Version     string `json:"version"`
	Description string `json:"description"`
	RuleCount   int    `json:"ruleCount"`
}

// Service is the application layer. Hosts (Wails, CLI) call it; it does not
// depend on Wails or any UI framework.
type Service struct {
	presets        []domain.Preset
	scans          *ScanManager
	plans          PlanStore
	planner        *PlanManager
	authorizer     *Authorizer
	policyResolver *policy.Resolver
	policySnapshot policy.Snapshot

	settingsStore   *store.Store
	settings        store.Settings
	settingsMu      sync.RWMutex
	policySignature string

	journal    ExecutionJournal
	executor   *QuarantineExecutor
	cancels    *kernel.CancelHub
	events     kernel.EventSink
	eventsMu   sync.RWMutex
	diskWalker kernel.DiskWalker
	online     OnlineProvider
	onlineMu   sync.RWMutex
}

// New loads the embedded Regelwerk presets and resolves the default policy.
// It is the deterministic, in-memory constructor used by tests and callers
// that explicitly do not want local settings.
func New() (*Service, error) {
	loaded, err := presets.LoadBuiltin()
	if err != nil {
		return nil, err
	}
	return newService(loaded, store.DefaultSettings(), nil)
}

// NewLocal loads embedded presets plus persisted user settings from the local
// data directory. Desktop hosts should use this constructor.
func NewLocal() (*Service, error) {
	st, err := store.OpenDefault()
	if err != nil {
		return nil, err
	}
	return NewWithStore(st)
}

// NewWithStore loads settings from an explicit store and applies the persisted
// rule overrides to the policy and scanner. It is useful for tests and future
// profile/data-directory selection.
func NewWithStore(st *store.Store) (*Service, error) {
	if st == nil {
		return nil, errors.New("settings store is required")
	}
	loaded, err := presets.LoadWithUser(st)
	if err != nil {
		return nil, err
	}
	settings, err := st.LoadSettings()
	if err != nil {
		return nil, err
	}
	return newService(loaded, settings, st)
}

func newService(loaded []domain.Preset, settings store.Settings, settingsStore *store.Store) (*Service, error) {
	settings = settings.Clone()
	resolver := policy.New(loaded)
	resolved, err := resolver.Resolve(settings.RuleOverrides)
	if err != nil {
		return nil, err
	}
	signature, err := policySignature(resolved, settings)
	if err != nil {
		return nil, err
	}
	service := &Service{
		presets:         loaded,
		policyResolver:  resolver,
		policySnapshot:  resolved,
		settingsStore:   settingsStore,
		settings:        settings,
		policySignature: signature,
		cancels:         kernel.NewCancelHub(),
		events:          kernel.NoopEventSink{},
		diskWalker:      kernel.LocalDiskWalker{},
		online:          OfflineProvider{},
	}
	if settingsStore != nil {
		service.plans = NewFilePlanStore(settingsStore, service.currentPolicySignature)
	} else {
		service.plans = NewMemoryPlanStore()
	}
	scanner := scannerForSettings(settings, resolved)
	scans := NewScanManager(scanner, local.SystemClock{}, nil)
	scans.SetScannerAndPolicy(scanner, resolved.Versions, signature)
	if settingsStore != nil {
		archive := newFileScanArchive(settingsStore)
		scans.SetArchive(archive)
		scans.SetLazyRestore(func() {
			if entries, err := archive.LoadIndex(); err == nil && len(entries) > 0 {
				scans.RestoreIndex(entries)
			}
		})
		go scans.ensureRestored()
	}
	service.scans = scans
	service.planner = NewPlanManager(scans, service.plans, local.SystemClock{}, nil, PlanEnvironment{
		FS:                 local.FileSystem{},
		Process:            local.Process{},
		Protection:         protect.Default(),
		ProtectionProvider: service.currentProtection,
		PolicySignature:    service.currentPolicySignature,
	})
	service.authorizer = NewAuthorizer(service.plans, local.SystemClock{}, nil)
	service.authorizer.SetConfirmationLevelProvider(service.currentConfirmationLevel)
	if settingsStore != nil {
		journal := NewFileJournal(settingsStore)
		executor, err := NewQuarantineExecutor(QuarantineExecutorOptions{
			Plans:           service.plans,
			Authorizer:      service.authorizer,
			FS:              local.FileSystem{},
			Process:         local.Process{},
			Actions:         local.FileActions{},
			Journal:         journal,
			Clock:           local.SystemClock{},
			Protection:      service.currentProtection,
			PolicySignature: service.currentPolicySignature,
			Strategy:        service.currentExecutionStrategy,
			Elevated:        windowsplatform.IsElevated,
			QuarantineRoot:  filepath.Join(settingsStore.Dir(), "quarantine"),
		})
		if err != nil {
			return nil, err
		}
		service.journal = journal
		service.executor = executor
	}
	return service, nil
}

func (s *Service) currentPolicySignature() string {
	s.settingsMu.RLock()
	defer s.settingsMu.RUnlock()
	return s.policySignature
}

func (s *Service) currentConfirmationLevel() string {
	s.settingsMu.RLock()
	defer s.settingsMu.RUnlock()
	return s.currentConfirmationLevelLocked()
}

func (s *Service) currentExecutionStrategy() string {
	s.settingsMu.RLock()
	defer s.settingsMu.RUnlock()
	if s.settings.ExecutionStrategy == "" {
		return store.ExecutionStrategyQuarantine
	}
	return s.settings.ExecutionStrategy
}

func (s *Service) currentQuarantineRetentionDays() int {
	s.settingsMu.RLock()
	defer s.settingsMu.RUnlock()
	return s.settings.QuarantineRetentionDays
}

func (s *Service) currentProtection() *protect.Policy {
	s.settingsMu.RLock()
	defer s.settingsMu.RUnlock()
	return protectionForSettings(s.settings)
}

func protectionForSettings(settings store.Settings) *protect.Policy {
	return protect.Default().WithExtensions(settings.ProtectedExtensions)
}

func scannerForSettings(settings store.Settings, resolved policy.Snapshot) *scanengine.Scanner {
	return scanengine.NewWithRoots(
		local.FileSystem{},
		local.SystemClock{},
		resolved.Presets,
		protectionForSettings(settings),
		settings.ScanRoots,
	)
}

// StartScan starts a read-only scan session.
func (s *Service) StartScan(request ScanStartRequest) (ScanStartResult, error) {
	return s.scans.Start(request)
}

// GetScanPage returns a bounded page of a scan session.
func (s *Service) GetScanPage(request ScanPageRequest) (ScanPage, error) {
	return s.scans.GetPage(request)
}

// SelectScanCandidates resolves matching candidate IDs across an entire scan session.
func (s *Service) SelectScanCandidates(request ScanSelectRequest) (ScanSelectResult, error) {
	return s.scans.SelectCandidates(request)
}

// CancelScan requests cancellation of a running scan session.
func (s *Service) CancelScan(scanID string) error {
	return s.scans.Cancel(scanID)
}

// BuildPlan freezes the selected candidates into an immutable plan.
func (s *Service) BuildPlan(request engine.PlanRequest) (domain.Plan, error) {
	return s.planner.Build(context.Background(), request)
}

// GetPlan returns an immutable plan by ID.
func (s *Service) GetPlan(planID string) (domain.Plan, error) {
	return s.plans.Get(planID)
}

// DiscardPlan removes a stored unreviewed plan by ID without touching files or journals.
func (s *Service) DiscardPlan(planID string) error {
	return s.plans.Delete(planID)
}

// PlanChallenge issues a confirmation phrase for a plan.
func (s *Service) PlanChallenge(planID string) (string, error) {
	return s.authorizer.Challenge(context.Background(), planID)
}

// ConfirmPlan validates the typed challenge and returns a single-use token.
// The token cannot execute anything until the executor stage exists.
func (s *Service) ConfirmPlan(planID, answer string) (string, error) {
	return s.authorizer.Confirm(context.Background(), planID, answer)
}

// Info returns a summary of the current build and rule set.
func (s *Service) Info() Info {
	rules := 0
	for _, preset := range s.presets {
		rules += len(preset.Rules)
	}
	return Info{
		Name:        Name,
		Version:     version.Version,
		Commit:      version.Commit,
		BuildDate:   version.BuildDate,
		Description: Description,
		RuleSystem:  RuleSystem,
		OS:          runtime.GOOS,
		Arch:        runtime.GOARCH,
		GoVersion:   runtime.Version(),
		PresetCount: len(s.presets),
		RuleCount:   rules,
		Elevated:    windowsplatform.IsElevated(),
	}
}

// ListPresets returns the loaded presets in stable order.
func (s *Service) ListPresets() []PresetSummary {
	summaries := make([]PresetSummary, 0, len(s.presets))
	for _, preset := range s.presets {
		summaries = append(summaries, PresetSummary{
			ID:          preset.ID,
			Name:        preset.Name,
			Version:     preset.Version,
			Description: preset.Description,
			RuleCount:   len(preset.Rules),
		})
	}
	sort.Slice(summaries, func(i, j int) bool { return summaries[i].ID < summaries[j].ID })
	return summaries
}

// VolumeUsage describes storage capacity for one mounted drive.
type VolumeUsage = windowsplatform.VolumeUsage

// ListVolumes returns capacity statistics for mounted drives.
func (s *Service) ListVolumes() ([]VolumeUsage, error) {
	return windowsplatform.ListVolumeUsage()
}

// OpenDataFolder opens the local Kustos data directory in Windows Explorer.
func (s *Service) OpenDataFolder() error {
	if s.settingsStore == nil || s.settingsStore.Dir() == "" {
		return errors.New("no local data folder is configured for this session")
	}
	return windowsplatform.OpenFolder(s.settingsStore.Dir())
}

// RevealPath selects a local file or folder in Windows Explorer.
func (s *Service) RevealPath(path string) error {
	return windowsplatform.RevealPath(path)
}

// SetOnlineProvider replaces the optional online adapter. Passing nil resets
// Kustos to the default local-only OfflineProvider.
func (s *Service) SetOnlineProvider(provider OnlineProvider) {
	s.onlineMu.Lock()
	defer s.onlineMu.Unlock()
	if provider == nil {
		s.online = OfflineProvider{}
		return
	}
	s.online = provider
}

// OnlineStatus returns the current status of the optional online extension.
func (s *Service) OnlineStatus() OnlineStatus {
	s.onlineMu.RLock()
	provider := s.online
	s.onlineMu.RUnlock()
	if provider == nil {
		return OfflineProvider{}.Status(context.Background())
	}
	return provider.Status(context.Background())
}

// SetEventSink registers the host-agnostic kernel EventSink used to stream
// scan, disk analysis, and execution progress events to desktop, CLI, or test hosts.
func (s *Service) SetEventSink(sink kernel.EventSink) {
	s.eventsMu.Lock()
	if sink == nil {
		sink = kernel.NoopEventSink{}
	}
	s.events = sink
	s.eventsMu.Unlock()
	if s.scans != nil {
		s.scans.SetProgressHook(func(ev ScanProgressEvent) {
			s.emitEvent("kustos:scan-progress", ev)
		})
	}
}

func (s *Service) emitEvent(topic string, payload any) {
	s.eventsMu.RLock()
	sink := s.events
	s.eventsMu.RUnlock()
	if sink != nil {
		sink.Emit(topic, payload)
	}
}

// SetDiskWalker replaces the read-only DiskWalker port used by Disk Storage
// Analysis (for example to plug in an elevated NTFS $MFT or fake test walker).
func (s *Service) SetDiskWalker(walker kernel.DiskWalker) {
	if walker == nil {
		walker = kernel.LocalDiskWalker{}
	}
	s.diskWalker = walker
}

// SetScanProgressHook forwards throttled scan progress events to desktop hosts.
func (s *Service) SetScanProgressHook(fn func(ScanProgressEvent)) {
	if s.scans != nil {
		s.scans.SetProgressHook(fn)
	}
}
