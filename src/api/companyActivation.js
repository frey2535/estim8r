/**
 * @param {{ code?: string; message?: string; status?: number }} error
 */
export function isSkippableCompanyActivationError(error) {
  if (!error) return false;
  const code = String(error.code || "");
  const message = String(error.message || "");
  const status = Number(error.status) || 0;
  if (status === 404 || code === "PGRST202") return true;
  if (code === "42883" || message.includes("min(uuid)")) return true;
  return false;
}