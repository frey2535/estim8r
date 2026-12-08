import { scopeLaborMatches } from "@/domain/estimate/scopeLaborMatches";
import { formatMoney } from "@/domain/estimate/formatMoney";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { DragDropContext, Draggable, Droppable } from "@hello-pangea/dnd";
import { Plus } from "lucide-react";
import { compositeWage, defaultCrew, SHOP_HOURLY_RATE } from "@/domain/labor/employeeClasses";
import { clearLiveEstimateDraft, consumeRestoreJobRoute, openEstimateSession, persistShopWageBook, readActiveEstimate, readEstimate, readLiveEstimateDraft, readShopWageBook, shouldClearLiveEstimateDraft, writeLiveEstimateDraft } from "@/domain/estimate/estimateStore";
import { estimateFileNameForSave, estimateGrandTotal, isDrawingFileName } from "@/domain/estimate/projectDocuments";
import SaveProjectDocuments from "@/components/estimate/SaveProjectDocuments";
import EstimatePhotosPanel from "@/components/estimate/EstimatePhotosPanel";
import EstimatePdfActions from "@/components/estimate/EstimatePdfActions";
import EstimatePdfDesigner, { DEFAULT_PDF_DESIGN, normalizePdfDesign } from "@/components/estimate/EstimatePdfDesigner";
import { listCompanyLaborUnits, listCustomLabor, listLaborLibrary, listLaborRates, listNamedCrews, saveLaborRates, saveNamedCrew } from "@/api/laborRepository";
import { defaultProductivityFactors, setFactorMultiplier } from "@/domain/labor/productivity";
import { applySelectionToLine, buildLaborSourceOptions, makeLaborSelection } from "@/domain/labor/selection";
import { findCustomLabor } from "@/domain/labor/customLabor";
import { crewFromNamed, namedFromCrew } from "@/domain/labor/crews";
import { applyRatesToCrew, defaultLaborRates, ratesToWageBook, resolveShopRates } from "@/domain/labor/rates";
import ProductivityFactorEditor from "@/components/labor/ProductivityFactorEditor";
import NamedCrewPicker from "@/components/labor/NamedCrewPicker";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DEFAULT_VISIBLE_TOTALS, includeTotalsCard as totalsCardIncluded, resolveVisibleTotals, setAllLinesIncluded, TOTAL_OPTIONS, visibleTotalRows } from "@/domain/estimate/presentation";
import { calculateBidByScope, calculateWorkCategoryBreakdown } from "@/domain/estimate/trueElectricalTakeoff";
import { applyLibraryItemToLine, applyManualLineLabor, clearLaborPick, hydrateManualLineLabor, laborPickStillMatches, nearestLargerBreakerLaborItem, shouldHydrateManualLabor } from "@/domain/estimate/manualLineLabor";
import { categoriesForType } from "@/domain/estimate/lineLaborCatalog";
import EstimateLineCard from "@/components/estimate/EstimateLineCard";
import EstimateSupplyQuote from "@/components/estimate/EstimateSupplyQuote";
import LaborMarketCompare from "@/components/labor/LaborMarketCompare";
import { compareEstimateToMarket } from "@/domain/labor/marketCompare";
import { buildEstimateSupplyQuote } from "@/domain/estimate/estimateSupplyQuote";
import { moveEstimateLine } from "@/domain/estimate/lineOrder";
import { defaultCompletenessChecklist } from "@/domain/estimate/estimatingIntelligence";
import EstimateReadinessPanel from "@/components/estimate/EstimateReadinessPanel";
import AssemblyLibrary from "@/components/estimate/AssemblyLibrary";
import { DEFAULT_ASSEMBLIES, assemblyToEstimateLines } from "@/domain/estimate/assemblies";
import { defaultInstallationConditions } from "@/domain/labor/installationConditions";
import InstallationConditionEditor from "@/components/labor/InstallationConditionEditor";
import TakeoffSourceAudit from "@/components/estimate/TakeoffSourceAudit";
import SupplierPriceIntelligence from "@/components/estimate/SupplierPriceIntelligence";
import LiveSupplierCatalog from "@/components/estimate/LiveSupplierCatalog";
import EstimateQualityGate from "@/components/estimate/EstimateQualityGate";
import { applySupplierOfferToLine, LIVE_CATALOG_SOURCE_TYPE } from "@/domain/estimate/liveSupplierCatalog";
import { reconcileSupplierQuote } from "@/domain/estimate/reconcileSupplierQuote";
import CompanyLogo from "@/components/estimate/CompanyLogo";
import LogoStretchControls from "@/components/estimate/LogoStretchControls";
import { readCompanyBranding, writeCompanyBranding } from "@/domain/estimate/branding";

function blankLine(rate) {
  return {
    id: crypto.randomUUID(),
    takeoffKey: "",
    source: "manual",
    includeOnSupplierQuote: false,
    itemType: "",
    category: "",
    description: "",
    model: "",
    quantity: "",
    unit: "EA",
    materialUnitCost: "",
    laborMhPerUnit: "",
    laborRate: rate,
    notes: "",
    included: true,
    quantityEdited: true,
    laborRateEdited: false,
    laborMhEdited: false,
    laborMatchStatus: "",
    laborSelection: null,
    materialCostEdited: false,
    laborItemId: "",
    quantityBasis: "",
  };
}

const emptyHeader = {
  projectName: "",
  projectAddress: "",
  estimateNumber: "",
  customerCompany: "",
  customerName: "",
  customerPhone: "",
  customerEmail: "",
  estimatorName: "",
  bidDue: "",
  scopeNotes: "",
};

