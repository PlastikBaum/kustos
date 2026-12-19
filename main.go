package main

import (
	"embed"
	"log"
	"os"

	"github.com/wailsapp/wails/v3/pkg/application"

	appcore "kustos/internal/app"
)

//go:embed all:frontend/dist
var assets embed.FS

// colorRef builds a Windows COLORREF value (0x00BBGGRR).
func colorRef(r, g, b uint32) *uint32 {
	value := r | g<<8 | b<<16
	return &value
}

func main() {
	if len(os.Args) == 3 && os.Args[1] == "--elevated-job" {
		if err := appcore.RunElevationJob(os.Args[2]); err != nil {
			log.Fatalf("run elevated job: %v", err)
		}
		return
	}

	service, err := appcore.NewLocal()
	if err != nil {
		log.Fatalf("load Kustos and local settings: %v", err)
	}

	windowsOptions := application.WindowsOptions{}
	if os.Getenv("KUSTOS_WEBVIEW_DEBUG") == "1" {
		windowsOptions.AdditionalBrowserArgs = []string{
			"--remote-debugging-port=9222",
			"--remote-allow-origins=*",
		}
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
		Windows: windowsOptions,
	})

	applicationInstance.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:            "Kustos",
		Width:            1280,
		Height:           820,
		MinWidth:         960,
		MinHeight:        640,
		Frameless:        true,
		BackgroundColour: application.NewRGB(13, 16, 20),
		URL:              "/",
		Windows: application.WindowsWindow{
			Theme: application.Dark,
			CustomTheme: application.ThemeSettings{
				DarkModeActive: &application.WindowTheme{
					TitleBarColour:  colorRef(11, 14, 18),
					TitleTextColour: colorRef(238, 242, 246),
					BorderColour:    colorRef(26, 32, 41),
				},
				DarkModeInactive: &application.WindowTheme{
					TitleBarColour:  colorRef(11, 14, 18),
					TitleTextColour: colorRef(154, 165, 180),
					BorderColour:    colorRef(26, 32, 41),
				},
			},
		},
	})

	if err := applicationInstance.Run(); err != nil {
		log.Fatal(err)
	}
}
