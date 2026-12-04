import React from "react";
import { cn } from "@/lib/utils";
import { tradeById } from "@/domain/takeoff/trades";

export default function AiSearchManifestPanel({ manifest, trade, diagnostics = [] }) {
  if (!manifest?.sheets?.length && !diagnostics?.length) return null;
  return (
    <details className="shrink-0 border-t border-border bg-card px-3 py-1.5">
      <summary className="cursor-pointer text-xs font-semibold text-foreground">
        AI search · {tradeById(trade).label} · {manifest?.foundTypes || 0} found · {manifest?.notFoundTypes || 0} not found · {manifest?.reviewTypes || 0} review
      </summary>
      {diagnostics.length > 0 && <div className="mt-2 rounded-md border border-border bg-background p-2">
        <div className="mb-2 text-xs font-bold">Sheet coverage · {diagnostics.filter((row) => row.scanned).length}/{diagnostics.length} scanned</div>
        <div className="max-h-36 space-y-1 overflow-auto">
          {diagnostics.map((row) => <div key={row.page} className="flex flex-wrap items-center justify-between gap-2 rounded border border-border/70 px-2 py-1 text-[11px]">
            <span className="font-semibold">{row.sheetId || `Sheet ${row.page}`} · {row.kind}</span>
            <span className="text-muted-foreground">V {row.vectorPaths} · R {row.rasterCandidates} · T {row.textTokens} · targets {row.legendTargets} · devices {row.acceptedDevices} · review {row.reviewCandidates}</span>
            <span className={cn("font-bold",(row.status === "detected" || row.status === "detected-no-legend") ? "text-emerald-700 dark:text-emerald-300" : row.status === "review-required" ? "text-amber-700 dark:text-amber-300" : row.status === "not-scanned" || row.status === "no-matches" || row.status === "no-symbol-geometry" || row.status === "no-legend-targets" ? "text-destructive" : "text-muted-foreground")}>{row.status}</span>
          </div>)}
        </div>
      </div>}
      <div className="mt-2 max-h-40 space-y-2 overflow-auto pb-1">
        {(manifest?.sheets || []).map((sheet) => (
          <div key={sheet.page} className="rounded-lg border border-border bg-background p-2">
            <div className="mb-1 flex items-center justify-between gap-2">
              <div className="text-xs font-bold">
                {sheet.sheetId || ("Sheet " + sheet.page)} · {sheet.planType}
              </div>
              <div className="text-[10px] text-muted-foreground">
                {sheet.symbols.length} target{sheet.symbols.length === 1 ? "" : "s"}
              </div>
            </div>
            <div className="grid gap-1 sm:grid-cols-2 xl:grid-cols-3">
              {sheet.symbols.map((row) => (
                <div key={row.id} className="flex items-center justify-between gap-2 rounded border border-border/70 px-2 py-1.5 text-sm">
                  <div className="min-w-0">
                    <div className="truncate font-bold">{row.code ? row.code + " · " : ""}{row.label}</div>
                    <div className="truncate text-xs font-semibold">{row.category}</div>
                  </div>
                  <div className={cn(
                    "shrink-0 rounded px-1.5 py-0.5 text-xs font-bold",
                    row.status === "found" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" :
                    row.status === "review" ? "bg-amber-500/10 text-amber-700 dark:text-amber-300" :
                    row.status === "text-only" ? "bg-blue-500/10 text-blue-700 dark:text-blue-300" :
                    "bg-muted text-muted-foreground"
                  )}>
                    {row.status === "found" ? "Found " + row.foundCount :
                     row.status === "review" ? "Review " + row.foundCount :
                     row.status === "text-only" ? "No geometry" : "0 found"}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </details>
  );
}
