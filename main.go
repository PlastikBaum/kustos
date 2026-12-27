package main

import (
	"embed"
	"log"
	"os"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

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
	appcore.CleanupPreviousExecutable()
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

	appearance := service.GetAppearance()
	winState := service.GetWindowState()

	bgColour := application.NewRGB(247, 248, 250)
	winTheme := application.Light
	switch appearance.Mode {
	case "blush":
		bgColour = application.NewRGB(248, 239, 242)
		winTheme = application.Light
	case "dark":
		bgColour = application.NewRGB(28, 31, 37)
		winTheme = application.Dark
	}

	startState := application.WindowStateNormal
	if winState.Maximised {
		startState = application.WindowStateMaximised
	}

	mainWindow := applicationInstance.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:            "Kustos",
		Width:            winState.Width,
		Height:           winState.Height,
		MinWidth:         960,
		MinHeight:        640,
		StartState:       startState,
		Frameless:        true,
		BackgroundColour: bgColour,
		URL:              "/",
		Windows: application.WindowsWindow{
			Theme: winTheme,
			CustomTheme: application.ThemeSettings{
				DarkModeActive: &application.WindowTheme{
					TitleBarColour:  colorRef(23, 26, 32),
					TitleTextColour: colorRef(226, 231, 240),
					BorderColour:    colorRef(46, 52, 64),
				},
				DarkModeInactive: &application.WindowTheme{
					TitleBarColour:  colorRef(23, 26, 32),
					TitleTextColour: colorRef(154, 165, 182),
					BorderColour:    colorRef(46, 52, 64),
				},
			},
		},
	})

	mainWindow.OnWindowEvent(events.Common.WindowClosing, func(_ *application.WindowEvent) {
		maximised := mainWindow.IsMaximised()
		w, h := mainWindow.Size()
		if maximised {
			w, h = winState.Width, winState.Height
		}
		_ = service.SaveWindowState(w, h, maximised)
	})

	if err := applicationInstance.Run(); err != nil {
		log.Fatal(err)
	}
}
