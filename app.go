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
