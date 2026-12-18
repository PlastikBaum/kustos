import { KustosService } from "../../bindings/kustos";
import type { Info, PresetSummary } from "../../bindings/kustos/internal/app/models";

export type { Info, PresetSummary };

/**
 * The only module allowed to import generated Wails bindings.
 * UI code depends on this facade so it can be tested with a mock later.
 */
export const bridge = {
  info: () => KustosService.Info(),
  listPresets: () => KustosService.ListPresets(),
};