export default function EstimateBuilder() {
  const [params] = useSearchParams();
  const openFile = params.get("file") || "";
  const openSize = Number(params.get("size") || 0);
  const [header, setHeader] = useState(emptyHeader);
  const [crew, setCrew] = useState(() => defaultCrew(readShopWageBook()));
  const [lines, setLines] = useState(() => [blankLine(compositeWage(defaultCrew(readShopWageBook())).rate || SHOP_HOURLY_RATE)]);
  const [contingency, setContingency] = useState(0);
  const [materialMarkup, setMaterialMarkup] = useState(0);
  const [rentalEquipmentMarkup, setRentalEquipmentMarkup] = useState(0);
  const [overhead, setOverhead] = useState(10);
  const [profit, setProfit] = useState(10);
  const [bondInsurance, setBondInsurance] = useState(0);
  const [itemized, setItemized] = useState(false);
  const [includeTotalsCard, setIncludeTotalsCard] = useState(false);
  const [visibleTotals, setVisibleTotals] = useState(DEFAULT_VISIBLE_TOTALS);
  const [meta, setMeta] = useState({ fileName: "", fileSize: 0, scopeEdited: false });
  const [ready, setReady] = useState(false);
  const [factors, setFactors] = useState(() => defaultProductivityFactors());
  const [namedCrews, setNamedCrews] = useState([]);
  const [namedCrewId, setNamedCrewId] = useState("");
  const [library, setLibrary] = useState([]);
  const [companyUnits, setCompanyUnits] = useState([]);
  const [customUnits, setCustomUnits] = useState([]);
  const [openSources, setOpenSources] = useState("");
  const [trueTakeoff, setTrueTakeoff] = useState(null);
  const [completenessChecklist, setCompletenessChecklist] = useState(() => defaultCompletenessChecklist());
  const [assemblies, setAssemblies] = useState(() => DEFAULT_ASSEMBLIES);
  const [installationConditions, setInstallationConditions] = useState(() => defaultInstallationConditions());
  const [supplierPriceBooks, setSupplierPriceBooks] = useState([]);
  const linesRef = useRef(lines);
  linesRef.current = lines;
  const [pdfDesign, setPdfDesign] = useState(DEFAULT_PDF_DESIGN);
  const [branding, setBranding] = useState(() => readCompanyBranding());
  const wage = compositeWage(crew);

  useEffect(() => {
    const restoreAfterRefresh = consumeRestoreJobRoute().startsWith("/estimates/new");
    const live = readLiveEstimateDraft();
    const restoredLiveDraft = shouldClearLiveEstimateDraft({ openFile, restoreAfterRefresh, liveDraft: live });
    let stored = null;
    if (openFile) {
      stored = openEstimateSession({ fileName: openFile, fileSize: openSize });
    } else if (restoreAfterRefresh) {
      stored = live || readActiveEstimate();
    } else {
      openEstimateSession({});
    }
    const shop = readShopWageBook();
    if (stored) {
      const nextCrew = applyRatesToCrew(stored.crew?.length ? stored.crew : defaultCrew(shop), defaultLaborRates(shop));
      setHeader({ ...emptyHeader, ...stored.header });
      setCrew(nextCrew);
      setLines(stored.lines?.length
        ? stored.lines.map((line) => hydrateManualLineLabor(line, {
          factors: stored.factors?.length ? stored.factors : defaultProductivityFactors(),
          rate: compositeWage(nextCrew).rate,
        }))
        : [blankLine(compositeWage(nextCrew).rate)]);
      setContingency(stored.contingency ?? 0);
      setMaterialMarkup(stored.materialMarkup ?? 0);
      setRentalEquipmentMarkup(stored.rentalEquipmentMarkup ?? 0);
      setOverhead(stored.overhead ?? 10);
      setProfit(stored.profit ?? 10);
      setBondInsurance(stored.bondInsurance ?? 0);
      setItemized(Boolean(stored.itemized));
      setIncludeTotalsCard(totalsCardIncluded(stored));
      setVisibleTotals(resolveVisibleTotals(stored));
      setFactors(stored.factors?.length ? stored.factors : defaultProductivityFactors());
      setNamedCrewId(stored.namedCrewId || "");
      setMeta({ fileName: stored.fileName || "", fileSize: stored.fileSize || 0, scopeEdited: Boolean(stored.scopeEdited) });
      setTrueTakeoff(stored.trueTakeoff || null);
      setCompletenessChecklist(stored.completenessChecklist?.length ? stored.completenessChecklist : defaultCompletenessChecklist());
      setAssemblies(stored.assemblies?.length ? stored.assemblies : DEFAULT_ASSEMBLIES);
      setInstallationConditions(stored.installationConditions?.length ? stored.installationConditions : defaultInstallationConditions());
      setSupplierPriceBooks(stored.supplierPriceBooks || []);
      setPdfDesign(normalizePdfDesign(stored.pdfDesign));
    } else {
      const nextCrew = defaultCrew(shop);
      setHeader({ ...emptyHeader });
      setCrew(nextCrew);
      setLines([blankLine(compositeWage(nextCrew).rate)]);
      setContingency(0);
      setMaterialMarkup(0);
      setOverhead(10);
      setProfit(10);
      setBondInsurance(0);
      setItemized(false);
      setIncludeTotalsCard(false);
      setVisibleTotals(DEFAULT_VISIBLE_TOTALS);
      setFactors(defaultProductivityFactors());
      setNamedCrewId("");
      setMeta({ fileName: "", fileSize: 0, scopeEdited: false });
      setTrueTakeoff(null);
      setCompletenessChecklist(defaultCompletenessChecklist());
      setAssemblies(DEFAULT_ASSEMBLIES);
      setInstallationConditions(defaultInstallationConditions());
      setSupplierPriceBooks([]);
      setPdfDesign(DEFAULT_PDF_DESIGN);
    }
    setReady(true);
    // Only clear the recovery snapshot after this mount actually restored it.
    // Opening a fresh estimate or another saved estimate must never discard an unrelated draft.
    if (restoredLiveDraft) clearLiveEstimateDraft();
  }, [openFile, openSize]);

  useEffect(() => {
    listLaborLibrary({ limit: 2500 }).then(setLibrary).catch(() => setLibrary([]));
    listCompanyLaborUnits().then(setCompanyUnits).catch(() => setCompanyUnits([]));
    listCustomLabor().then(setCustomUnits).catch(() => setCustomUnits([]));
    listNamedCrews().then(setNamedCrews).catch(() => setNamedCrews([]));
    listLaborRates(readShopWageBook()).then((rates) => {
      const shop = ratesToWageBook(resolveShopRates(rates));
      setCrew((current) => {
        const next = applyRatesToCrew(current, defaultLaborRates(shop));
        const rate = compositeWage(next).rate;
        setLines((lines) => lines.map((line) => (line.laborRateEdited ? line : { ...line, laborRate: rate })));
        return next;
      });
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!ready || !library.length) return;
    setLines((current) => {
      let changed = false;
      const next = current.map((line) => {
        if (!shouldHydrateManualLabor(line)) return line;
        changed = true;
        return applyManualLineLabor(line, { items: library, factors, rate: wage.rate });
      });
      return changed ? next : current;
    });
  }, [ready, library]);

  useEffect(() => {
    if (!ready || !library.length) return;
    const matches = scopeLaborMatches(header.scopeNotes, library);
    setLines((current) => {
      let changed = false;
      const next = current.map(row => {
        if (!row.scopeGenerated || row.scopeManuallyEdited) return row;
        const match = matches.find(entry => entry.item.id === row.laborItemId);
        if (!match || Number(row.quantity) === match.quantity) return row;
        changed = true;
        return { ...row, quantity: String(match.quantity) };
      });
      for (const { item, quantity } of matches) {
        if (next.some(row => row.laborItemId === item.id)) continue;
        next.push(applyLibraryItemToLine({
          ...blankLine(wage.rate), scopeGenerated: true, quantity,
          unit: ["100 LF", "1000 LF"].includes(item.unit) ? "LF" : item.unit,
        }, item, { factors, rate: wage.rate }));
        changed = true;
      }
      return changed ? next : current;
    });
  }, [ready, library, header.scopeNotes, factors, wage.rate]);

  const storageFileName = estimateFileNameForSave({ fileName: meta.fileName, projectName: header.projectName });
  const storedEstimate = storageFileName ? readEstimate(storageFileName, meta.fileSize || 0) : null;
  const storedEstimateId = storedEstimate?.id || "";
  const storedBuildrProjectId = storedEstimate?.buildrSync?.projectId || "";
  const storedBuildrInvoiceId = storedEstimate?.buildrSync?.invoiceId || "";


  const draftRef = useRef(null);

  const draft = useMemo(() => ({
    version: 1,
    id: storedEstimate?.id,
    buildrSync: storedEstimate?.buildrSync || null,
    fileName: storageFileName,
    fileSize: meta.fileSize || 0,
    header,
    crew,
    factors,
    namedCrewId,
    contingency: Number(contingency) || 0,
    materialMarkup: Number(materialMarkup) || 0,
    rentalEquipmentMarkup: Number(rentalEquipmentMarkup) || 0,
    overhead: Number(overhead) || 0,
    profit: Number(profit) || 0,
    bondInsurance: Number(bondInsurance) || 0,
    lines,
    itemized,
    includeTotalsCard,
    visibleTotals,
    separateFromTakeoff: true,
    scopeEdited: meta.scopeEdited,
    trueTakeoff,
    completenessChecklist,
    assemblies,
    installationConditions,
    supplierPriceBooks,
    pdfDesign,
  }), [header, crew, factors, namedCrewId, contingency, materialMarkup, rentalEquipmentMarkup, overhead, profit, bondInsurance, lines, itemized, includeTotalsCard, visibleTotals, meta, trueTakeoff, completenessChecklist, assemblies, installationConditions, supplierPriceBooks, pdfDesign, storageFileName, storedEstimateId, storedBuildrProjectId, storedBuildrInvoiceId]);

  draftRef.current = draft;

  // In-progress edits are crash-recovery drafts, not new saved estimates.
  useEffect(() => {
    if (ready) writeLiveEstimateDraft(draft);
  }, [ready, draft]);

  useEffect(() => {
    const preserve = () => {
      const current = draftRef.current;
      if (!current) return;
      writeLiveEstimateDraft(current);
      // Do not publish a saved estimate or cloud snapshot on refresh.
    };
    window.addEventListener("estim8r-before-update", preserve);
    return () => window.removeEventListener("estim8r-before-update", preserve);
  }, []);

  const supplyQuote = useMemo(() => buildEstimateSupplyQuote({
    lines,
    itemized,
    library,
    projectName: header.projectName,
    fileName: storageFileName,
  }), [lines, itemized, library, header.projectName, storageFileName]);

  const totals = useMemo(() => estimateGrandTotal(draft), [draft]);
  const cont = totals.contingency || 0;
  const oh = totals.overhead;
  const prof = totals.profit;
  const bond = totals.bondInsurance || 0;
  const grand = totals.total;
  const scopeTotals = useMemo(() => (
    trueTakeoff?.analysis
      ? calculateBidByScope(lines, {
          contingency: Number(contingency) || 0,
          materialMarkup: Number(materialMarkup) || 0,
          rentalEquipmentMarkup: Number(rentalEquipmentMarkup) || 0,
          overhead: Number(overhead) || 0,
          profit: Number(profit) || 0,
          bondInsurance: Number(bondInsurance) || 0,
        })
      : {}
  ), [trueTakeoff, lines, contingency, materialMarkup, rentalEquipmentMarkup, overhead, profit, bondInsurance]);
  const workCategoryTotals = useMemo(
    () => calculateWorkCategoryBreakdown(lines),
    [lines],
  );
  const marketCompare = useMemo(
    () => compareEstimateToMarket(draft, library),
    [draft, library],
  );

  function setHeaderField(key, value) {
    setHeader((current) => ({ ...current, [key]: value }));
  }

  function applyCrew(next) {
    const rate = compositeWage(next).rate;
    setCrew(next);
    setLines((current) => current.map((line) => (line.laborRateEdited ? line : { ...line, laborRate: rate })));
    persistShopWageBook(next);
    saveLaborRates(defaultLaborRates(Object.fromEntries(next.map((row) => [row.id, row.wage]))));
  }

  function toggleClass(id) {
    applyCrew(crew.map((row) => {
      if (row.id !== id) return row;
      const selected = !row.selected;
      return { ...row, selected, headcount: selected ? Math.max(1, Number(row.headcount) || 1) : 0 };
    }));
  }

  function patchLine(id, key, value) {
    setLines((current) => current.map((line) => {
      if (line.id !== id) return line;
      const next = { ...line, [key]: value, ...(line.scopeGenerated ? { scopeManuallyEdited: true } : {}) };
      if (key === "customDescription") {
        const custom = clearLaborPick(next);
        const typedDescription = String(value || "");
        const fallback = nearestLargerBreakerLaborItem(typedDescription, library);
        if (fallback) {
          const applied = applyLibraryItemToLine({ ...custom, description: typedDescription }, fallback, { factors, rate: wage.rate });
          return {
            ...applied,
            description: typedDescription,
            laborFallback: {
              requestedDescription: typedDescription,
              matchedItemId: fallback.id,
              matchedSize: fallback.size,
              reason: "No exact manual size; using the next larger listed breaker with the same pole count.",
            },
            notes: [applied.notes, `Labor basis: next larger listed size (${fallback.size}) for manually entered ${typedDescription}.`].filter(Boolean).join(" · "),
          };
        }
        return { ...custom, description: value, laborMhPerUnit: line.laborItemId ? 0 : line.laborMhPerUnit, laborMhEdited: !line.laborItemId && line.laborMhEdited };
      }
      if (key === "rentalEquipment") return { ...next, description: value, unit: "EA", laborMhPerUnit: 0, laborMhEdited: true };
      if (key === "quantity" || key === "unit") next.quantityEdited = true;
      if (key === "laborMhPerUnit") {
        next.laborMhEdited = true;
        next.laborMatchStatus = "overridden";
        if (next.laborSelection) {
          next.laborSelection = {
            ...next.laborSelection,
            estimatorOverrideMhPerUnit: Number(value) || 0,
            overrideReason: next.laborSelection.overrideReason || "Estimator override",
            effectiveMhPerUnit: Number(value) || 0,
          };
        }
        return next;
      }
      if (key === "laborRate") next.laborRateEdited = true;
      if (key === "materialUnitCost") next.materialCostEdited = true;
      if (key === "itemType") {
        if (value === "Rental Equipment") return { ...clearLaborPick(next), category: "", unit: "EA", rentalDays: "", deliveryFee: "", pickupFee: "", laborMhPerUnit: 0, laborMhEdited: true, materialQuantity: null, purchasePackage: null, includeOnSupplierQuote: false };
        const options = categoriesForType(value, library);
        next.category = options.includes(next.category) ? next.category : "";
        if (!laborPickStillMatches(next, library)) return clearLaborPick(next);
        return next;
      }
      if (key === "category") {
        if (!laborPickStillMatches(next, library)) return clearLaborPick(next);
        return next;
      }
      if (key === "unit" && next.laborItemId) {
        next.quantityBasis = (value === "LF" || value === "100 LF" || value === "1000 LF") ? "feet" : next.quantityBasis;
        return applyManualLineLabor(next, { items: library, factors, rate: wage.rate });
      }
      return next;
    }));
  }

  function pickLaborItem(line, item) {
    setLines((current) => current.map((row) => (
      row.id === line.id ? applyLibraryItemToLine(row, item, { factors, rate: wage.rate }) : row
    )));
  }

  function moveLine(fromIndex, toIndex) {
    setLines((current) => moveEstimateLine(current, fromIndex, toIndex));
  }

  function onDragEnd(result) {
    if (!result.destination) return;
    moveLine(result.source.index, result.destination.index);
  }

  function lineOptions(line) {
    const item = library.find((row) => row.id === line.laborItemId)
      || library.find((row) => row.item_name === line.description && (!line.unit || row.unit === line.unit));
    const company = companyUnits.find((row) => (row.labor_item_id || row.laborItemId) === (item?.id || line.laborItemId));
    const custom = findCustomLabor(customUnits, { laborItemId: item?.id || line.laborItemId, itemName: line.description, unit: line.unit });
    return buildLaborSourceOptions({ laborItem: item, companyUnit: company, customUnit: custom });
  }

  function selectSource(line, option) {
    const selection = makeLaborSelection({
      laborItemId: line.laborItemId || "",
      option,
      factors,
      acknowledgedUnverified: line.laborSelection?.acknowledgedUnverified || false,
    });
    setLines((current) => current.map((row) => (
      row.id === line.id ? applySelectionToLine(row, selection, { rate: wage.rate }) : row
    )));
  }

  function acknowledgeLine(line, acknowledged) {
    if (!line.laborSelection) return;
    setLines((current) => current.map((row) => (
      row.id === line.id ? { ...row, laborSelection: { ...row.laborSelection, acknowledgedUnverified: acknowledged } } : row
    )));
  }

  function changeFactor(code, multiplier) {
    const next = setFactorMultiplier(factors, code, multiplier);
    setFactors(next);
    setLines((current) => current.map((line) => {
      if (!line.laborSelection || line.laborMhEdited) return line;
      const selection = { ...line.laborSelection, factors: next };
      return applySelectionToLine(line, makeLaborSelection({
        laborItemId: selection.laborItemId,
        option: {
          sourceType: selection.selectedSource,
          mh: selection.baseMhPerUnit,
          sourceRecordId: selection.sourceRecordId,
          sourceName: selection.sourceName,
          verificationStatus: selection.verificationStatus,
          productionAllowed: false,
          warning: selection.notes,
        },
        factors: next,
        acknowledgedUnverified: selection.acknowledgedUnverified,
      }), { rate: wage.rate });
    }));
  }

  async function saveCrew(name) {
    const named = namedFromCrew(name, crew, { id: namedCrewId || undefined });
    const saved = await saveNamedCrew(named);
    setNamedCrews((current) => [saved, ...current.filter((row) => row.id !== saved.id)]);
    setNamedCrewId(saved.id);
  }

  function loadCrew(id) {
    setNamedCrewId(id);
    if (!id) return;
    const named = namedCrews.find((row) => row.id === id);
    if (named) applyCrew(crewFromNamed(named));
  }

  function patchBrandingStretch(key, value) {
    setBranding((current) => writeCompanyBranding({ ...current, [key]: value }));
  }

  return (
    <div className="w-full min-w-0 space-y-5 py-2">
      <div className="flex flex-col items-stretch gap-4 lg:flex-row lg:flex-wrap lg:items-start">
        <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Estimate</p>
        <h1 className="text-2xl font-semibold tracking-tight">{header.projectName || "New estimate"}</h1>
        <p className="mt-1 text-sm text-muted-foreground">Add items and quantities, review the total, then save or export.{isDrawingFileName(meta.fileName) ? ` Drawing: ${meta.fileName}.` : ""}</p>
        <Link to="/takeoff" className="mt-2 inline-flex min-h-[40px] items-center text-sm font-medium text-primary">Back to drawing</Link>
        <div className="mt-3">
          {ready && <>
            <EstimatePhotosPanel estimateId={storedEstimateId} onApplySupplierQuote={(quoteRows, metadata) => {
              const outcome = reconcileSupplierQuote(linesRef.current, quoteRows, {
                ...metadata,
                makeLine: () => blankLine(wage.rate),
              });
              setLines(outcome.lines);
              linesRef.current = outcome.lines;
              return outcome.results;
            }} />
            <SaveProjectDocuments estimate={draft} onProjectName={(name) => setHeaderField("projectName", name)} />
          </>}
        </div>
        </div>
        <details className="group w-full rounded-2xl border border-border border-t-4 border-t-cyan-500 bg-card p-3 shadow-sm lg:max-w-xs">
          <summary className="min-h-[44px] cursor-pointer list-none text-base font-bold lg:hidden">Company logo</summary>
          <p className="hidden text-sm font-bold lg:block">Company logo</p>
          <div className="mt-3 hidden space-y-2 group-open:block lg:block">
            <CompanyLogo branding={branding} design={pdfDesign} />
            <LogoStretchControls
              stretchX={branding.logoStretchX}
              stretchY={branding.logoStretchY}
              onChange={patchBrandingStretch}
            />
          </div>
        </details>
      </div>

      <Tabs defaultValue="estimate" className="w-full min-w-0">
        <TabsList className="h-auto w-full justify-start gap-1 overflow-x-auto bg-muted/70 p-1 [&_[data-state=active]]:bg-blue-100 [&_[data-state=active]]:text-blue-900 dark:[&_[data-state=active]]:bg-blue-900/40 dark:[&_[data-state=active]]:text-blue-100">
          <TabsTrigger value="estimate" className="min-h-[44px] px-3 text-sm">Estimate</TabsTrigger>
          <TabsTrigger value="labor-markup" className="min-h-[44px] px-3 text-sm">Labor &amp; rates</TabsTrigger>
          <TabsTrigger value="assemblies" className="min-h-[44px] px-3 text-sm">Assemblies</TabsTrigger>
          <TabsTrigger value="supplier-prices" className="min-h-[44px] px-3 text-sm">Prices</TabsTrigger>
          <TabsTrigger value="pdf-designer" className="min-h-[44px] px-3 text-sm">PDF design</TabsTrigger>
          {draft.trueTakeoff?.analysis ? <TabsTrigger value="audit" className="min-h-[44px] px-4 text-base">Audit</TabsTrigger> : null}
        </TabsList>

        <TabsContent value="estimate" className="mt-4 space-y-5">
      <section className="rounded-2xl border border-border border-t-4 border-t-blue-500 bg-card p-5 shadow-sm">
        <h2 className="mb-4 text-lg font-bold text-blue-700 dark:text-blue-300">Project &amp; Customer</h2>
        <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          <Field label="Project name" value={header.projectName} set={(v) => setHeaderField("projectName", v)} required hint="Required to save" />
          <Field label="Estimate #" value={header.estimateNumber} set={(v) => setHeaderField("estimateNumber", v)} />
          <Field label="Customer / company" value={header.customerCompany} set={(v) => setHeaderField("customerCompany", v)} />
          <Field label="Contact name" value={header.customerName} set={(v) => setHeaderField("customerName", v)} />
          <Field label="Phone" type="tel" value={header.customerPhone} set={(v) => setHeaderField("customerPhone", v)} />
          <Field label="Email" type="email" value={header.customerEmail} set={(v) => setHeaderField("customerEmail", v)} />
          <Field label="Estimator" value={header.estimatorName} set={(v) => setHeaderField("estimatorName", v)} />
          <Field label="Bid due" type="datetime-local" value={header.bidDue} set={(v) => setHeaderField("bidDue", v)} />
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-2">
          <Field label="Project address" value={header.projectAddress} set={(v) => setHeaderField("projectAddress", v)} />
          <label className="min-w-0">
            <span className="mb-1 block text-xs font-bold text-muted-foreground">Scope notes</span>
            <textarea value={header.scopeNotes} onChange={(e) => { setMeta((current) => ({ ...current, scopeEdited: true })); setHeaderField("scopeNotes", e.target.value); }} rows={4} className="w-full min-w-0 rounded-lg border border-input bg-background px-3 py-2.5" placeholder="Describe the work once. Add installation details as you learn them." />
          </label>
        </div>
      </section>

      <section className="rounded-2xl border border-border border-t-4 border-t-emerald-500 bg-card shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-4">
          <div className="min-w-0">
            <h2 className="text-lg font-bold text-emerald-700 dark:text-emerald-300">Estimate Lines</h2>
            <p className="text-base text-foreground/80">Choose Type and Category first. Labor item, MH/unit, and Hours follow the picked row. Conduit qty is stick count (× 10') unless the unit is LF. Check Add to supplier quote on each item you want exported.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex min-h-[44px] items-center gap-2 rounded-lg border border-border px-3 text-base font-semibold">
              <input type="checkbox" checked={itemized} onChange={(e) => setItemized(e.target.checked)} />
              Itemized estimate
            </label>
            {itemized ? (
              <>
                <button type="button" onClick={() => setLines((current) => setAllLinesIncluded(current, true))} className="min-h-[44px] rounded-lg border border-border px-3 text-base font-semibold hover:bg-muted">
                  Check all
                </button>
                <button type="button" onClick={() => setLines((current) => setAllLinesIncluded(current, false))} className="min-h-[44px] rounded-lg border border-border px-3 text-base font-semibold hover:bg-muted">
                  Uncheck all
                </button>
              </>
            ) : null}
            <button type="button" data-testid="add-estimate-line" onClick={() => setLines((current) => [...current, blankLine(wage.rate)])} className="flex min-h-[44px] items-center gap-2 rounded-lg bg-blue-600 px-4 text-base font-bold text-white dark:bg-orange-500">
              <Plus className="h-4 w-4" />Add line
            </button>
          </div>
        </div>
        <div className="space-y-3 bg-muted/20 p-3">
          <EstimateSupplyQuote quote={supplyQuote} />
          <DragDropContext onDragEnd={onDragEnd}>
            <Droppable droppableId="estimate-lines">
              {(provided) => (
                <div ref={provided.innerRef} {...provided.droppableProps} className="space-y-3">
                  {lines.map((row, index) => (
                    <Draggable key={row.id} draggableId={String(row.id)} index={index}>
                      {(drag) => (
                        <div ref={drag.innerRef} {...drag.draggableProps}>
                          <EstimateLineCard
                            row={row}
                            index={index}
                            library={library}
                            itemized={itemized}
                            sourcesOpen={openSources === row.id}
                            canDelete={lines.length > 1}
                            canMoveUp={index > 0}
                            canMoveDown={index < lines.length - 1}
                            dragHandleProps={drag.dragHandleProps}
                            sourceOptions={lineOptions(row)}
                            onPatch={patchLine}
                            onPickLabor={pickLaborItem}
                            onMoveUp={() => moveLine(index, index - 1)}
                            onMoveDown={() => moveLine(index, index + 1)}
                            onToggleSources={() => setOpenSources((current) => (current === row.id ? "" : row.id))}
                            onDelete={() => setLines((current) => (current.length === 1 ? current : current.filter((item) => item.id !== row.id)))}
                            onSelectSource={(option) => selectSource(row, option)}
                            onAcknowledge={(value) => acknowledgeLine(row, value)}
                          />
                        </div>
                     )}
                    </Draggable>
                  ))}
                  {provided.placeholder}
                </div>
             )}
            </Droppable>
          </DragDropContext>
        </div>
        {includeTotalsCard ? (
          <div data-testid="estimate-included-totals" className="border-t border-border p-4">
            <h3 className="font-bold">Totals on this estimate</h3>
            <div className="mt-3">
              {visibleTotalRows(draft, totals).map((row) => (
                row.key === "total" ? (
                  <div key={row.key} className="mt-3 flex justify-between border-t border-border pt-4 text-xl font-black">
                    <span>Total</span>
                    <span className="text-blue-600 dark:text-orange-500">{formatMoney(row.value)}</span>
                  </div>
                ) : (
                  <Sum key={row.key} label={row.label} value={row.value} />
                )
              ))}
            </div>
          </div>
        ) : null}
      </section>

      <details className="rounded-xl border border-border bg-card p-4">
        <summary className="cursor-pointer text-sm font-semibold">Review estimate checks</summary>
        <div className="mt-4 space-y-4">
          <EstimateReadinessPanel checklist={completenessChecklist} onChange={setCompletenessChecklist} />
          <EstimateQualityGate lines={lines} checklist={completenessChecklist} itemized={itemized} trueTakeoff={trueTakeoff} />
        </div>
      </details>

      <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,22rem)]">
        <div className="min-w-0 rounded-2xl border border-border bg-card p-4">
          <h2 className="font-bold">Estimate PDF</h2>
          <p className="mt-1 text-xs text-muted-foreground">Preview the branded customer PDF on screen, then download or print. Company branding is set in Settings.</p>
          <div className="mt-3">
            <EstimatePdfActions estimate={draft} />
          </div>
        </div>
        <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
          <h2 className="font-bold">Totals on this estimate</h2>
          <p className="mt-1 text-xs text-muted-foreground">Choose which totals appear on the estimate and customer PDF when the card is included. Overhead, profit, and material markup stay off the card unless you turn them on.</p>
          <label className="mt-3 flex items-center gap-2 text-sm font-semibold">
            <input
              type="checkbox"
              checked={includeTotalsCard}
              onChange={(e) => setIncludeTotalsCard(e.target.checked)}
            />
            Include totals card on this estimate
          </label>
          <p className="mt-1 text-xs text-muted-foreground">Adds this totals block after Estimate Lines and on the customer PDF. Off for existing estimates until you check it.</p>
          <div className="mt-3 grid gap-2">
            {TOTAL_OPTIONS.map((option) => (
              <label key={option.key} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={Boolean(visibleTotals[option.key])}
                  onChange={(e) => setVisibleTotals((current) => ({ ...current, [option.key]: e.target.checked }))}
                />
                {option.label}
              </label>
            ))}
          </div>
          <div className="mt-4">
            {visibleTotals.material ? <Sum label="Material Total" value={totals.material} /> : null}
            {visibleTotals.rentalEquipment ? <Sum label="Rental Equipment" value={visibleTotalRows(draft, totals).find((row) => row.key === "rentalEquipment")?.value ?? totals.rentalEquipment} /> : null}
            {visibleTotals.rentalEquipmentMarkup ? <Sum label="Rental equipment markup" value={totals.rentalEquipmentMarkup || 0} /> : null}
            {visibleTotals.materialMarkup ? <Sum label="Material markup" value={totals.materialMarkup || 0} /> : null}
            {visibleTotals.labor ? <Sum label="Labor Total" value={totals.labor} /> : null}
            {visibleTotals.manHours ? <Sum label="Total Man-hours" value={`${Number(totals.hours || 0).toFixed(2)} hrs`} /> : null}
            {visibleTotals.overhead ? <Sum label="Overhead" value={oh} /> : null}
            {visibleTotals.profit ? <Sum label="Profit" value={prof} /> : null}
            {visibleTotals.total ? (
              <div className="mt-3 flex justify-between border-t border-border pt-4 text-xl font-black">
                <span>Total</span>
                <span className="text-blue-600 dark:text-orange-500">{formatMoney(grand)}</span>
              </div>
            ) : null}
          </div>
        </div>
        <div className="lg:col-span-2">
          <LaborMarketCompare comparison={marketCompare} />
        </div>
      </section>
        </TabsContent>

        <TabsContent value="pdf-designer" className="mt-4 space-y-5">
          <EstimatePdfDesigner estimate={draft} design={pdfDesign} onChange={setPdfDesign} />
        </TabsContent>

        <TabsContent value="supplier-prices" className="mt-4 space-y-5">
          <LiveSupplierCatalog
            lines={lines}
            onApplyPrice={(line, match) => setLines((current) => current.map((row) => (
              row.id === line.id
                ? applySupplierOfferToLine(row, match, { sourceType: match.sourceType || LIVE_CATALOG_SOURCE_TYPE })
                : row
            )))}
          />
          <SupplierPriceIntelligence
            lines={lines}
            books={supplierPriceBooks}
            onChange={setSupplierPriceBooks}
            onApplyPrice={(line, match) => setLines((current) => current.map((row) => (
              row.id === line.id
                ? applySupplierOfferToLine(row, match, { sourceType: match.sourceType || "Supplier quote" })
                : row
            )))}
          />
        </TabsContent>

        <TabsContent value="assemblies" className="mt-4 space-y-5">
          <AssemblyLibrary
            assemblies={assemblies}
            onChange={setAssemblies}
            onInsert={(assembly, quantity) => setLines((current) => [
              ...current,
              ...assemblyToEstimateLines(assembly, quantity, wage.rate),
            ])}
          />
        </TabsContent>

        <TabsContent value="labor-markup" className="mt-4 space-y-5">
      <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">Employee class &amp; wage</h2>
            <p className="text-xs text-muted-foreground">Select one or more classes. Default is Journeyman at the shop rate ($95/MH until you change it). A changed wage stays saved until you edit it again. These values stay off the estimate and the PDF.</p>
          </div>
          <p className="text-sm font-bold">Crew rate {formatMoney(wage.rate)}/MH · {wage.label}</p>
        </div>
        <div className="mb-4">
          <NamedCrewPicker crews={namedCrews} selectedId={namedCrewId} onLoad={loadCrew} onSave={saveCrew} />
        </div>
        <div className="mt-4">
          <div className="space-y-3 lg:hidden">
            {crew.map((row) => (
              <div key={row.id} className="rounded-xl border border-border bg-background p-3">
                <label className="flex min-h-[44px] items-center gap-3 text-base font-bold">
                  <input type="checkbox" className="h-5 w-5" checked={row.selected} onChange={() => toggleClass(row.id)} aria-label={`Select ${row.label}`} />
                  {row.label}{row.id === "journeyman" ? " (default)" : ""}
                </label>
                <div className="mt-2 grid grid-cols-2 gap-3">
                  <label className="min-w-0">
                    <span className="mb-1 block text-sm font-bold">Hourly wage $/MH</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={row.wage}
                      aria-label={`${row.label} wage`}
                      onChange={(e) => applyCrew(crew.map((item) => item.id === row.id ? { ...item, wage: e.target.value } : item))}
                      className="w-full min-h-[44px] rounded-md border border-input bg-background px-3 text-base"
                    />
                  </label>
                  <label className="min-w-0">
                    <span className="mb-1 block text-sm font-bold">Headcount</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={row.headcount}
                      aria-label={`${row.label} headcount`}
                      onChange={(e) => applyCrew(crew.map((item) => {
                        if (item.id !== row.id) return item;
                        const headcount = e.target.value;
                        return { ...item, headcount, selected: Number(headcount) > 0 };
                      }))}
                      className="w-full min-h-[44px] rounded-md border border-input bg-background px-3 text-base"
                    />
                  </label>
                </div>
              </div>
            ))}
          </div>
          <table className="hidden w-full table-auto text-sm lg:table">
            <thead className="text-left text-xs uppercase text-muted-foreground">
              <tr>
                <th className="p-2">Use</th>
                <th className="p-2">Class</th>
                <th className="p-2">Hourly wage $/MH</th>
                <th className="p-2">Headcount</th>
              </tr>
            </thead>
            <tbody>
              {crew.map((row) => (
                <tr key={row.id} className="border-t border-border">
                  <td className="p-2">
                    <input type="checkbox" checked={row.selected} onChange={() => toggleClass(row.id)} aria-label={`Select ${row.label}`} />
                  </td>
                  <td className="p-2 font-semibold">{row.label}{row.id === "journeyman" ? " (default)" : ""}</td>
                  <td className="p-2">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={row.wage}
                      aria-label={`${row.label} wage`}
                      onChange={(e) => applyCrew(crew.map((item) => item.id === row.id ? { ...item, wage: e.target.value } : item))}
                      className="w-full min-w-0 max-w-40 rounded-md border border-input bg-background px-2 py-1.5"
                    />
                  </td>
                  <td className="p-2">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={row.headcount}
                      aria-label={`${row.label} headcount`}
                      onChange={(e) => applyCrew(crew.map((item) => {
                        if (item.id !== row.id) return item;
                        const headcount = e.target.value;
                        return { ...item, headcount, selected: Number(headcount) > 0 };
                      }))}
                      className="w-full min-w-0 max-w-28 rounded-md border border-input bg-background px-2 py-1.5"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
        <ProductivityFactorEditor factors={factors} onChange={changeFactor} />
        <div className="mt-6 border-t border-border pt-5"><InstallationConditionEditor conditions={installationConditions} onChange={setInstallationConditions} /></div>
      </section>

      <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,22rem)]">
        <div className="min-w-0 rounded-2xl border border-border bg-card p-4">
          <h2 className="font-bold">Bid markups</h2>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Material markup %" type="number" value={materialMarkup} set={setMaterialMarkup} />
            <Field label="Rental equipment markup %" type="number" value={rentalEquipmentMarkup} set={setRentalEquipmentMarkup} />
            <Field label="Contingency %" type="number" value={contingency} set={setContingency} />
            <Field label="Overhead %" type="number" value={overhead} set={setOverhead} />
            <Field label="Profit %" type="number" value={profit} set={setProfit} />
            <Field label="Bond / insurance %" type="number" value={bondInsurance} set={setBondInsurance} />
          </div>
        </div>
        <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
          <Sum label="Material" value={totals.material} />
          <Sum label={`Labor (${totals.hours.toFixed(2)} hrs @ ${formatMoney(wage.rate)})`} value={totals.labor} />
          <Sum label="Rental equipment" value={totals.rentalEquipment} />
          <Sum label={`Rental equipment markup (${Number(rentalEquipmentMarkup) || 0}%)`} value={totals.rentalEquipmentMarkup || 0} />
          <Sum label={`Contingency (${Number(contingency) || 0}%)`} value={cont} />
          <Sum label={`Overhead (${Number(overhead) || 0}%)`} value={oh} />
          <Sum label={`Profit (${Number(profit) || 0}%)`} value={prof} />
          <Sum label={`Bond / insurance (${Number(bondInsurance) || 0}%)`} value={bond} />
          <div className="mt-3 flex justify-between border-t border-border pt-4 text-xl font-black">
            <span>Estimate Total</span>
            <span className="text-blue-600 dark:text-orange-500">{formatMoney(grand)}</span>
          </div>
        </div>
        <div className="lg:col-span-2">
          <LaborMarketCompare comparison={marketCompare} />
        </div>
      </section>
        </TabsContent>

        {draft.trueTakeoff?.analysis ? (
          <TabsContent value="audit" className="mt-4 space-y-5">
            <TakeoffSourceAudit lines={lines} drawingFileName={meta.fileName} />
            <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-widest text-emerald-600">True Electrical Takeoff</p>
                  <h2 className="mt-1 text-xl font-black">Bid audit &amp; coverage</h2>
                  <p className="mt-1 text-sm text-muted-foreground">This is the scope intelligence generated from the drawing set, takeoff marks, scaled runs, panel/riser data, and mechanical equipment tags.</p>
                </div>
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-50 px-4 py-3 text-right dark:bg-emerald-500/5">
                  <div className="text-xs font-bold text-muted-foreground">Calculated bid</div>
                  <div className="text-2xl font-black text-emerald-700 dark:text-emerald-300">{formatMoney(grand)}</div>
                </div>
              </div>
              <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <AuditStat label="Sheets read" value={draft.trueTakeoff.analysis.sheetCount} />
                <AuditStat label="Devices counted" value={draft.trueTakeoff.analysis.totals.devices} />
                <AuditStat label="Measured conduit" value={`${draft.trueTakeoff.analysis.totals.conduitLf.toFixed(1)} LF`} />
                <AuditStat label="Bid-lock warnings" value={draft.trueTakeoff.analysis.warnings.length} />
              </div>
              {Object.keys(scopeTotals).length ? (
                <div className="mt-5">
                  <h3 className="text-sm font-bold">Base &amp; alternate rollup</h3>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                    {Object.entries(scopeTotals).map(([scope, value]) => (
                      <div key={scope} className="rounded-lg border border-border bg-background p-3">
                        <div className="text-xs font-bold text-muted-foreground">{scope}</div>
                        <div className="mt-1 text-lg font-black">{formatMoney(value.total)}</div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </section>

            <section className="grid gap-4 lg:grid-cols-2">
              <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
                <h3 className="font-bold">Service &amp; distribution</h3>
                <div className="mt-3 space-y-2 text-sm">
                  {draft.trueTakeoff.analysis.panels.map((panel) => (
                    <div key={panel.name} className="flex justify-between border-b border-border py-2">
                      <span>Panel {panel.name}</span><strong>{panel.amps}A {panel.volts}</strong>
                    </div>
                  ))}
                  {draft.trueTakeoff.analysis.transformers.map((kva) => (
                    <div key={kva} className="flex justify-between border-b border-border py-2">
                      <span>Transformer</span><strong>{kva} kVA</strong>
                    </div>
                  ))}
                  {draft.trueTakeoff.analysis.utility.utilityVault ? <div className="flex justify-between border-b border-border py-2"><span>Utility vault</span><strong>Required</strong></div> : null}
                  {draft.trueTakeoff.analysis.utility.concreteEncasement ? <div className="flex justify-between border-b border-border py-2"><span>Concrete encasement</span><strong>Required</strong></div> : null}
                  {draft.trueTakeoff.analysis.utility.contractorTrenching ? <div className="flex justify-between border-b border-border py-2"><span>Contractor trenching</span><strong>Required</strong></div> : null}
                </div>
              </div>
              <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
                <h3 className="font-bold">Equipment found</h3>
                <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
                  {Object.entries(draft.trueTakeoff.analysis.equipment).map(([key, tags]) => (
                    <div key={key} className="rounded-lg border border-border p-3">
                      <div className="text-xs font-bold uppercase text-muted-foreground">{key.replace(/([A-Z])/g, " $1")}</div>
                      <div className="mt-1 font-semibold">{tags.length ? tags.join(", ") : "None"}</div>
                    </div>
                  ))}
                </div>
              </div>
            </section>

            <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="font-bold">Conduit wire makeup</h3>
                  <p className="mt-1 text-xs text-muted-foreground">Calculated from conduit length, assigned circuits, poles, neutral requirement, conductor size, and one shared equipment grounding conductor per conduit.</p>
                </div>
                <div className="text-right text-xs text-muted-foreground">
                  <div>{draft.trueTakeoff.analysis.conduitWireMakeup?.length || 0} conduit runs</div>
                  <div>{(draft.trueTakeoff.analysis.wirePulling || []).reduce((sum, row) => sum + Number(row.feet || 0), 0).toFixed(0)} total conductor LF</div>
                </div>
              </div>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[980px] text-xs">
                  <thead className="border-b border-border text-left uppercase text-muted-foreground">
                    <tr>
                      <th className="p-2">C#</th>
                      <th className="p-2">Sheet</th>
                      <th className="p-2">Conduit</th>
                      <th className="p-2 text-right">LF</th>
                      <th className="p-2">Circuits / conductors</th>
                      <th className="p-2">Ground</th>
                      <th className="p-2 text-right">Total wire LF</th>
                      <th className="p-2">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(draft.trueTakeoff.analysis.conduitWireMakeup || []).map((row) => (
                      <tr key={row.conduitId} className={`border-b border-border ${row.status !== "ready" ? "bg-amber-50/70 dark:bg-amber-500/5" : ""}`}>
                        <td className="p-2 font-bold">C{row.runNumber || "?"}</td>
                        <td className="p-2">{row.sheet}</td>
                        <td className="p-2">{[row.conduitSize, row.conduitMaterial].filter(Boolean).join(" ")}</td>
                        <td className="p-2 text-right">{Number(row.lengthLf || 0).toFixed(1)}</td>
                        <td className="p-2">
                          {row.circuits.length ? row.circuits.map((circuit) => (
                            <div key={circuit.circuit}>
                              <strong>{circuit.circuit}</strong>: {circuit.hotCount} hot{circuit.neutralRequired ? " + 1 neutral" : ""} · {circuit.wireSize ? `#${circuit.wireSize}` : "size ?"} · {circuit.breakerAmps || "?"}A/{circuit.poles || "?"}P
                            </div>
                          )) : <span className="text-amber-700">No assigned circuits</span>}
                        </td>
                        <td className="p-2">{row.groundSize ? `#${row.groundSize} Cu` : "—"}</td>
                        <td className="p-2 text-right font-semibold">{Number(row.totalConductorFeet || 0).toFixed(1)}</td>
                        <td className="p-2">
                          <span className={row.status === "ready" ? "text-emerald-700" : "text-amber-700"}>{row.status === "ready" ? "Ready" : "Review"}</span>
                          {row.warnings.map((warning) => <div key={warning} className="mt-1 max-w-72 text-[10px] text-amber-700">{warning}</div>)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {(draft.trueTakeoff.analysis.wirePulling || []).length ? (
                <div className="mt-4">
                  <h4 className="text-sm font-bold">Wire pulling totals</h4>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {draft.trueTakeoff.analysis.wirePulling.map((wire) => (
                      <div key={wire.size} className="rounded-lg border border-border bg-muted/30 px-3 py-2 text-sm">
                        <strong>{wire.size.includes("GND") ? wire.size : `#${wire.size}`}</strong> · {Number(wire.feet || 0).toFixed(0)} LF
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </section>

            <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h3 className="font-bold">Labor by work category</h3>
                  <p className="mt-1 text-xs text-muted-foreground">Man-hours and labor dollars are rolled up from every included estimate line.</p>
                </div>
              </div>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[720px] text-sm">
                  <thead className="border-b border-border text-left text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="p-2">Category</th>
                      <th className="p-2 text-right">Lines</th>
                      <th className="p-2 text-right">Material</th>
                      <th className="p-2 text-right">Man-hours</th>
                      <th className="p-2 text-right">Labor</th>
                      <th className="p-2 text-right">Direct</th>
                    </tr>
                  </thead>
                  <tbody>
                    {workCategoryTotals.map((row) => (
                      <tr key={row.category} className={`border-b border-border ${row.category === "Other / Review" && row.lineCount ? "bg-amber-50/70 dark:bg-amber-500/5" : ""}`}>
                        <td className="p-2 font-bold">{row.category}</td>
                        <td className="p-2 text-right">{row.lineCount}</td>
                        <td className="p-2 text-right">{formatMoney(row.material)}</td>
                        <td className="p-2 text-right font-bold">{row.hours.toFixed(2)}</td>
                        <td className="p-2 text-right font-bold">{formatMoney(row.labor)}</td>
                        <td className="p-2 text-right">{formatMoney(row.direct)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
              <h3 className="font-bold">Complete takeoff</h3>
              <p className="mt-1 text-xs text-muted-foreground">Every included estimate line with quantity, labor unit, total man-hours, labor dollars, and assigned work category.</p>
              <div className="mt-4 max-h-[38rem] overflow-auto rounded-lg border border-border">
                <table className="w-full min-w-[1050px] text-xs">
                  <thead className="sticky top-0 bg-card text-left uppercase text-muted-foreground">
                    <tr className="border-b border-border">
                      <th className="p-2">Work category</th>
                      <th className="p-2">Source category</th>
                      <th className="p-2">Description</th>
                      <th className="p-2 text-right">Qty</th>
                      <th className="p-2">Unit</th>
                      <th className="p-2 text-right">MH/unit</th>
                      <th className="p-2 text-right">Man-hours</th>
                      <th className="p-2 text-right">Labor rate</th>
                      <th className="p-2 text-right">Labor</th>
                      <th className="p-2 text-right">Material</th>
                    </tr>
                  </thead>
                  <tbody>
                    {workCategoryTotals.flatMap((group) => group.lines.map((line) => (
                      <tr key={line.id || `${group.category}-${line.description}`} className="border-b border-border">
                        <td className="p-2 font-semibold">{group.category}</td>
                        <td className="p-2">{line.sourceCategory}</td>
                        <td className="p-2">{line.description}</td>
                        <td className="p-2 text-right">{line.quantity}</td>
                        <td className="p-2">{line.unit}</td>
                        <td className="p-2 text-right">{Number(lines.find((row) => row.id === line.id)?.laborMhPerUnit || 0).toFixed(3)}</td>
                        <td className="p-2 text-right font-semibold">{line.hours.toFixed(2)}</td>
                        <td className="p-2 text-right">{formatMoney(Number(lines.find((row) => row.id === line.id)?.laborRate || 0))}</td>
                        <td className="p-2 text-right">{formatMoney(line.labor)}</td>
                        <td className="p-2 text-right">{formatMoney(line.material)}</td>
                      </tr>
                    )))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="rounded-2xl border border-border bg-card p-5 shadow-sm">
              <h3 className="font-bold">Bid-lock warnings</h3>
              {draft.trueTakeoff.analysis.warnings.length ? (
                <div className="mt-3 space-y-2">
                  {draft.trueTakeoff.analysis.warnings.map((warning) => (
                    <div key={warning} className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">{warning}</div>
                  ))}
                </div>
              ) : <p className="mt-2 text-sm text-emerald-700">No unresolved bid-lock warnings.</p>}
            </section>
          </TabsContent>
        ) : null}
      </Tabs>
    </div>
  );
}

function Field({ label, value, set, type = "text", children = null, className = "", required = false, hint = "" }) {
  return (
    <label className={`min-w-0 ${className}`}>
      <span className="mb-1 block text-sm font-bold text-foreground">
        {label}
        {required ? <span className="ml-1 font-semibold text-blue-600 dark:text-orange-500">{hint || "Required"}</span> : null}
      </span>
      {children || <input type={type} value={type === "number" && Number(value) === 0 ? "" : (value ?? "")} onChange={(e) => set(e.target.value)} required={required} className="w-full min-h-[44px] min-w-0 rounded-lg border border-input bg-background px-3 py-2.5 text-base" />}
    </label>
  );
}

function Cell({ value, set, type = "text", placeholder = "" }) {
  return <input type={type} step={type === "number" ? "0.01" : undefined} value={type === "number" && Number(value) === 0 ? "" : (value ?? "")} placeholder={placeholder} onChange={(e) => set(e.target.value)} className="w-full min-w-0 rounded-md border border-input bg-background px-2 py-2" />;
}

function Sel({ value, vals, set, placeholder = "" }) {
  const options = vals.includes(value) || !value ? vals : [value, ...vals];
  return (
    <select value={value} onChange={(e) => set(e.target.value)} className="w-full min-w-0 rounded-md border border-input bg-background px-2 py-2">
      {placeholder ? <option value="">{placeholder}</option> : null}
      {options.map((option) => <option key={option}>{option}</option>)}
    </select>
  );
}

function Sum({ label, value }) {
  // Summary rows include currency and non-currency totals (e.g. man-hours).
  // Formatting "12.50 hrs" as money converted it to $0.00.
  const displayValue = typeof value === "number" ? formatMoney(value) : String(value ?? "");
  return <div className="flex justify-between border-b border-border py-2 text-sm"><span className="text-muted-foreground">{label}</span><strong>{displayValue}</strong></div>;
}


function AuditStat({ label, value }) {
  return (
    <div className="rounded-xl border border-border bg-muted/30 p-4">
      <div className="text-xs font-bold uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-1 text-xl font-black">{value}</div>
    </div>
  );
}
