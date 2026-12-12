"use client";

/**
 * Proposal Template editor.
 *
 * Lets the account edit the proposal format the AI drafts in: section order,
 * numbering, titles, drafting instructions, examples, and the document layout
 * used by the PDF export (cover page, response page, TOC, proprietary notice,
 * validity period, running header). Saved per account on the backend
 * (/api/profile/proposal-template). New drafts use it; existing drafts keep
 * the template snapshot they were generated with.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Save, Loader2, RotateCcw, Plus, Trash2, ChevronUp, ChevronDown, ChevronRight,
  FileText, LayoutTemplate, Info, CheckCircle2, AlertCircle, ArrowLeft,
} from "lucide-react";
import {
  getProposalTemplate, saveProposalTemplate, resetProposalTemplate,
  type ProposalTemplate, type ProposalTemplateSection,
} from "@/lib/api";

const inputCls =
  "w-full px-2.5 py-1.5 text-xs border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400 bg-white text-gray-800";
const labelCls = "block text-[11px] font-semibold text-gray-600 mb-1";

function Card({ title, description, icon, children }: { title: string; description?: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
      <div className="px-5 py-3 border-b border-gray-100">
        <div className="flex items-center gap-2 text-sm font-bold text-gray-800">{icon} {title}</div>
        {description && <p className="text-[11px] text-gray-500 mt-0.5">{description}</p>}
      </div>
      <div className="p-5">{children}</div>
    </div>
  );
}

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex items-start gap-2.5 cursor-pointer select-none">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 w-4 h-4 accent-indigo-600" />
      <span>
        <span className="block text-xs font-semibold text-gray-800">{label}</span>
        {hint && <span className="block text-[11px] text-gray-500">{hint}</span>}
      </span>
    </label>
  );
}

function newSection(existing: ProposalTemplateSection[]): ProposalTemplateSection {
  const nums = existing.map((s) => parseInt(s.number, 10)).filter((n) => !Number.isNaN(n));
  const next = nums.length ? Math.max(...nums) + 1 : existing.length + 1;
  return {
    key: "",
    number: String(next),
    title: "NEW SECTION",
    enabled: true,
    minWords: 300,
    maxWords: 900,
    subsections: [],
    instructions: "",
    example: "",
  };
}

export default function ProposalTemplatePage() {
  const [tpl, setTpl] = useState<ProposalTemplate | null>(null);
  const [saved, setSaved] = useState<string>("");
  const [customized, setCustomized] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [open, setOpen] = useState<Set<number>>(new Set());

  useEffect(() => {
    (async () => {
      const r = await getProposalTemplate();
      if (r) {
        setTpl(r.template);
        setSaved(JSON.stringify(r.template));
        setCustomized(r.customized);
      } else {
        setMsg({ kind: "err", text: "Could not load the proposal template." });
      }
      setLoading(false);
    })();
  }, []);

  const dirty = useMemo(() => tpl !== null && JSON.stringify(tpl) !== saved, [tpl, saved]);

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const setDoc = useCallback(<K extends keyof ProposalTemplate["document"]>(k: K, v: ProposalTemplate["document"][K]) => {
    setTpl((p) => (p ? { ...p, document: { ...p.document, [k]: v } } : p));
  }, []);

  const setSection = useCallback((i: number, patch: Partial<ProposalTemplateSection>) => {
    setTpl((p) => {
      if (!p) return p;
      const sections = p.sections.slice();
      sections[i] = { ...sections[i], ...patch };
      return { ...p, sections };
    });
  }, []);

  const move = (i: number, dir: -1 | 1) => {
    setTpl((p) => {
      if (!p) return p;
      const j = i + dir;
      if (j < 0 || j >= p.sections.length) return p;
      const sections = p.sections.slice();
      [sections[i], sections[j]] = [sections[j], sections[i]];
      return { ...p, sections };
    });
    setOpen((o) => {
      const n = new Set<number>();
      o.forEach((x) => n.add(x === i ? i + dir : x === i + dir ? i : x));
      return n;
    });
  };

  const remove = (i: number) => {
    if (!tpl) return;
    if (!window.confirm(`Delete section "${tpl.sections[i].title}" from the template?`)) return;
    setTpl({ ...tpl, sections: tpl.sections.filter((_, k) => k !== i) });
    setOpen(new Set());
  };

  const add = () => {
    if (!tpl) return;
    setTpl({ ...tpl, sections: [...tpl.sections, newSection(tpl.sections)] });
    setOpen(new Set([tpl.sections.length]));
  };

  const handleSave = async () => {
    if (!tpl) return;
    setSaving(true);
    setMsg(null);
    const r = await saveProposalTemplate(tpl);
    setSaving(false);
    if (r.success && r.template) {
      setTpl(r.template);
      setSaved(JSON.stringify(r.template));
      setCustomized(true);
      setMsg({ kind: "ok", text: "Template saved. New drafts will use it." });
    } else {
      setMsg({ kind: "err", text: r.error || "Could not save the template." });
    }
  };

  const handleReset = async () => {
    if (!window.confirm("Reset to the default Bidvantage template? Your custom changes will be removed.")) return;
    setSaving(true);
    const r = await resetProposalTemplate();
    setSaving(false);
    if (r.success && r.template) {
      setTpl(r.template);
      setSaved(JSON.stringify(r.template));
      setCustomized(false);
      setOpen(new Set());
      setMsg({ kind: "ok", text: "Template reset to the default." });
    } else {
      setMsg({ kind: "err", text: r.error || "Could not reset the template." });
    }
  };

  if (loading) {
    return (
      <div className="p-5"><div className="bg-white p-8 rounded-xl border text-center text-sm text-slate-500"><Loader2 className="w-5 h-5 animate-spin mx-auto mb-2" /> Loading template…</div></div>
    );
  }
  if (!tpl) {
    return <div className="p-5 text-sm text-red-600">{msg?.text || "Could not load the template."}</div>;
  }

  const d = tpl.document;

  return (
    <div className="p-3 sm:p-5 max-w-4xl space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/proposals" className="inline-flex items-center gap-1 text-[11px] text-gray-500 hover:text-gray-700 mb-1">
            <ArrowLeft className="w-3 h-3" /> Proposal Workspace
          </Link>
          <h1 className="text-xl font-bold text-gray-900">Proposal Template</h1>
          <p className="text-xs text-gray-500 mt-0.5">
            The format the AI drafts proposals in: sections, numbering, instructions, and the PDF layout.
            {customized ? " You are using a customized template." : " You are using the default template."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={handleReset} disabled={saving} className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50 disabled:opacity-50">
            <RotateCcw className="w-3.5 h-3.5" /> Reset to default
          </button>
          <button onClick={handleSave} disabled={saving || !dirty} className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg disabled:opacity-50">
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} {dirty ? "Save template" : "Saved"}
          </button>
        </div>
      </div>

      {msg && (
        <div className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs ${msg.kind === "ok" ? "bg-emerald-50 text-emerald-700 border border-emerald-100" : "bg-red-50 text-red-700 border border-red-100"}`}>
          {msg.kind === "ok" ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />} {msg.text}
        </div>
      )}

      <div className="flex gap-2 px-3 py-2.5 rounded-lg bg-indigo-50 border border-indigo-100 text-[11px] text-indigo-800">
        <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
        <span>
          Changes apply to <b>new drafts</b>. Drafts that were already generated keep the format they were created with.
          In instructions you can write <code className="px-1 bg-white rounded">{"{company_name}"}</code> and{" "}
          <code className="px-1 bg-white rounded">{"{validity_days}"}</code>; they are filled in automatically.
        </span>
      </div>

      <Card title="General" icon={<LayoutTemplate className="w-4 h-4 text-indigo-600" />}>
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Template name</label>
            <input className={inputCls} value={tpl.name} onChange={(e) => setTpl({ ...tpl, name: e.target.value })} />
          </div>
          <div className="flex items-end">
            <Toggle
              checked={tpl.active}
              onChange={(v) => setTpl({ ...tpl, active: v })}
              label="Use this template for new drafts"
              hint="Turn off to go back to the previous built-in layout (cover letter, company profile, volumes)."
            />
          </div>
        </div>
      </Card>

      <Card title="Document layout (PDF)" description="Front pages, header and notices added around the drafted sections." icon={<FileText className="w-4 h-4 text-indigo-600" />}>
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Cover page title</label>
            <input className={inputCls} value={d.coverTitle} onChange={(e) => setDoc("coverTitle", e.target.value)} />
          </div>
          <div>
            <label className={labelCls}>Business designation (cover page)</label>
            <input className={inputCls} value={d.businessDesignation} onChange={(e) => setDoc("businessDesignation", e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Running page header</label>
            <input className={inputCls} value={d.headerText} onChange={(e) => setDoc("headerText", e.target.value)} />
            <p className="text-[10px] text-gray-400 mt-1">
              <code>{"{bidType}"}</code> becomes RFQ/RFP and <code>{"{solicitationNumber}"}</code> the solicitation number. Page numbers (pg. N) are added automatically.
            </p>
          </div>
          <div>
            <label className={labelCls}>Offer validity (calendar days)</label>
            <input type="number" min={1} max={3650} className={inputCls} value={d.validityDays} onChange={(e) => setDoc("validityDays", Number(e.target.value) || 0)} />
          </div>
          <div>
            <label className={labelCls}>Signature authority label (response page)</label>
            <input className={inputCls} value={d.signatureAuthorityLabel} onChange={(e) => setDoc("signatureAuthorityLabel", e.target.value)} />
          </div>
          <div className="sm:col-span-2 grid sm:grid-cols-2 gap-3">
            <Toggle checked={d.includeResponsePage} onChange={(v) => setDoc("includeResponsePage", v)} label='"Proposal in Response to" page' hint="Solicitation, project title, solicited by, submitted by, signature authority." />
            <Toggle checked={d.includeTableOfContents} onChange={(v) => setDoc("includeTableOfContents", v)} label="Table of contents" hint="With the proprietary notice and validity statement." />
            <Toggle checked={d.includePriceSchedule} onChange={(v) => setDoc("includePriceSchedule", v)} label="Price schedule page" hint="CLIN table after the sections (skipped when the solicitation has its own Excel)." />
            <Toggle checked={d.includeComplianceMatrix} onChange={(v) => setDoc("includeComplianceMatrix", v)} label="Internal compliance matrix" hint="Drafted for your review only, never in the PDF." />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Proprietary notice (table of contents page)</label>
            <textarea rows={4} className={inputCls} value={d.proprietaryNotice} onChange={(e) => setDoc("proprietaryNotice", e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Rules for every section (AI instructions)</label>
            <textarea rows={5} className={inputCls} value={d.globalInstructions} onChange={(e) => setDoc("globalInstructions", e.target.value)} />
          </div>
        </div>
      </Card>

      <Card title="Sections" description="Drafted in this order. Expand a section to edit its numbering, subsections and AI instructions." icon={<FileText className="w-4 h-4 text-indigo-600" />}>
        <div className="space-y-2">
          {tpl.sections.map((s, i) => {
            const isOpen = open.has(i);
            return (
              <div key={`${s.key}-${i}`} className={`border rounded-lg ${s.enabled ? "border-gray-200" : "border-dashed border-gray-200 bg-gray-50"}`}>
                <div className="flex items-center gap-2 px-3 py-2">
                  <button
                    onClick={() => setOpen((o) => { const n = new Set(o); if (n.has(i)) n.delete(i); else n.add(i); return n; })}
                    className="flex items-center gap-2 flex-1 min-w-0 text-left"
                  >
                    {isOpen ? <ChevronDown className="w-4 h-4 text-gray-400 shrink-0" /> : <ChevronRight className="w-4 h-4 text-gray-400 shrink-0" />}
                    <span className={`text-xs font-bold truncate ${s.enabled ? "text-gray-800" : "text-gray-400 line-through"}`}>
                      {s.number ? `${s.number}. ` : ""}{s.title}
                    </span>
                    {s.subsections.length > 0 && (
                      <span className="text-[10px] text-gray-400 truncate hidden sm:inline">
                        {s.subsections.map((x) => x.number || x.title).join(" · ")}
                      </span>
                    )}
                  </button>
                  <label className="flex items-center gap-1 text-[11px] text-gray-500 cursor-pointer">
                    <input type="checkbox" checked={s.enabled} onChange={(e) => setSection(i, { enabled: e.target.checked })} className="w-3.5 h-3.5 accent-indigo-600" />
                    Include
                  </label>
                  <button onClick={() => move(i, -1)} disabled={i === 0} title="Move up" className="p-1 text-gray-400 hover:text-gray-700 disabled:opacity-30"><ChevronUp className="w-4 h-4" /></button>
                  <button onClick={() => move(i, 1)} disabled={i === tpl.sections.length - 1} title="Move down" className="p-1 text-gray-400 hover:text-gray-700 disabled:opacity-30"><ChevronDown className="w-4 h-4" /></button>
                  <button onClick={() => remove(i)} title="Delete section" className="p-1 text-gray-400 hover:text-red-600"><Trash2 className="w-4 h-4" /></button>
                </div>

                {isOpen && (
                  <div className="px-3 pb-3 pt-1 border-t border-gray-100 space-y-3">
                    <div className="grid grid-cols-6 gap-3">
                      <div className="col-span-1">
                        <label className={labelCls}>Number</label>
                        <input className={inputCls} value={s.number} onChange={(e) => setSection(i, { number: e.target.value })} />
                      </div>
                      <div className="col-span-3">
                        <label className={labelCls}>Title</label>
                        <input className={inputCls} value={s.title} onChange={(e) => setSection(i, { title: e.target.value })} />
                      </div>
                      <div className="col-span-1">
                        <label className={labelCls}>Min words</label>
                        <input type="number" className={inputCls} value={s.minWords} onChange={(e) => setSection(i, { minWords: Number(e.target.value) || 0 })} />
                      </div>
                      <div className="col-span-1">
                        <label className={labelCls}>Max words</label>
                        <input type="number" className={inputCls} value={s.maxWords} onChange={(e) => setSection(i, { maxWords: Number(e.target.value) || 0 })} />
                      </div>
                    </div>

                    <div>
                      <label className={labelCls}>Subsections (headings the AI must use, in order)</label>
                      <div className="space-y-1.5">
                        {s.subsections.map((sub, k) => (
                          <div key={k} className="flex items-center gap-2">
                            <input className={`${inputCls} !w-20`} placeholder="2.1" value={sub.number}
                              onChange={(e) => { const subs = s.subsections.slice(); subs[k] = { ...sub, number: e.target.value }; setSection(i, { subsections: subs }); }} />
                            <input className={inputCls} placeholder="Subsection title" value={sub.title}
                              onChange={(e) => { const subs = s.subsections.slice(); subs[k] = { ...sub, title: e.target.value }; setSection(i, { subsections: subs }); }} />
                            <button onClick={() => setSection(i, { subsections: s.subsections.filter((_, x) => x !== k) })} className="p-1 text-gray-400 hover:text-red-600" title="Remove subsection">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                        <button
                          onClick={() => setSection(i, { subsections: [...s.subsections, { number: s.number ? `${s.number}.${s.subsections.length + 1}` : "", title: "" }] })}
                          className="flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-800"
                        >
                          <Plus className="w-3 h-3" /> Add subsection
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className={labelCls}>Instructions — what the AI must write in this section</label>
                      <textarea rows={8} className={inputCls} value={s.instructions} onChange={(e) => setSection(i, { instructions: e.target.value })} />
                    </div>
                    <div>
                      <label className={labelCls}>Example (optional — tone/structure to imitate)</label>
                      <textarea rows={5} className={inputCls} value={s.example} onChange={(e) => setSection(i, { example: e.target.value })} />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          <button onClick={add} className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-indigo-600 border border-dashed border-indigo-200 rounded-lg hover:bg-indigo-50 w-full justify-center">
            <Plus className="w-3.5 h-3.5" /> Add section
          </button>
        </div>
      </Card>
    </div>
  );
}
