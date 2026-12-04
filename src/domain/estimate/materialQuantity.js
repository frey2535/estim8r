/** @param {any} line */
export function purchasePackage(line) {
  const pack = line?.purchasePackage;
  const size = Number(pack?.size);
  return ["REEL", "BOX", "BUNDLE", "STICK"].includes(pack?.unit) && Number.isFinite(size) && size > 0 ? { unit: pack.unit, size } : null;
}
/** @param {any} line */
export function materialQuantity(line) {
  const value = line?.materialQuantity;
  const qty = Number(value == null || value === "" ? line?.quantity : value);
  const required = Number.isFinite(qty) ? Math.max(0, qty) : 0;
  const pack = purchasePackage(line);
  return pack ? Math.ceil(required / pack.size) * pack.size : required;
}
/** @param {any} line */
export function materialQuoteQuantity(line) {
  const pack = purchasePackage(line);
  return pack ? materialQuantity(line) / pack.size : materialQuantity(line);
}

/** @param {any} line */
export function estimateRentalEquipmentCost(line) {
  if (line?.itemType !== "Rental Equipment") return 0;
  const positive = value => Math.max(0, Number(value) || 0);
  return positive(line.quantity) * positive(line.rentalDays) * positive(line.materialUnitCost) + positive(line.deliveryFee) + positive(line.pickupFee);
}
export function estimateMaterialCost(line) {
  if (line?.itemType === "Rental Equipment") return 0;
  return materialQuantity(line) * (Number(line?.materialUnitCost) || 0);
}
