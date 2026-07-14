"use client";

/**
 * SOP & Guide — in-app Standard Operating Procedures.
 * A professional, easy-to-read walkthrough of every module and the full
 * bid workflow, written for a brand-new user.
 */

import { useState } from "react";
import {
  BookOpen, LayoutDashboard, Search, Sparkles, DollarSign, FileText,
  Table, ListChecks, Users, Megaphone, Settings,
  Mail, Inbox, Reply, CheckCircle2, AlertTriangle, Lightbulb, Route,
} from "lucide-react";

type Kind = "tip" | "warn" | "note";
function Callout({ kind = "note", children }: { kind?: Kind; children: React.ReactNode }) {
  const map = {
    tip: { c: "border-emerald-400 bg-emerald-50 text-emerald-900", I: Lightbulb },
    warn: { c: "border-amber-400 bg-amber-50 text-amber-900", I: AlertTriangle },
    note: { c: "border-slate-300 bg-slate-50 text-slate-700", I: CheckCircle2 },
  }[kind];
  const I = map.I;
  return (
    <div className={`border-l-4 ${map.c} rounded-r-lg px-3 py-2 text-[13px] flex gap-2 my-2`}>
      <I className="w-4 h-4 flex-shrink-0 mt-0.5" />
      <div>{children}</div>
    </div>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <div className="flex gap-3 my-2">
      <div className="flex-shrink-0 w-6 h-6 rounded-full bg-blue-600 text-white text-xs font-bold flex items-center justify-center">{n}</div>
      <div className="text-sm text-slate-700 flex-1">{children}</div>
    </div>
  );
}

function Section({ id, icon: Icon, title, subtitle, children }: {
  id: string; icon: React.ComponentType<{ className?: string }>; title: string; subtitle?: string; children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-6 bg-white rounded-2xl border border-slate-200 shadow-sm p-5 sm:p-6 mb-5">
      <div className="flex items-center gap-3 mb-1">
        <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center">
          <Icon className="w-5 h-5" />
        </div>
        <h2 className="text-lg sm:text-xl font-bold text-slate-900">{title}</h2>
      </div>
      {subtitle && <p className="text-[13px] text-slate-500 mb-3 ml-12">{subtitle}</p>}
      <div className="ml-0 sm:ml-12">{children}</div>
    </section>
  );
}

const TOC = [
  ["flow", "The Full Workflow", Route],
  ["dashboard", "Dashboard", LayoutDashboard],
  ["opportunities", "Finding Opportunities", Search],
  ["analysis", "AI Analysis & Bid Price", Sparkles],
  ["comparables", "Comparable Contracts", DollarSign],
  ["drafts", "Proposal Drafts", FileText],
  ["pricing", "Pricing Spreadsheet", Table],
  ["bidprices", "Bid Prices", ListChecks],
  ["subs", "Subcontractors", Users],
  ["outreach", "Outreach (Email)", Megaphone],
  ["settings", "Settings", Settings],
] as const;

