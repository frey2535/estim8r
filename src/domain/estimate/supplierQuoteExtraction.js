import { normalizeSupplierUnit, parseSupplierPriceCsv } from "./supplierPriceIntelligence.js";

function inferQuoteUnit(value) {
  const matches = [...String(value).matchAll(/\b(EA|EACH|PCS|PC|LF|FT|FEET|LINEAR FEET|LINEAR FOOT|C|M|REEL|ROLL|BOX|PK|PAIR|SET)\b/gi)];
  return matches.length ? normalizeSupplierUnit(matches[matches.length - 1][1]) : "";
}

function parseAmount(value) {
  const cleaned = String(value ?? "").replace(/[$,]/g, "").trim();
  if (!cleaned || !/^-?\d+(?:\.\d{1,4})?$/.test(cleaned)) return null;
  const amount = Number(cleaned);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

function parseDelimitedRow(line) {
  const separator = line.includes("\t") ? "\t" : line.includes("|") ? "|" : null;
  return separator ? line.split(separator).map((cell) => cell.trim()) : null;
}

export function parseSupplierQuoteText(text, { supplier = "", effectiveDate = "", reference = "" } = {}) {
  const raw = String(text || "").replace(/\u0000/g, "");
  if (/^\s*(?:[^\n]*,){2,}[^\n]*/m.test(raw) && /part number|catalog|sku|unit price|description/i.test(raw.slice(0, 3000))) {
    const csvRows = parseSupplierPriceCsv(raw, { supplier, effectiveDate, reference });
    if (csvRows.length) return csvRows;
  }

  const lines = raw.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const headerIndex = lines.findIndex((line) => /(?:part|item|catalog|sku).*(?:description|qty|quantity).*(?:unit|uom|price)|(?:description).*(?:part|item).*(?:qty|quantity).*(?:price)/i.test(line));
  let columns = null;
  let delimiter = null;
  if (headerIndex >= 0) {
    delimiter = lines[headerIndex].includes("\t") ? "\t" : lines[headerIndex].includes("|") ? "|" : null;
    if (delimiter) {
      const header = lines[headerIndex].split(delimiter).map((cell) => cell.toLowerCase().replace(/[^a-z0-9 ]/g, "").trim());
      const find = (...names) => header.findIndex((cell) => names.some((name) => cell === name || cell.includes(name)));
      columns = {
        part: find("part number", "catalog number", "sku", "item number", "item"),
        description: find("description", "product"),
        quantity: find("quantity", "qty"),
        unit: find("unit of measure", "uom", "unit"),
        unitPrice: find("unit price", "net price", "each price", "price"),
        extended: find("extended price", "extended amount", "line total", "total"),
      };
    }
  }

  const rows = [];
  const start = columns ? headerIndex + 1 : 0;
  for (const line of lines.slice(start)) {
    const cells = delimiter ? parseDelimitedRow(line) : null;
    let model = "";
    let description = "";
    let quantity = null;
    let unit = "";
    let unitCost = null;
    let extendedPrice = null;
    if (cells && columns) {
      model = cells[columns.part] || "";
      description = cells[columns.description] || "";
      quantity = parseAmount(cells[columns.quantity]);
      unit = inferQuoteUnit(cells[columns.unit] || "");
      unitCost = parseAmount(cells[columns.unitPrice]);
      extendedPrice = parseAmount(cells[columns.extended]);
    } else {
      const part = line.match(/\b(?=[A-Z0-9._/-]{4,}\b)(?=[A-Z0-9._/-]*\d)[A-Z0-9][A-Z0-9._/-]{3,}\b/);
      if (!part) continue;
      model = part[0];
      const unitMatch = line.match(/\b(EA|EACH|PCS|PC|LF|FT|FEET|REEL|ROLL|BOX|PK|PAIR|SET)\b/i);
      unit = unitMatch ? inferQuoteUnit(unitMatch[0]) : "";
      const amounts = [...line.matchAll(/(?:\$\s*)?([0-9]{1,7}(?:,[0-9]{3})*(?:\.\d{2,4})?)/g)]
        .map((match) => ({ value: parseAmount(match[1]), index: match.index }))
        .filter((match) => match.value !== null);
      if (!amounts.length) continue;
      // Without column boundaries, a row with multiple amounts is ambiguous; do not guess which is unit vs extended.
      if (amounts.length > 1) continue;
      unitCost = amounts[0].value;
      description = line.slice(0, amounts[0].index).replace(model, "").replace(/[|,;\s-]+$/, "").trim();
      const qtyMatch = line.match(/\b(?:qty|quantity)\s*[: ]\s*(\d+(?:\.\d+)?)\b/i);
      quantity = qtyMatch ? parseAmount(qtyMatch[1]) : null;
    }
    if (!model || unitCost === null || !unit) continue;
    rows.push({
      id: "quote-row-" + rows.length,
      model: model.trim(),
      description: description.trim(),
      quantity,
      unit,
      unitCost,
      extendedPrice,
      supplier,
      effectiveDate,
      reference,
      needsReview: false,
      sourceText: line,
    });
  }
  return rows;
}
