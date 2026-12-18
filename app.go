package main

import "kustos/internal/app"

// KustosService is the thin Wails binding facade. All behaviour lives in the
// application, engine and platform layers; this type only exposes DTOs.
type KustosService struct {
	service *app.Service
}

func NewKustosService(service *app.Service) *KustosService {
	return &KustosService{service: service}
}

// Info returns the application build and rule-set summary.
func (k *KustosService) Info() app.Info {
	return k.service.Info()
}

// ListPresets returns the installed Regelwerk presets.
func (k *KustosService) ListPresets() []app.PresetSummary {
	return k.service.ListPresets()
}

// StartScan starts a read-only scan session.
func (k *KustosService) StartScan(request app.ScanStartRequest) (app.ScanStartResult, error) {
	return k.service.StartScan(request)
}

// GetScanPage returns a paged view of a scan session.
func (k *KustosService) GetScanPage(request app.ScanPageRequest) (app.ScanPage, error) {
	return k.service.GetScanPage(request)
}

// CancelScan requests cancellation of a running scan session.
func (k *KustosService) CancelScan(scanID string) error {
	return k.service.CancelScan(scanID)
}
