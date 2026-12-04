function clean(value) { return String(value ?? "").trim(); }
function key(value) { return clean(value).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); }
export function normalizeSupplierUnit(value) {
  const raw = clean(value).toUpperCase().replace(/\\s+/g, " ");
  return ({ EACH:"EA", EACHES:"EA", PCS:"EA", PC:"EA", FT:"LF", FEET:"LF", "LINEAR FOOT":"LF", "LINEAR FEET":"LF", THOUSAND:"M", HUNDRED:"C", ROLL:"REEL", ROLLS:"REEL", BOXES:"BOX" })[raw] || raw;
}

function money(value) { if (!clean(value)) return null; const n = Number(clean(value).replace(/[$,]/g, "")); return Number.isFinite(n) && n >= 0 ? n : null; }

/**
 * @param {any} text
 * @param {Record<string, any>} supplier
 */
export function parseSupplierPriceCsv(text, { supplier = "", effectiveDate = "", reference = "" } = {}) {
  const rows = parseCsv(text);
  if (rows.length < 2) return [];
  const headers = rows[0].map(key);
  const col = (...names) => headers.findIndex((h) => names.includes(h));
  const description = col("description", "item description", "product description", "item");
  const model = col("model", "model number", "catalog", "catalog number", "sku", "part number");
  const price = col("price", "unit price", "unit cost", "cost", "net price", "each price");
  const unit = col("unit", "uom", "unit of measure", "selling unit", "price unit");
  const quantity = col("quantity", "qty", "quoted quantity", "order quantity");
  const unitPrice = col("unit price", "unit cost", "net unit price", "each price", "price per unit");
  const extended = col("extended price", "extended amount", "line total", "total price", "amount");
  if (price < 0 || (description < 0 && model < 0)) throw new Error("CSV needs a description or model/SKU column and a unit price/cost column.");
  return rows.slice(1).map((row, index) => ({
    id: "supplier-price-" + index + "-" + key(row[model] || row[description]),
    supplier: clean(supplier),
    effectiveDate: clean(effectiveDate),
    reference: clean(reference),
    description: description >= 0 ? clean(row[description]) : "",
    model: model >= 0 ? clean(row[model]) : "",
    unit: unit >= 0 ? normalizeSupplierUnit(row[unit]) : "",
    quantity: quantity >= 0 ? money(row[quantity]) : null,
    unitCost: money(row[unitPrice >= 0 ? unitPrice : price]),
    extendedPrice: extended >= 0 ? money(row[extended]) : null,
  })).filter((row) => row.unitCost != null && (row.description || row.model));
}

/**
 * @param {any} line
 * @param {any} priceRows
 */
export function matchSupplierPrices(line, priceRows = []) {
  const model = key(line?.model || line?.modelNumber || line?.catalogNumber);
  const description = key(line?.description);
  return priceRows.map((row) => {
    const rowModel = key(row.model);
    const rowDescription = key(row.description);
    let score = 0;
    if (model && rowModel && model === rowModel) score = 100;
    else if (model && rowModel && (model.includes(rowModel) || rowModel.includes(model))) score = 90;
    else if (description && rowDescription && description === rowDescription) score = 80;
    else if (description && rowDescription) {
      const words = new Set(description.split(" ").filter((word) => word.length > 2));
      const other = new Set(rowDescription.split(" ").filter((word) => word.length > 2));
      const overlap = [...words].filter((word) => other.has(word)).length;
      score = Math.round(70 * overlap / Math.max(words.size, other.size, 1));
    }
    return { ...row, matchScore: score };
  }).filter((row) => row.matchScore >= 35).sort((a, b) => b.matchScore - a.matchScore || a.unitCost - b.unitCost);
}

/**
 * @param {any} line
 * @param {any} supplierBooks
 */
export function supplierComparison(line, supplierBooks = []) {
  return supplierBooks.flatMap((book) => matchSupplierPrices(line, book.rows || []).map((row) => ({
    ...row,
    supplier: row.supplier || book.supplier || "",
    effectiveDate: row.effectiveDate || book.effectiveDate || "",
    reference: row.reference || book.reference || "",
  }))).sort((a, b) => b.matchScore - a.matchScore || a.unitCost - b.unitCost);
}

function parseCsv(text) {
  const rows = []; let row = []; let cell = ""; let quoted = false;
  for (let i = 0; i < String(text).length; i += 1) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') { cell += '"'; i += 1; } else quoted = !quoted;
    } else if (ch === "," && !quoted) { row.push(cell); cell = ""; }
    else if ((ch === "\n" || ch === "\r") && !quoted) {
      if (ch === "\r" && text[i + 1] === "\n") i += 1;
      row.push(cell); if (row.some((v) => clean(v))) rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  row.push(cell); if (row.some((v) => clean(v))) rows.push(row);
  return rows;
}

/** Exact part and compatible pricing unit only; never apply fuzzy matches automatically. */
export function exactQuoteOffer(line, rows) {
  const part = clean(line.model || line.modelNumber || line.catalogNumber).toUpperCase();
  const normalizeUnit = normalizeSupplierUnit;
  const unit = normalizeUnit(line.unit);
  if (!part || !unit) return null;
  const matches = rows.filter(row => clean(row.model).toUpperCase() === part && normalizeUnit(row.unit) === unit && row.unitCost != null);
  return matches.length === 1 ? matches[0] : null;
}
