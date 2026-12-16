import { isDeviceMark } from "./deviceStyles.js";

// Replace only sheets that actually returned counted geometry. An empty or
// failed result is not permission to erase a prior estimate. Keep decisions
// and manual work, which may have been entered while the scan was running.
export function mergeAiScan(current = [], incoming = [], diagnostics = [], trade) {
  const successful = new Set(diagnostics
    .filter((sheet) => sheet.scanned && sheet.acceptedDevices > 0 && !sheet.geometryError && !sheet.rasterError)
    .map((sheet) => Number(sheet.page)));
  const scanned = new Set(diagnostics.filter((sheet) => sheet.scanned).map((sheet) => Number(sheet.page)));
  const protectedMark = (mark) => mark.source !== "ai" || mark.trade !== trade
    || mark.correction || mark.reviewStatus === "rejected" || mark.reviewedByUser;
  const kept = current.filter((mark) => protectedMark(mark) || !successful.has(Number(mark.sheet)));
  const sameDevice = (a, b) => {
    if (!isDeviceMark(a) || !isDeviceMark(b) || Number(a.sheet) !== Number(b.sheet)
      || (a.trade && b.trade && a.trade !== b.trade)) return false;
    const distance = Math.hypot(Number(a.x) - Number(b.x), Number(a.y) - Number(b.y));
    return distance < 0.28;
  };
  const added = incoming.filter((mark) => {
    const sheet = Number(mark.sheet);
    if (!scanned.has(sheet)) return false;
    if (!successful.has(sheet) && !isDeviceMark(mark)) return false;
    return !kept.some((existing) => (mark.id && existing.id === mark.id) || sameDevice(existing, mark));
  });
  return [...kept, ...added];
}
