import { KustosService } from "../../bindings/kustos";
import type {
  Info,
  PresetSummary,
  ScanPage,
  ScanPageRequest,
  ScanStartRequest,
  ScanStartResult,
} from "../../bindings/kustos/internal/app/models";

export type { Info, PresetSummary, ScanPage, ScanPageRequest, ScanStartRequest, ScanStartResult };

/**
 * The only module allowed to import generated Wails bindings.
 * UI code depends on this facade so it can be tested with a mock later.
 */
export const bridge = {
  info: () => KustosService.Info(),
  listPresets: () => KustosService.ListPresets(),
  startScan: (request: ScanStartRequest) => KustosService.StartScan(request),
  getScanPage: (request: ScanPageRequest) => KustosService.GetScanPage(request),
  cancelScan: (scanID: string) => KustosService.CancelScan(scanID),
};
