import { clearTemplateStore, deleteCalibrationTemplates, loadCalibrationTemplates } from "../calibration-storage";
import type { CalibrationTemplate } from "../vision-types";
import { STEPS } from "./descriptor";
import { LEGACY_ROW_VALUES } from "./validate";

/**
 * Bridge to signs taught in the original personal-sign panel. Its database stays the source
 * of truth for those recordings: Adapt copies them, never rewrites them, and a deletion on
 * either side reaches the other.
 */
export interface LegacySource {
  load(): Promise<CalibrationTemplate[]>;
  remove(ids: string[]): Promise<void>;
  clear(): Promise<void>;
}
export const legacySource: LegacySource = {
  load: loadCalibrationTemplates, remove: deleteCalibrationTemplates, clear: clearTemplateStore,
};

/** Keep only the hand values. The old rows also held face and full-body points Adapt does not use. */
export function legacyHandRows(template: CalibrationTemplate) {
  const rows = new Float32Array(STEPS * LEGACY_ROW_VALUES);
  template.frames.forEach((row, t) => rows.set(row.slice(0, LEGACY_ROW_VALUES), t * LEGACY_ROW_VALUES));
  return rows;
}

/** The original panel asked for a 640x480 camera for ASL and 1280x720 for every other language. */
export const legacyAspect = (language: string) => language === "asl" ? 4 / 3 : 16 / 9;
