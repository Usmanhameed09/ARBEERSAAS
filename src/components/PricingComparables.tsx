"use client";

/**
 * Shows the comparable federal contracts behind a solicitation's AI bid estimate
 * and lets the user CONFIRM or change which one the price is based on — the
 * judgment call automation can't reliably make on its own.
 *
 * Recompute is client-side: recommended = annualRate × term, low ×0.85, high ×1.20.
 */

import { useEffect, useState } from "react";
import { Search, Loader2, CheckCircle2, ChevronDown, ChevronUp } from "lucide-react";
import { getPricingComparables, type PricingComparable } from "@/lib/api";

function money(n?: number | null): string {
  if (n == null || Number.isNaN(n)) return "—";
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${Math.round(n).toLocaleString()}`;
}

export default function PricingComparables({ noticeId }: { noticeId: string }) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [comps, setComps] = useState<PricingComparable[]>([]);
  const [term, setTerm] = useState(1);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [note, setNote] = useState<string>("");

  useEffect(() => {
    if (!open || loaded) return;
    let active = true;
    (async () => {
      setLoading(true);
      const r = await getPricingComparables(noticeId);
      if (!active) return;
      setComps(r.comparables || []);
      if (r.term && r.term > 0) setTerm(r.term);
      setNote(r.note || r.termBasis || "");
      setLoaded(true);
      setLoading(false);
    })();
    return () => { active = false; };
  }, [open, loaded, noticeId]);

  const selected = comps[selectedIdx];
  const recommended = selected ? selected.annualRate * term : 0;
  const low = recommended * 0.85;
  const high = recommended * 1.2;

  return (
    <div className="mt-2 sm:mt-3 border-t border-emerald-100 pt-2 sm:pt-3">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1.5 text-[10px] sm:text-[11px] font-bold text-emerald-700 uppercase tracking-wide hover:text-emerald-800"
      >
        <Search className="w-3.5 h-3.5" />
        Comparable contracts used
        {open ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
      </button>

      {open && (
        <div className="mt-2">
          {loading && (
            <div className="flex items-center gap-2 text-xs text-gray-500 py-2">
              <Loader2 className="w-4 h-4 animate-spin" /> Finding comparable contracts…
            </div>
          )}

          {!loading && loaded && comps.length === 0 && (
            <p className="text-[11px] text-gray-500 py-2">
              No close comparable contracts found nearby. {note}
            </p>
          )}

          {!loading && comps.length > 0 && (
            <>
              <p className="text-[10px] text-gray-500 mb-2">
                Pick the contract closest to this job — the estimate updates from your choice.
              </p>
              <div className="space-y-1.5 max-h-56 overflow-y-auto">
                {comps.map((c, i) => (
                  <button
                    key={`${c.name}-${c.amount}`}
                    type="button"
                    onClick={() => setSelectedIdx(i)}
                    className={`w-full text-left rounded-lg border px-2.5 py-2 transition-colors ${
                      i === selectedIdx
                        ? "border-emerald-400 bg-emerald-50"
                        : "border-gray-200 bg-white hover:border-emerald-200"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-gray-800 truncate">
                        {i === selectedIdx && <CheckCircle2 className="inline w-3 h-3 text-emerald-600 mr-1" />}
                        {c.name}
                      </span>
                      <span className="text-[11px] font-bold text-emerald-700 whitespace-nowrap">
                        {money(c.annualRate)}/yr
                      </span>
                    </div>
                    <p className="text-[9px] text-gray-500 truncate mt-0.5">
                      {money(c.amount)} over {c.years}yr · {c.description}
                    </p>
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 mt-3">
                <label className="text-[10px] text-gray-600">Contract term (years):</label>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={term}
                  onChange={(e) => setTerm(Math.max(1, Math.min(10, Number(e.target.value) || 1)))}
                  className="w-16 border border-gray-200 rounded px-2 py-1 text-xs"
                />
                {note && <span className="text-[9px] text-amber-600">{note}</span>}
              </div>

              {selected && (
                <div className="mt-3 grid grid-cols-3 gap-2 bg-white rounded-lg border border-emerald-100 p-2">
                  <div className="text-center">
                    <div className="text-[8px] text-gray-400 uppercase font-bold">Aggressive</div>
                    <div className="text-xs font-extrabold text-gray-800">{money(low)}</div>
                  </div>
                  <div className="text-center border-x border-emerald-100">
                    <div className="text-[8px] text-emerald-600 uppercase font-bold">Recommended</div>
                    <div className="text-xs font-extrabold text-emerald-700">{money(recommended)}</div>
                  </div>
                  <div className="text-center">
                    <div className="text-[8px] text-gray-400 uppercase font-bold">Safe High</div>
                    <div className="text-xs font-extrabold text-gray-800">{money(high)}</div>
                  </div>
                </div>
              )}
              <p className="text-[9px] text-gray-400 mt-1.5">
                Recommended = selected rate × term. Aggressive −15%, Safe High +20%. Award-based rates already reflect competitive market pricing.
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
