import { KustosService } from "../../bindings/kustos";
import type {
  Info,
  PresetSummary,
  ScanPage,
  ScanPageRequest,
  ScanStartRequest,
  ScanStartResult,
} from "../../bindings/kustos/internal/app/models";
import type { Plan } from "../../bindings/kustos/internal/domain/models";
import type { PlanRequest } from "../../bindings/kustos/internal/engine/models";

export type {
  Info,
  Plan,
  PlanRequest,
  PresetSummary,
  ScanPage,
  ScanPageRequest,
  ScanStartRequest,
  ScanStartResult,
};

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
  buildPlan: (request: PlanRequest) => KustosService.BuildPlan(request),
  getPlan: (planID: string) => KustosService.GetPlan(planID),
  planChallenge: (planID: string) => KustosService.PlanChallenge(planID),
  confirmPlan: (planID: string, answer: string) => KustosService.ConfirmPlan(planID, answer),
};
