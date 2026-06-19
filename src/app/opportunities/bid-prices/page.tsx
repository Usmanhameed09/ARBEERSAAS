"use client";

/**
 * Bid Prices — one searchable table of every AI bid price, from BOTH sources:
 *   • AI Predicted Bid  — scan-time prediction (needs incumbent data)
 *   • Draft Bid Total   — generated during draft creation (works with no incumbent)
 *
 * Merged server-side by solicitation number (/api/bid-prices) so a solicitation
 * with no incumbent still shows the price the AI produced while drafting.
 */

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { DollarSign, Search, Loader2, ArrowUpDown } from "lucide-react";
import { getBidPrices, type BidPriceRow } from "@/lib/api";

function fmtMoney(n?: number | null): string {
  if (n == null || Number.isNaN(n)) return "—";
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${n.toLocaleString()}`;
}

type SortKey = "date" | "predicted" | "draft" | "title";

export default function BidPricesPage() {
  const [rows, setRows] = useState<BidPriceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("date");
  const [sortDesc, setSortDesc] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const res = await getBidPrices();
        setRows(res.rows);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not load bid prices.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const visible = useMemo(() => {
    let list = rows.slice();
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter(
        (r) =>
          r.noticeId?.toLowerCase().includes(q) ||
          r.title?.toLowerCase().includes(q) ||
          r.agency?.toLowerCase().includes(q),
      );
    }
    list.sort((a, b) => {
      let cmp = 0;
      if (sortKey === "predicted") cmp = (a.predictedBid ?? -1) - (b.predictedBid ?? -1);
      else if (sortKey === "draft") cmp = (a.draftTotal ?? -1) - (b.draftTotal ?? -1);
      else if (sortKey === "title") cmp = (a.title || "").localeCompare(b.title || "");
      else cmp = (a.postedDate || "").localeCompare(b.postedDate || "");
      return sortDesc ? -cmp : cmp;
    });
    return list;
  }, [rows, query, sortKey, sortDesc]);

  const toggleSort = (k: SortKey) => {
    if (sortKey === k) setSortDesc((d) => !d);
    else { setSortKey(k); setSortDesc(true); }
  };

  return (
    <div className="p-3 sm:p-5">
      <div className="flex items-center gap-2 mb-1">
        <DollarSign className="w-5 h-5 text-emerald-500" />
        <h1 className="text-lg sm:text-xl font-bold text-gray-900">AI Bid Prices</h1>
      </div>
      <p className="text-[11px] sm:text-xs text-gray-500 mb-4">
        {loading ? "Loading…" : `${rows.length} solicitations`} — shows the AI Predicted Bid (from incumbent
        analysis) and the Draft Bid Total (generated during draft creation, even when no incumbent existed).
      </p>

      <div className="relative flex-1 sm:max-w-md mb-3">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
        <input
          type="text"
          placeholder="Search by solicitation #, title, or agency…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full bg-white border border-gray-200 text-sm text-gray-700 placeholder-gray-400 rounded-lg pl-9 pr-3 py-2 outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400"
        />
      </div>

      {loading && (
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-12 text-center">
          <Loader2 className="w-7 h-7 text-blue-400 mx-auto mb-2 animate-spin" />
          <p className="text-sm text-gray-500">Loading bid prices…</p>
        </div>
      )}

      {!loading && error && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-sm text-rose-700">{error}</div>
      )}

      {!loading && !error && visible.length === 0 && (
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-12 text-center">
          <Search className="w-7 h-7 text-gray-300 mx-auto mb-2" />
          <p className="text-sm text-gray-500">No matching solicitations.</p>
        </div>
      )}

      {!loading && !error && visible.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-x-auto">
          <table className="w-full text-[11px] sm:text-[13px]" style={{ minWidth: "780px" }}>
            <thead>
              <tr className="bg-gray-50/80 text-left border-b border-gray-100">
                <th className="px-4 py-2.5 font-semibold text-gray-500 uppercase tracking-wider">
                  <button onClick={() => toggleSort("date")} className="inline-flex items-center gap-1 hover:text-gray-700">Posted <ArrowUpDown className="w-3 h-3" /></button>
                </th>
                <th className="px-4 py-2.5 font-semibold text-gray-500 uppercase tracking-wider">Solicitation #</th>
                <th className="px-4 py-2.5 font-semibold text-gray-500 uppercase tracking-wider">
                  <button onClick={() => toggleSort("title")} className="inline-flex items-center gap-1 hover:text-gray-700">Title <ArrowUpDown className="w-3 h-3" /></button>
                </th>
                <th className="px-4 py-2.5 font-semibold text-gray-500 uppercase tracking-wider text-right">
                  <button onClick={() => toggleSort("predicted")} className="inline-flex items-center gap-1 hover:text-gray-700">AI Predicted <ArrowUpDown className="w-3 h-3" /></button>
                </th>
                <th className="px-4 py-2.5 font-semibold text-gray-500 uppercase tracking-wider text-right">
                  <button onClick={() => toggleSort("draft")} className="inline-flex items-center gap-1 hover:text-gray-700">Draft Total <ArrowUpDown className="w-3 h-3" /></button>
                </th>
                <th className="px-4 py-2.5"></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.noticeId} className="border-b border-gray-50 hover:bg-blue-50/30 transition-colors">
                  <td className="px-4 py-2.5 text-gray-500 whitespace-nowrap">{r.postedDate || "—"}</td>
                  <td className="px-4 py-2.5 font-mono text-gray-600 whitespace-nowrap">{r.noticeId}</td>
                  <td className="px-4 py-2.5 text-gray-800">{r.title || "—"}</td>
                  <td className="px-4 py-2.5 text-right font-bold text-emerald-700 whitespace-nowrap" title={r.predictedBid != null ? `Low ${fmtMoney(r.lowBid)} · High ${fmtMoney(r.highBid)}` : ""}>
                    {fmtMoney(r.predictedBid)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-bold text-blue-700 whitespace-nowrap">{fmtMoney(r.draftTotal)}</td>
                  <td className="px-4 py-2.5 text-right whitespace-nowrap">
                    {r.draftId && (
                      <Link href={`/opportunities/draft?draftId=${r.draftId}`} className="text-[11px] text-blue-600 hover:underline">Open draft →</Link>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
