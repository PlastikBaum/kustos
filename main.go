package main

import (
	"embed"
	"log"

	"github.com/wailsapp/wails/v3/pkg/application"

	appcore "kustos/internal/app"
)

//go:embed all:frontend/dist
var assets embed.FS

func main() {
	service, err := appcore.New()
	if err != nil {
		log.Fatalf("load Regelwerk presets: %v", err)
	}

	applicationInstance := application.New(application.Options{
		Name:        appcore.Name,
		Description: appcore.Description,
		Services: []application.Service{
			application.NewService(NewKustosService(service)),
		},
		Assets: application.AssetOptions{
			Handler: application.AssetFileServerFS(assets),
		},
		Mac: application.MacOptions{
			ApplicationShouldTerminateAfterLastWindowClosed: true,
		},
	})

	applicationInstance.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:            "Kustos",
		Width:            1280,
		Height:           820,
		BackgroundColour: application.NewRGB(13, 16, 20),
		URL:              "/",
	})

	if err := applicationInstance.Run(); err != nil {
		log.Fatal(err)
	}
}
