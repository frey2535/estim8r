export const DEFAULT_VISIBLE_TOTALS = {
  material: true,
  rentalEquipment: true,
  rentalEquipmentMarkup: false,
  materialMarkup: false,
  labor: true,
  manHours: false,
  contingency: false,
  overhead: false,
  profit: false,
  bondInsurance: false,
  total: true,
};

export const TOTAL_OPTIONS = [
  { key: "material", label: "Material Total" },
  { key: "rentalEquipment", label: "Rental Equipment" },
  { key: "rentalEquipmentMarkup", label: "Rental equipment markup" },
  { key: "materialMarkup", label: "Material markup" },
  { key: "labor", label: "Labor Total" },
  { key: "manHours", label: "Total Man-hours" },
  { key: "contingency", label: "Contingency" },
  { key: "overhead", label: "Overhead" },
  { key: "profit", label: "Profit" },
  { key: "bondInsurance", label: "Bond / Insurance" },
  { key: "total", label: "Total" },
];

/**
 * @param {any} estimate
 */
export function resolveVisibleTotals(estimate) {
  return { ...DEFAULT_VISIBLE_TOTALS, ...(estimate?.visibleTotals || {}) };
}

/**
 * @param {any} estimate
 */
export function includeTotalsCard(estimate) {
  return estimate?.includeTotalsCard === true;
}

/**
 * @param {any} estimate
 * @param {any} moneyTotals
 */
export function visibleTotalRows(estimate, moneyTotals) {
  const visible = resolveVisibleTotals(estimate);
  return TOTAL_OPTIONS
    .filter((option) => visible[option.key])
    .map((option) => ({
      key: option.key,
      label: option.label,
      unit: option.key === "manHours" ? "hrs" : "currency",
      value: option.key === "manHours"
        ? Number(moneyTotals?.hours) || 0
        : option.key === "rentalEquipment" && !visible.rentalEquipmentMarkup
        ? (Number(moneyTotals?.rentalEquipment) || 0) + (Number(moneyTotals?.rentalEquipmentMarkup) || 0)
        : Number(moneyTotals?.[option.key]) || 0,
    }));
}

/**
 * @param {any} line
 * @param {any} estimate
 */
export function lineIncluded(line, estimate) {
  if (!estimate?.itemized) return true;
  return line?.included !== false;
}

/**
 * @param {any} estimate
 */
export function includedLines(estimate) {
  return (estimate?.lines || []).filter((line) => lineIncluded(line, estimate));
}

/**
 * @param {any} lines
 * @param {any} included
 */
export function setAllLinesIncluded(lines, included) {
  return (lines || []).map((line) => ({ ...line, included: Boolean(included) }));
}
