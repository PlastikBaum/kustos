import { Window } from "@wailsio/runtime";

/**
 * The only UI-facing wrapper around Wails window controls. Feature code must
 * use this facade instead of importing the runtime directly.
 */
export const windowControls = {
  minimise: () => Window.Minimise(),
  toggleMaximise: () => Window.ToggleMaximise(),
  close: () => Window.Close(),
};
