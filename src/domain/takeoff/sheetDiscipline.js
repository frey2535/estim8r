export const SHEET_ID_RE = /\b([A-Z]{1,3})[- ]?(\d{1,3})[.-](\d{1,2})[A-Z]?\b/i;
export const COMPACT_SHEET_ID_RE = /\b([A-Z]{1,3})[- ]?(\d{3,4})[A-Z]?\b/i;

const PREFIX_TRADE = {
  e: "electrical",
  el: "electrical",
  ep: "electrical",
  es: "electrical",
  ed: "electrical",
  ee: "electrical",
  fa: "fire-alarm",
  p: "plumbing",
  pl: "plumbing",
  s: "structural",
  st: "structural",
  sf: "structural",
  c: "civil",
  cg: "civil",
  cs: "civil",
  cm: "civil",
  cu: "civil",
  m: "mechanical",
  mh: "mechanical",
  mp: "mechanical",
  h: "hvac",
  hv: "hvac",
  a: "architectural",
  ad: "architectural",
  g: "general",
  fp: "fire-protection",
};

const TITLE_HINTS = [
  { trade: "electrical", re: /\belectrical\b|lighting (?:fixture )?(?:plan|schedule)|power plan|one[\s-]?line|panelboard schedule|site lighting|electrical site/i },
  { trade: "fire-alarm", re: /\bfire[\s-]?alarm\b/i },
  { trade: "plumbing", re: /\bplumbing\b|sanitary waste|domestic water|underslab plumbing|plumbing legend/i },
  { trade: "structural", re: /\bstructural\b|foundation plan|roof framing|framing plan/i },
  { trade: "civil", re: /\bconstruction management\b|grading plan|erosion control|stormwater|site (?:civil )?plan\b/i },
  { trade: "hvac", re: /\bhvac\b/i },
  { trade: "mechanical", re: /\bmechanical\b|ductwork/i },
  { trade: "architectural", re: /\barchitectural\b/i },
];

const RELATED = {
  hvac: ["mechanical"],
  mechanical: ["hvac"],
};

/**
 * @param {any} text
 */
export function parseSheetId(text) {
  const blob = String(text || "").toUpperCase();
  const dotted = blob.match(SHEET_ID_RE);
  if (dotted) return `${dotted[1]}${Number(dotted[2])}.${dotted[3]}`;
  const compact = blob.match(COMPACT_SHEET_ID_RE);
  if (!compact) return "";
  return `${compact[1]}${compact[2]}`;
}

/**
 * @param {any} sheetId
 */
export function electricalSheetLooksLikePlan(sheetId) {
  const raw = String(sheetId || "").toUpperCase();
  if (!/^E[A-Z]*/.test(raw)) return false;
  const dotted = raw.match(/^E[A-Z]*[- ]?(\d{1,3})\.(\d{1,2})/);
  if (dotted) return Number(dotted[1]) >= 1 && Number(dotted[1]) <= 4;
  const compact = raw.match(/^E[A-Z]*[- ]?(\d{3,4})/);
  if (!compact) return false;
  const n = Number(compact[1]);
  return n >= 100 && n < 500;
}

/**
 * @param {any} sheetId
 */
export function tradeFromSheetId(sheetId) {
  const match = String(sheetId || "").toUpperCase().match(/^([A-Z]{1,3})/);
  if (!match) return "";
  return PREFIX_TRADE[match[1].toLowerCase()] || "";
}

/**
 * @param {any} tokens
 */
export function findSheetId(tokens) {
  let best = "";
  let bestScore = -1;
  for (const token of tokens || []) {
    const id = parseSheetId(token.text);
    if (!id) continue;
    const score = (Number(token.x) || 0) + (Number(token.y) || 0);
    if (score > bestScore) {
      best = id;
      bestScore = score;
    }
  }
  return best;
}

function hintTrade(text) {
  const blob = String(text || "");
  if (!blob.trim()) return "";
  for (const row of TITLE_HINTS) {
    if (row.re.test(blob)) return row.trade;
  }
  return "";
}

/**
 * @param {any} text
 * @param {any} tokens
 */
export function classifySheetDiscipline(text, tokens = []) {
  const list = tokens || [];
  const titleTokens = list.filter((token) => (token.x || 0) >= 68 && (token.y || 0) >= 70);
  const titleId = findSheetId(titleTokens.length ? titleTokens : list);
  const fromTitleId = tradeFromSheetId(titleId);
  if (fromTitleId) return fromTitleId;

  const fromTitleHint = hintTrade(titleTokens.map((token) => token.text).join(" "));
  if (fromTitleHint) return fromTitleHint;

  const blob = String(text || "");
  const fromHint = hintTrade(blob);
  if (fromHint) return fromHint;

  return tradeFromSheetId(parseSheetId(blob)) || "unknown";
}

/**
 * @param {any} page
 */
export function pageDiscipline(page) {
  if (page?.discipline) return page.discipline;
  const tokens = page?.tokens || [];
  const text = [page?.sheetId, page?.title, ...tokens.map((token) => token.text)].filter(Boolean).join("\n");
  return classifySheetDiscipline(text, tokens);
}

/**
 * @param {any} page
 * @param {any} trade
 */
export function pageMatchesTrade(page, trade) {
  if (!trade) return true;
  const discipline = pageDiscipline(page);
  if (!discipline || discipline === "unknown") return false;
  if (discipline === trade) return true;
  return (RELATED[trade] || []).includes(discipline);
}

/**
 * @param {any} token
 */
export function isSheetChrome(token, options = {}) {
  const x = Number(token?.x) || 0;
  const y = Number(token?.y) || 0;
  if (options.adaptive === true) return x <= 0.5 || x >= 99.5 || y <= 0.5 || y >= 99.5;
  return (x >= 78 && y >= 78)
    || (x >= 88 && y >= 60)
    || (x >= 86 && y <= 14)
    || y >= 97
    || y <= 3.5
    || x <= 1.5;
}