export default function SopPage() {
  const [active, setActive] = useState<string>("flow");
  return (
    <div className="p-3 sm:p-5 max-w-6xl mx-auto">
      {/* Header */}
      <div className="rounded-2xl bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 text-white p-6 sm:p-8 mb-5">
        <div className="flex items-center gap-2 text-sm text-slate-300"><BookOpen className="w-4 h-4" /> Standard Operating Procedures</div>
        <h1 className="text-2xl sm:text-3xl font-bold mt-2">How to Use ARBER — Complete Guide</h1>
        <p className="text-slate-300 mt-2 max-w-2xl text-sm sm:text-base">
          Every module explained simply, plus the exact step-by-step process for winning a government bid — from finding an opportunity to submitting the proposal.
        </p>
      </div>

      <div className="flex gap-5">
        {/* Sticky TOC */}
        <nav className="hidden lg:block w-56 flex-shrink-0">
          <div className="sticky top-4 bg-white rounded-xl border border-slate-200 p-3">
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider px-2 mb-1">Contents</p>
            {TOC.map(([id, label, Icon]) => (
              <a
                key={id}
                href={`#${id}`}
                onClick={() => setActive(id)}
                className={`flex items-center gap-2 px-2 py-1.5 rounded-lg text-[13px] transition-colors ${
                  active === id ? "bg-blue-50 text-blue-700 font-semibold" : "text-slate-600 hover:bg-slate-50"
                }`}
              >
                <Icon className="w-3.5 h-3.5" /> {label}
              </a>
            ))}
          </div>
        </nav>

        {/* Content */}
        <div className="flex-1 min-w-0">

          <Section id="flow" icon={Route} title="The Full Workflow" subtitle="The complete bid lifecycle, start to finish.">
            <p className="text-sm text-slate-700 mb-3">Every bid follows the same 8 steps. Each is a module in the sidebar:</p>
            <Step n={1}><b>Scan</b> — Find matching solicitations from SAM.gov (<i>Opportunities</i>).</Step>
            <Step n={2}><b>Review</b> — Read the AI Go/No-Go recommendation and compliance score.</Step>
            <Step n={3}><b>Price</b> — Check the AI Predicted Bid Price and confirm the comparable contract.</Step>
            <Step n={4}><b>Draft</b> — Generate the full proposal automatically.</Step>
            <Step n={5}><b>Refine</b> — Edit sections, use AI Rewrite or the Chat Assistant.</Step>
            <Step n={6}><b>Pricing sheet</b> — Download the auto-filled government Excel pricing template.</Step>
            <Step n={7}><b>Submit</b> — Download the PDF, do a final human review, submit on SAM.gov.</Step>
            <Step n={8}><b>Team up</b> — Optionally run subcontractor Outreach to build your team.</Step>
            <Callout kind="note">ARBER does the heavy lifting — a human always reviews and submits the final proposal.</Callout>
          </Section>

          <Section id="dashboard" icon={LayoutDashboard} title="1. Dashboard" subtitle="Your home screen — everything at a glance.">
            <ul className="text-sm text-slate-700 list-disc pl-5 space-y-1">
              <li><b>Status cards</b> — counts of opportunities, qualified (Go) bids, drafts in progress, and submitted.</li>
              <li><b>Saved Opportunities</b> — the ones you bookmarked.</li>
              <li><b>Recent Drafts</b> — jump straight back into a proposal.</li>
            </ul>
          </Section>

          <Section id="opportunities" icon={Search} title="2. Finding Opportunities" subtitle="Discover contracts to bid on.">
            <h4 className="text-xs font-bold text-slate-500 uppercase mb-1">Run a scan</h4>
            <Step n={1}>Open <b>Opportunities</b>. The scan bar is at the top.</Step>
            <Step n={2}>Set filters: <b>Posted within</b>, <b>NAICS codes</b>, <b>Notice type</b>, <b>Set-Aside</b>, and <b>Minimum days until due</b>.</Step>
            <Step n={3}>Click <b>Scan SAM.gov</b>. Results appear in seconds.</Step>
            <h4 className="text-xs font-bold text-slate-500 uppercase mt-3 mb-1">Working with results</h4>
            <ul className="text-sm text-slate-700 list-disc pl-5 space-y-1">
              <li>Each result shows a <b>Go / No-Go</b> badge — click a card for full detail.</li>
              <li>Click the <b>star</b> to save it (find later under <i>Saved</i>).</li>
              <li>The <b>Archived</b> tab holds previously-scanned opportunities — search them any time.</li>
            </ul>
            <Callout kind="warn">If a scan returns 0 results, your SAM.gov API key likely needs renewing — see Settings. Also try lowering &quot;minimum days until due.&quot;</Callout>
          </Section>

          <Section id="analysis" icon={Sparkles} title="3. AI Analysis & Bid Price" subtitle="The AI's read on each opportunity.">
            <ul className="text-sm text-slate-700 list-disc pl-5 space-y-1">
              <li><b>Go / No-Go</b> recommendation + <b>compliance score</b>.</li>
              <li><b>Attached documents</b> — pulled automatically (including from the DoD PIEE portal).</li>
              <li><b>AI Predicted Bid Price</b> in three tiers: <b>Aggressive</b> (win-focused), <b>Recommended</b> (balanced), <b>Safe High</b> (protects margin).</li>
              <li><b>Pricing Analysis</b> — a plain-English explanation of the number.</li>
            </ul>
            <Callout kind="note">The price is built from the most similar past federal contract on USASpending.gov, adjusted for the new contract&apos;s length, scope, and inflation.</Callout>
          </Section>

          <Section id="comparables" icon={DollarSign} title="4. Comparable Contracts" subtitle="See and confirm what the price is based on.">
            <p className="text-sm text-slate-700 mb-1">Under the bid price, expand <b>&quot;Comparable contracts used.&quot;</b></p>
            <Step n={1}>Review the list — each shows the contractor, <b>annual rate</b>, and description.</Step>
            <Step n={2}>Click the contract that most closely matches this job.</Step>
            <Step n={3}>Set the <b>contract term</b> (base year + option years).</Step>
            <Step n={4}>The three price tiers update instantly from your choice.</Step>
            <Callout kind="tip">The AI picks a good default — but confirming the right comparable makes the price far more accurate.</Callout>
          </Section>

          <Section id="drafts" icon={FileText} title="5. Proposal Drafts" subtitle="Generate and refine the full proposal.">
            <Step n={1}>In an opportunity, click <b>Generate Draft</b>.</Step>
            <Step n={2}>ARBER reads the solicitation + attachments and writes a full proposal (a few minutes).</Step>
            <Step n={3}>Open it in <b>Proposal Workspace</b> — organized into sections (Cover Letter, Technical, Management Plan, Staffing, Past Performance, Compliance Matrix, CLIN Pricing, Reps &amp; Certs).</Step>
            <h4 className="text-xs font-bold text-slate-500 uppercase mt-3 mb-1">Refine it</h4>
            <ul className="text-sm text-slate-700 list-disc pl-5 space-y-1">
              <li><b>Edit</b> any section directly.</li>
              <li><b>AI Rewrite</b> — rewrite a section with an instruction.</li>
              <li><b>Assistant (Chat)</b> — chat to refine, ask questions, or attach files.</li>
              <li><b>Preview / Download PDF</b>, then <b>Mark Submitted</b>.</li>
            </ul>
            <Callout kind="warn">Complex drafts can take 15–20 minutes. If you see a connection message, the draft is usually still saving — check your Drafts list shortly after.</Callout>
          </Section>

          <Section id="pricing" icon={Table} title="6. Pricing Spreadsheet" subtitle="The government Excel template, filled automatically.">
            <Step n={1}>In the draft, click <b>Download Filled Excel</b>.</Step>
            <Step n={2}>ARBER fills every priced line — keeping the government&apos;s formatting, formulas, and layout — then downloads it.</Step>
            <Callout kind="note">The fill runs in the background and verifies its own math and structure before downloading, so the template is never broken.</Callout>
          </Section>

          <Section id="bidprices" icon={ListChecks} title="7. Bid Prices" subtitle="Every AI bid price in one place.">
            <p className="text-sm text-slate-700">Under <b>Opportunities → Bid Prices</b> is one searchable table of every bid price you&apos;ve generated. <b>Search</b> by solicitation #, title, or agency; <b>sort</b> by date or price; click <b>&quot;Open draft →&quot;</b> to jump to the proposal.</p>
          </Section>

          <Section id="subs" icon={Users} title="8. Subcontractors" subtitle="Build the team you bid with.">
            <ul className="text-sm text-slate-700 list-disc pl-5 space-y-1">
              <li><b>Your network</b> — filter by trade, location, insurance, experience, compliance; see ratings + teaming status.</li>
              <li><b>Discover</b> — automatically find new subs from federal sub-awards, primes, SAM.gov, and local listings. Add the good ones with one click.</li>
            </ul>
          </Section>

          {/* OUTREACH — elaborated */}
          <Section id="outreach" icon={Megaphone} title="9. Outreach (Email)" subtitle="Reach out to subcontractors and build relationships — automatically.">
            <p className="text-sm text-slate-700 mb-3">
              Outreach lets you run <b>automated email campaigns</b> to subcontractors, track every message, detect replies, and let the AI draft follow-ups — all from one place. It has three parts: <b>Overview</b>, <b>Sent Emails</b>, and <b>Settings</b>.
            </p>

            <h4 className="text-xs font-bold text-slate-500 uppercase mb-1 flex items-center gap-1"><Megaphone className="w-3.5 h-3.5" /> A. Overview — running a campaign</h4>
            <Step n={1}>Go to <b>Outreach → Overview</b> and click <b>New Campaign</b>.</Step>
            <Step n={2}>Select the <b>subcontractors</b> to contact (from your network) and the opportunity it relates to.</Step>
            <Step n={3}>The AI drafts a <b>Step 1 email</b> (a short capability/introduction message). Review and edit it.</Step>
            <Step n={4}>Set the <b>follow-up steps</b> — e.g. Step 2 after 3 days, Step 3 after 6 days if no reply.</Step>
            <Step n={5}>Launch. The system sends Step 1 and schedules the follow-ups automatically.</Step>
            <Callout kind="note">Each campaign respects your <b>daily send cap</b> and <b>step delays</b> from Settings, so you never look like spam.</Callout>

            <h4 className="text-xs font-bold text-slate-500 uppercase mt-4 mb-1 flex items-center gap-1"><Mail className="w-3.5 h-3.5" /> B. Sent Emails — tracking</h4>
            <ul className="text-sm text-slate-700 list-disc pl-5 space-y-1">
              <li>See every email with its live status: <b>Sent</b>, <b>Opened</b>, <b>Replied</b>, or <b>Bounced</b>.</li>
              <li>Filter by status or search by recipient/company.</li>
              <li>Click any row to see the full message and campaign it belongs to.</li>
            </ul>

            <h4 className="text-xs font-bold text-slate-500 uppercase mt-4 mb-1 flex items-center gap-1"><Reply className="w-3.5 h-3.5" /> C. Replies & AI follow-ups</h4>
            <Step n={1}>The system checks your inbox every few minutes (via IMAP) and <b>automatically detects replies</b>.</Step>
            <Step n={2}>When a sub replies with interest, the AI <b>drafts a follow-up reply</b> for you.</Step>
            <Step n={3}>Open the follow-up, review/edit it, attach any documents, and <b>send with one click</b>.</Step>
            <Callout kind="tip">This is the magic of Outreach — you set a campaign once, and the system handles sending, chasing, reply-detection, and drafting responses, so no interested sub slips through.</Callout>

            <h4 className="text-xs font-bold text-slate-500 uppercase mt-4 mb-1 flex items-center gap-1"><Settings className="w-3.5 h-3.5" /> D. Settings — one-time setup (required before sending)</h4>
            <p className="text-sm text-slate-700 mb-1">Go to <b>Outreach → Settings</b> and configure:</p>
            <ul className="text-sm text-slate-700 list-disc pl-5 space-y-1">
              <li><b>Sender identity</b> — your From name, reply-to email, phone, and signature.</li>
              <li><b>Sending method</b> — either <b>SendGrid</b> (recommended, free tier ~100/day) or your own <b>SMTP</b> (Gmail/Outlook with an app password).</li>
              <li><b>IMAP</b> — your inbox details, so the system can read replies. Usually the same account as SMTP.</li>
              <li><b>Defaults</b> — CC/BCC on every send, daily send cap, and Step 2 / Step 3 delays.</li>
              <li><b>Notifications</b> — get emailed when a follow-up draft is ready for you.</li>
            </ul>
            <Callout kind="warn">Emails will not send until Settings is configured with a valid SendGrid key or SMTP credentials and a verified sender.</Callout>

            <h4 className="text-xs font-bold text-slate-500 uppercase mt-4 mb-1 flex items-center gap-1"><Inbox className="w-3.5 h-3.5" /> Quick outreach checklist</h4>
            <ol className="text-sm text-slate-700 list-decimal pl-5 space-y-1">
              <li>Configure <b>Settings</b> (sender + SendGrid/SMTP + IMAP) — one time.</li>
              <li>Build your <b>Subcontractor</b> network (or use Discover).</li>
              <li>Create a <b>Campaign</b>, review the AI email, launch.</li>
              <li>Watch <b>Sent Emails</b> for opens/replies.</li>
              <li>Approve <b>AI follow-ups</b> to interested subs.</li>
            </ol>
          </Section>

          <Section id="settings" icon={Settings} title="10. Settings" subtitle="Configure your account and keys.">
            <h4 className="text-xs font-bold text-slate-500 uppercase mb-1">Company Profile</h4>
            <p className="text-sm text-slate-700">Fill in company details, NAICS codes, certifications, past-performance references, and upload your signature + cert documents. This feeds your proposals automatically.</p>
            <h4 className="text-xs font-bold text-slate-500 uppercase mt-3 mb-1">SAM.gov API Key</h4>
            <Step n={1}>Get a key at <span className="font-mono text-xs">sam.gov → Profile → Account Details → API Keys</span>.</Step>
            <Step n={2}>Paste it under <b>Settings → SAM.gov API Key</b> and click <b>Validate &amp; Save</b> (checked against SAM.gov before saving).</Step>
            <Callout kind="warn">Keys expire after ~60 days of inactivity or a password change. If scans return 0 results, renew here. Logging into sam.gov monthly keeps it alive.</Callout>
          </Section>

          <div className="text-center text-xs text-slate-400 py-4">ARBER — Standard Operating Procedures · Need help? Contact your administrator.</div>
        </div>
      </div>
    </div>
  );
}
