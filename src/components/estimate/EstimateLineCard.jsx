import { RENTAL_EQUIPMENT } from "@/domain/estimate/rentalEquipment";
import { estimateMaterialCost, estimateRentalEquipmentCost, materialQuantity, purchasePackage } from "@/domain/estimate/materialQuantity";
import { formatMoney } from "@/domain/estimate/formatMoney";
import React, { useState } from "react";
import { ChevronDown, ChevronUp, GripVertical, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import LaborItemPicker from "@/components/estimate/LaborItemPicker";
import { LineMarketCompare } from "@/components/labor/LaborMarketCompare";
import LaborSourceSelector from "@/components/labor/LaborSourceSelector";
import SourceBadges from "@/components/labor/SourceBadges";
import { categoriesForType, laborPickerPlaceholder, LINE_TYPES } from "@/domain/estimate/lineLaborCatalog";
import {
  conduitQtyHint,
  estimateLineHours,
  estimateLineLaborCost,
  findLibraryItem,
  laborItemLabel,
} from "@/domain/estimate/manualLineLabor";
import { estimateLineLaborNotice, estimateLineTitle } from "@/domain/estimate/linePresentation";
import { compareLineToMarket } from "@/domain/labor/marketCompare";
import { WORK_CATEGORY_ORDER, workCategoryForEstimateLine } from "@/domain/estimate/trueElectricalTakeoff";
import { MATERIAL_PRICE_SOURCES, appendMaterialPriceHistory, materialPriceStatus } from "@/domain/estimate/materialPricing";
import MaterialPriceHistory from "@/components/estimate/MaterialPriceHistory";

const UNITS = ["WEEK", "MONTH", "SHIFT", "STICK", "EA", "LF", "SF", "FT", "100 LF", "1000 LF", "HR", "DAY", "LOT"];

export default function EstimateLineCard({
  row,
  index = 0,
  library = [],
  itemized = false,
  sourcesOpen = false,
  canDelete = true,
  canMoveUp = false,
  canMoveDown = false,
  dragHandleProps,
  sourceOptions = [],
  onPatch,
  onPickLabor,
  onMoveUp,
  onMoveDown,
  onToggleSources,
  onDelete,
  onSelectSource,
  onAcknowledge,
}) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [editingOpen, setEditingOpen] = useState(() => !String(row.description || row.laborItemId || "").trim());
  const laborItem = findLibraryItem(library, row);
  const qty = Number(row.quantity) || 0;
  const material = estimateMaterialCost(row);
  const rentalEquipment = estimateRentalEquipmentCost(row);
  const hours = estimateLineHours(row, laborItem);
  const labor = estimateLineLaborCost(row, laborItem);
  const qtyHint = conduitQtyHint(row, laborItem);
  const title = estimateLineTitle(row, laborItem);
  const pickLabel = laborItemLabel(laborItem);
  const description = String(row.description || "").trim();
  const subtitle = pickLabel && description && description !== pickLabel ? description : "";
  const laborNotice = estimateLineLaborNotice(row);
  const notice = laborNotice?.tone === "unverified" && !detailsOpen ? null : laborNotice;
  const market = compareLineToMarket(row, laborItem);
  const omitted = itemized && row.included === false;
  const includeLabel = title === "New line" ? "line" : title;
  const showNoticeText = notice && (notice.tone === "unmatched" || detailsOpen);
  const priceStatus = materialPriceStatus(row.materialPriceMeta);
  const tone = index % 2 === 0 ? "border-sky-200 bg-sky-50/80 dark:border-sky-900 dark:bg-sky-950/25" : "border-emerald-200 bg-emerald-50/70 dark:border-emerald-900 dark:bg-emerald-950/25";

  return (
    <Card data-testid="estimate-line-card" className={`overflow-hidden border-l-4 shadow-sm ${tone} ${omitted ? "opacity-60" : ""}`}>
      <div className="flex">
        <div className="flex shrink-0 flex-col items-center gap-0.5 self-stretch bg-blue-600/10 px-0.5 py-1 dark:bg-orange-500/10">
          <button
            type="button"
            className="cursor-grab rounded-md p-1 text-muted-foreground hover:bg-muted active:cursor-grabbing"
            aria-label={`Drag line ${index + 1} to reorder`}
            {...dragHandleProps}
          >
            <GripVertical className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onMoveUp}
            disabled={!canMoveUp}
            className="rounded-md p-1 text-muted-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-30"
            aria-label={`Move line ${index + 1} up`}
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onMoveDown}
            disabled={!canMoveDown}
            className="rounded-md p-1 text-muted-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-30"
            aria-label={`Move line ${index + 1} down`}
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="min-w-0 flex-1 p-2.5 sm:p-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Line {index + 1}</span>
                <h3 className="text-base font-black leading-tight">{title}</h3>
              </div>
              {subtitle ? <p className="mt-0.5 truncate text-xs text-muted-foreground">{subtitle}</p> : null}
              <div className="mt-1 flex flex-wrap items-center gap-1">
                {row.itemType ? <Badge variant="secondary" className="px-2 py-0.5 text-xs">{row.itemType}</Badge> : null}
                {row.category ? <Badge variant="outline" className="px-2 py-0.5 text-xs">{row.category}</Badge> : null}
                {row.laborItemId ? <Badge variant="outline" className="px-2 py-0.5 text-xs">{row.laborItemId}</Badge> : null}
                {notice ? (
                  <Badge
                    variant={notice.tone === "unmatched" ? "destructive" : "outline"}
                    className={`px-1.5 py-0 text-[10px] ${notice.tone === "unverified" || notice.tone === "overridden" ? "border-amber-500/50 text-amber-800 dark:text-amber-200" : ""}`}
                  >
                    {notice.badge}
                  </Badge>
                ) : null}
                {detailsOpen ? <SourceBadges badges={market.source.badges} /> : null}
              </div>
            </div>
            <div className="flex shrink-0 items-start gap-2">
              <div className="text-right text-sm">
                <p className="font-bold">{qty} {row.unit || "EA"}</p>
                <p className="font-semibold text-foreground/80">{hours.toFixed(2)} hrs</p>
                <p className="font-bold">{formatMoney(labor)} lab</p>
              </div>
              {itemized ? (
                <label className="flex items-center gap-1 text-[10px] font-semibold">
                  <input
                    type="checkbox"
                    checked={row.included !== false}
                    onChange={(e) => onPatch?.(row.id, "included", e.target.checked)}
                    aria-label={`Include ${includeLabel}`}
                  />
                  In
                </label>
              ) : null}
              <button
                type="button"
                onClick={onDelete}
                disabled={!canDelete}
                className="rounded-md p-1 text-destructive disabled:cursor-not-allowed disabled:opacity-40"
                aria-label="Delete line"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <label className="mt-2 flex min-h-[36px] items-center gap-2 text-sm font-semibold">
            <input type="checkbox" checked={row.includeOnSupplierQuote === true} onChange={e => onPatch?.(row.id, "includeOnSupplierQuote", e.target.checked)} />
            Add to supplier quote
          </label>
          {showNoticeText ? (
            <p className={`mt-1 text-[11px] ${notice.tone === "unmatched" ? "font-semibold text-amber-800 dark:text-amber-200" : "text-muted-foreground"}`}>
              {notice.text}
            </p>
          ) : null}

          <button type="button" aria-expanded={editingOpen} aria-label={`${editingOpen ? "Collapse" : "Edit"} line ${index + 1}`} onClick={() => setEditingOpen((open) => !open)} className="mt-2 flex min-h-[44px] w-full items-center justify-between rounded-md border border-current/10 bg-background/75 px-3 py-2 text-left text-sm font-semibold hover:bg-background">\n            <span>{editingOpen ? "Done editing" : "Edit item"}</span>\n            <span className="flex items-center gap-2 text-xs font-medium text-muted-foreground">{formatMoney(material)} material · {formatMoney(material + rentalEquipment + labor)} total {editingOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}</span>\n          </button>\n          {editingOpen ? <div className="mt-2 grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-7 lg:gap-2">
            <Field label="Type">
              <Sel value={row.itemType} vals={LINE_TYPES} set={(v) => onPatch?.(row.id, "itemType", v)} placeholder="Type" />
            </Field>
            <Field label="Category">
              <Sel
                value={row.category}
                vals={categoriesForType(row.itemType, library)}
                set={(v) => onPatch?.(row.id, "category", v)}
                placeholder={row.itemType ? "Category" : "Type first"}
              />
            </Field>
            <div className="min-w-0 min-[480px]:col-span-2 lg:col-span-2">
              <span className="mb-1 block text-sm font-bold text-foreground">{row.itemType === "Rental Equipment" ? "Rental equipment" : "Labor item"}</span>
              {row.itemType === "Rental Equipment" ? <Sel value={row.rentalEquipment || ""} vals={RENTAL_EQUIPMENT[row.category] || Object.values(RENTAL_EQUIPMENT).flat()} set={v => onPatch?.(row.id, "rentalEquipment", v)} placeholder="Choose rental equipment" /> : <>
              <LaborItemPicker
                items={library}
                value={row.laborItemId}
                itemType={row.itemType}
                category={row.category}
                placeholder={laborPickerPlaceholder(row)}
                onSelect={(item) => onPickLabor?.(row, item)}
              />
              {row.laborFallback ? (
                <p className="mt-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                  Manual size {row.laborFallback.requestedDescription} uses {row.laborFallback.matchedSize} labor basis (next larger listed size).
                </p>
              ) : null}
              </>}
              <Cell value={row.description || ""} set={v => onPatch?.(row.id, "customDescription", v)} placeholder={row.itemType === "Rental Equipment" ? "Equipment size / custom rental" : "Or type custom labor item"} />
            </div>
            <Field label={row.itemType === "Rental Equipment" ? "Equipment quantity" : "Installation quantity"}>
              <Cell type="number" value={row.quantity} set={(v) => onPatch?.(row.id, "quantity", v)} />
            </Field>
            {row.itemType !== "Rental Equipment" && <Field label="Unit">
              <Sel value={row.unit} vals={UNITS} set={(v) => onPatch?.(row.id, "unit", v)} />
            </Field>}
            {row.itemType !== "Rental Equipment" && <Field label="MH/unit">
              <Cell type="number" value={row.laborMhPerUnit} set={(v) => onPatch?.(row.id, "laborMhPerUnit", v)} />
            </Field>}
          </div> : null}
          {editingOpen && row.itemType === "Rental Equipment" ? <div className="mt-2 grid grid-cols-2 gap-3 rounded-md border border-border p-3">
            {[
              ["Number of days", "rentalDays", ""],
              ["Rate per day ($)", "materialUnitCost", 0],
              ["Delivery fee ($)", "deliveryFee", 0],
              ["Pickup fee ($)", "pickupFee", 0],
              ["Environmental fee (%)", "environmentalFeePercent", ""],
              ["Equipment coverage (%)", "equipmentCoveragePercent", ""],
              ["Rental tax (%)", "rentalTaxPercent", ""],
            ].map(([label, key, fallback]) => <Field key={key} label={label}>
              <Cell type="number" value={row[key] ?? fallback} set={v => onPatch?.(row.id, key, v === "" ? "" : Math.max(0, Number(v) || 0))} />
            </Field>)}
            <p className="col-span-2 font-bold">Total rental cost: {formatMoney(rentalEquipment)}</p>
          </div> : null}
          {editingOpen && row.itemType !== "Rental Equipment" ? <div className="mt-2 rounded-md border border-border p-3 space-y-2">
            <label className="flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={row.materialQuantity != null && row.materialQuantity !== ""} onChange={(e) => onPatch?.(row.id, "materialQuantity", e.target.checked ? qty : null)} />
              Separate material purchasing quantity
            </label>
            <Field label="Purchasing method">
              <select className="w-full rounded border border-input bg-background p-2" value={row.purchasePackage?.unit || "exact"} onChange={(e) => onPatch?.(row.id, "purchasePackage", e.target.value === "exact" ? null : { unit: e.target.value, size: "" })}>
                <option value="exact">Exact quantity ({row.unit || "EA"})</option>
                {["REEL", "BOX", "BUNDLE", "STICK"].map(unit => <option key={unit} value={unit}>{unit}</option>)}
              </select>
            </Field>
            {row.purchasePackage ? <>
              <Field label={`Quantity per ${row.purchasePackage.unit.toLowerCase()} (${row.unit || "EA"})`}>
                <Cell type="number" value={row.purchasePackage.size} set={(v) => onPatch?.(row.id, "purchasePackage", { ...row.purchasePackage, size: v })} />
              </Field>
              {purchasePackage(row) ? <p className="text-xs">Purchase {materialQuantity(row) / purchasePackage(row).size} {purchasePackage(row).unit} — {materialQuantity(row)} {row.unit || "EA"} total. Material price remains per {row.unit || "EA"}.</p> : <p className="text-xs text-destructive">Enter a positive package size. Until then exact quantity pricing applies.</p>}
            </> : null}

            {row.materialQuantity != null && row.materialQuantity !== "" ? <Field label={`Material quantity (${row.unit || "EA"})`}>
              <Cell type="number" value={row.materialQuantity} set={(v) => onPatch?.(row.id, "materialQuantity", v === "" ? 0 : Math.max(0, Number(v) || 0))} />
            </Field> : null}
            <p className="text-xs text-muted-foreground">Material cost uses purchased quantity × material cost per unit. Labor uses installation quantity only. For a reel, divide reel price by its length to enter cost per foot.</p>
          </div> : null}
          {editingOpen && qtyHint ? <p className="mt-1 text-[11px] text-muted-foreground">{qtyHint}</p> : null}
          {editingOpen ? <div className="mt-2"><LineMarketCompare comparison={market} /></div> : null}

          {editingOpen ? <Collapsible open={detailsOpen} onOpenChange={setDetailsOpen} className="mt-2">
            <CollapsibleTrigger className="flex min-h-[44px] items-center gap-1 text-base font-bold text-foreground">
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${detailsOpen ? "rotate-180" : ""}`} />
              {detailsOpen ? "Hide details" : "Details"}
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-2 space-y-2">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Field label="Work category" className="col-span-2 sm:col-span-1">
                  <Sel
                    value={row.workCategory || workCategoryForEstimateLine(row)}
                    vals={WORK_CATEGORY_ORDER}
                    set={(v) => onPatch?.(row.id, "workCategory", v)}
                  />
                </Field>
                <Field label="Item / description" className="col-span-2">
                  <Cell value={row.description} set={(v) => onPatch?.(row.id, "description", v)} placeholder="Job description (does not change labor)" />
                </Field>
                <Field label="Model">
                  <Cell value={row.model || ""} set={(v) => onPatch?.(row.id, "model", v)} placeholder="If known" />
                </Field>
                <Field label="Labor $/hr">
                  <Cell type="number" value={row.laborRate} set={(v) => onPatch?.(row.id, "laborRate", v)} />
                </Field>
                <Field label={row.itemType === "Rental Equipment" ? "Rate per day ($)" : "Material $/unit"}>
                  <Cell type="number" value={row.materialUnitCost} set={(v) => onPatch?.(row.id, "materialUnitCost", v)} />
                </Field>
                <Field label="Price source">
                  <Sel value={row.materialPriceMeta?.sourceType || ""} vals={MATERIAL_PRICE_SOURCES} set={(v) => onPatch?.(row.id, "materialPriceMeta", { ...(row.materialPriceMeta || {}), sourceType: v })} placeholder="Source" />
                </Field>
                <Field label="Supplier">
                  <Cell value={row.materialPriceMeta?.supplier || ""} set={(v) => onPatch?.(row.id, "materialPriceMeta", { ...(row.materialPriceMeta || {}), supplier: v })} placeholder="Supplier / vendor" />
                </Field>
                <Field label="Quote / reference">
                  <Cell value={row.materialPriceMeta?.reference || ""} set={(v) => onPatch?.(row.id, "materialPriceMeta", { ...(row.materialPriceMeta || {}), reference: v })} placeholder="Quote, catalog, source" />
                </Field>
                <Field label="Price date">
                  <Cell type="date" value={row.materialPriceMeta?.effectiveDate || ""} set={(v) => onPatch?.(row.id, "materialPriceMeta", { ...(row.materialPriceMeta || {}), effectiveDate: v })} />
                </Field>
                <div className="col-span-2 sm:col-span-4 flex flex-wrap items-center gap-2">
                  <button type="button" onClick={() => onPatch?.(row.id, "materialPriceHistory", appendMaterialPriceHistory(row.materialPriceHistory || [], row))} className="rounded-md border border-border px-2 py-1 text-[11px] font-semibold hover:bg-muted">Save current price to history</button>
                  <span className="text-[11px] text-muted-foreground">{row.materialPriceHistory?.length || 0} historical price records</span>
                </div>
                <div className="col-span-2 sm:col-span-4"><MaterialPriceHistory currentUnitCost={row.materialUnitCost} history={row.materialPriceHistory || []} /></div>
                <div className="col-span-2 sm:col-span-4 text-[11px]">
                  <span className={priceStatus.state === "current" ? "font-semibold text-emerald-700" : priceStatus.state === "stale" ? "font-semibold text-amber-700" : "font-semibold text-muted-foreground"}>{priceStatus.label}</span>
                </div>
                <Readout label="Hours" value={hours.toFixed(2)} />
                <Readout label="Material" value={`${formatMoney(material)}`} />
                <Readout label="Labor" value={`${formatMoney(labor)}`} />
                <Field label="Notes" className="col-span-2 sm:col-span-4">
                  <Cell value={row.notes} set={(v) => onPatch?.(row.id, "notes", v)} />
                </Field>
              </div>
              <button
                type="button"
                onClick={onToggleSources}
                className="rounded-md border border-border px-2 py-1 text-[11px] font-semibold hover:bg-muted"
              >
                {sourcesOpen ? "Hide sources" : "Labor source"}
              </button>
              {sourcesOpen ? (
                <LaborSourceSelector
                  options={sourceOptions}
                  selectedSource={row.laborSelection?.selectedSource}
                  acknowledged={row.laborSelection?.acknowledgedUnverified}
                  onSelect={onSelectSource}
                  onAcknowledge={onAcknowledge}
                />
              ) : null}
            </CollapsibleContent>
          </Collapsible> : null}
        </div>
      </div>
    </Card>
  );
}

function Field({ label, children, className = "" }) {
  return (
    <label className={`min-w-0 ${className}`}>
      <span className="mb-1 block text-sm font-bold text-foreground">{label}</span>
      {children}
    </label>
  );
}

function Cell({ value, set, type = "text", placeholder = "" }) {
  return <input type={type} step={type === "number" ? "0.01" : undefined} value={type === "number" && Number(value) === 0 ? "" : (value ?? "")} placeholder={placeholder} onChange={(e) => set(e.target.value)} className="w-full min-h-[44px] min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base" />;
}

function Sel({ value, vals, set, placeholder = "" }) {
  const options = vals.includes(value) || !value ? vals : [value, ...vals];
  return (
    <select value={value} onChange={(e) => set(e.target.value)} className="w-full min-h-[44px] min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base">
      {placeholder ? <option value="">{placeholder}</option> : null}
      {options.map((option) => <option key={option}>{option}</option>)}
    </select>
  );
}

function Readout({ label, value }) {
  return (
    <div className="min-w-0">
      <span className="mb-1 block text-sm font-bold text-foreground">{label}</span>
      <div className="min-h-[44px] rounded-md bg-muted/50 px-3 py-2 text-base font-bold">{value}</div>
    </div>
  );
}
