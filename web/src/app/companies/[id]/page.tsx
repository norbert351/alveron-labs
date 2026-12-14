'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Globe, Loader2, RefreshCw, FileText, Send, Sparkles, History } from 'lucide-react';
import clsx from 'clsx';
import { api, type CompanyDetail, PIPELINE_STAGES } from '@/lib/api';
import { StatusPill, ServiceBadge, ConfidenceBar, EmptyState, timeAgo } from '@/components/ui';
import { JobStepper } from '@/components/JobStepper';
import { ScoreBadge } from '@/components/ScoreBadge';

export default function CompanyDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<CompanyDetail | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [stageNote, setStageNote] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactSource, setContactSource] = useState('');
  const [contactNote, setContactNote] = useState('');
  const [contactCandidates, setContactCandidates] = useState<any[]>([]);
  const [auditReports, setAuditReports] = useState<any[]>([]);

  const load = useCallback(() => {
    api
      .get<CompanyDetail>(`/api/companies/${id}`)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [id]);

  useEffect(() => {
    api.get<{ reports: any[] }>(`/api/companies/${id}/website-audits`).then((result) => setAuditReports(result.reports)).catch(() => {});
  }, [id]);

  async function runWebsiteAudit() {
    setBusy('website-audit');
    setMsg('');
    try {
      const result = await api.post<{ report: any }>(`/api/companies/${id}/website-audit`, {});
      setAuditReports((current) => [result.report, ...current]);
    } catch (e: any) {
      setMsg(e.message || 'Website audit failed');
    } finally {
      setBusy('');
    }
  }

  useEffect(() => {
    api.get<{ candidates: any[] }>(`/api/companies/${id}/contact-candidates`).then((result) => setContactCandidates(result.candidates)).catch(() => {});
  }, [id]);

  async function enrichContacts() {
    setBusy('contact-enrichment');
    setMsg('');
    try {
      const result = await api.post<{ candidates: any[] }>(`/api/companies/${id}/contact-enrichment`, {});
      setContactCandidates(result.candidates);
      setMsg(result.note);
    } catch (e: any) {
      setMsg(e.message || 'Contact enrichment failed');
    } finally {
      setBusy('');
    }
  }

  async function verifyContactCandidate(candidate: any) {
    if (!window.confirm('Have you checked the source page and confirmed this is a public business contact for this company?')) return;
    setBusy('verify-contact-' + candidate.id);
    setMsg('');
    try {
      await api.post(`/api/contact-candidates/${candidate.id}/verify`, { confirm: true });
      const result = await api.get<{ candidates: any[] }>(`/api/companies/${id}/contact-candidates`);
      setContactCandidates(result.candidates);
      load();
    } catch (e: any) {
      setMsg(e.message || 'Could not verify this contact');
    } finally {
      setBusy('');
    }
  }

  async function rejectContactCandidate(candidateId: number) {
    setBusy('reject-contact-' + candidateId);
    try {
      await api.patch(`/api/contact-candidates/${candidateId}`, { status: 'rejected' });
      const result = await api.get<{ candidates: any[] }>(`/api/companies/${id}/contact-candidates`);
      setContactCandidates(result.candidates);
    } catch (e: any) {
      setMsg(e.message || 'Could not reject this candidate');
    } finally {
      setBusy('');
    }
  }

  useEffect(() => {
    load();
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [load]);

  async function act(label: string, fn: () => Promise<unknown>) {
    setBusy(label);
    setMsg('');
    try {
      await fn();
      await load();
    } catch (e: any) {
      setMsg(e.message);
    } finally {
      setBusy('');
    }
  }

  async function changeStage(stage: string) {
    await act('stage', () => api.patch(`/api/companies/${data!.company.id}/stage`, { stage, note: stageNote || undefined }));
    setStageNote('');
  }

  if (error && !data) {
    return (
      <div className="mx-auto max-w-6xl">
        <div className="rounded-lg border border-red-500/25 bg-red-500/5 p-4 text-sm text-red-300">{error}</div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="card skeleton h-32" />
        <div className="card skeleton h-64" />
      </div>
    );
  }

  const { company, scan, report, opportunities, proposals, outreach, job, activity } = data;
  const jobActive = job && (job.status === 'pending' || job.status === 'running');
  const stageIndex = PIPELINE_STAGES.indexOf(company.stage as any);

  return (
    <div className="mx-auto max-w-6xl animate-fade-up">
      <Link href="/companies" className="mb-5 inline-flex items-center gap-1.5 text-xs text-ink-muted transition-colors hover:text-ink">
        <ArrowLeft size={13} /> Back to companies
      </Link>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">{company.name}</h1>
            <StatusPill status={company.status} />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-ink-soft">
            {company.website ? (
              <a href={company.website} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 hover:text-electric-bright">
                <Globe size={13} /> {company.website.replace(/^https?:\/\//, '')}
              </a>
            ) : (
              <div className="flex items-center gap-1.5 text-amber-300">
                <Globe size={13} /> Website not listed, verify online presence
              </div>
            )}
            {company.industry && <span className="text-ink-muted">{company.industry}</span>}
            {company.lead_source && (
              <span className="badge border-violet/30 bg-violet/10 text-violet-bright">lead: {company.lead_source}</span>
            )}
          </div>
          {company.notes && <p className="mt-2 max-w-2xl text-sm text-ink-muted">{company.notes}</p>}
        </div>
        {!jobActive && (
          <button
            className="btn-ghost"
            onClick={() => act('reanalyzing', () => api.post(`/api/companies/${company.id}/reanalyze`))}
            disabled={!!busy}
          >
            <RefreshCw size={14} className={busy ? 'animate-spin' : ''} /> Re-analyze
          </button>
        )}
      </div>

      {msg && (
        <div className="mb-4 rounded-lg border border-red-500/25 bg-red-500/5 p-3 text-xs text-red-300">{msg}</div>
      )}

      {/* CRM pipeline */}
      <div className="card mb-6 p-5 animate-fade-in">
        <div className="mb-3 flex items-center justify-between">
          <div className="section-title">CRM pipeline</div>
          <div className="flex items-center gap-2">
            <input
              className="input w-56"
              placeholder="Note for this stage change (optional)"
              value={stageNote}
              onChange={(e) => setStageNote(e.target.value)}
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {PIPELINE_STAGES.map((s, i) => (
            <button
              key={s}
              onClick={() => changeStage(s)}
              disabled={!!busy}
              className={clsx(
                'rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-all',
                s === company.stage
                  ? 'border-electric/60 bg-alveron-gradient/20 text-electric-bright shadow-[0_0_16px_rgba(61,126,255,0.15)]'
                  : i < stageIndex
                    ? 'border-obsidian-border bg-obsidian-raised text-ink-soft hover:border-electric/30'
                    : 'border-obsidian-border text-ink-muted hover:border-electric/30 hover:text-ink-soft'
              )}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <JobStepper job={job} />

          {report && report.status === 'completed' && (
            <div className="card card-hover p-5 animate-fade-in">
              <div className="section-title mb-3">Research summary</div>
              <p className="text-sm leading-relaxed text-ink-soft">{report.summary}</p>
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Info label="Products & services" value={company.products_services} />
                <Info label="Target customers" value={company.target_customers} />
                <Info label="Main offering" value={company.main_offering} />
                <Info label="Observable technology" value={(company.technologies || []).join(', ') || 'None detected'} mono />
              </div>
            </div>
          )}

          <section className="card p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="section-title">Website audit</div>
                <p className="mt-1 text-xs text-ink-muted">Static checks for SEO metadata, mobile viewport, headings, image alternatives and visible lead-capture paths.</p>
              </div>
              <button className="btn-primary" onClick={runWebsiteAudit} disabled={!!busy || !company.website}>
                {busy === 'website-audit' ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                Run audit
              </button>
            </div>
            {!company.website && <p className="text-xs text-amber-300">A verified website URL is needed before an audit can run.</p>}
            {auditReports.length > 0 ? (
              <div className="space-y-3">
                {auditReports.slice(0, 3).map((audit) => (
                  <div key={audit.id} className="flex items-center justify-between gap-3 rounded-lg bg-obsidian-raised p-3">
                    <div>
                      <div className="text-sm font-medium text-ink">Audit #{audit.id}</div>
                      <div className="text-[11px] text-ink-muted">{new Date(audit.created_at).toLocaleString()} · {Array.isArray(audit.findings) ? audit.findings.length : 0} findings</div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-lg text-ink">{audit.score ?? '—'}<span className="text-xs text-ink-muted">/100</span></div>
                      <div className="text-[10px] text-ink-muted">static audit score</div>
                    </div>
                  </div>
                ))}
                <p className="text-[11px] leading-relaxed text-ink-muted">Performance, Core Web Vitals, broken links and authenticated checkout are not tested by this audit.</p>
              </div>
            ) : (
              <p className="text-xs text-ink-muted">No saved website audit yet.</p>
            )}
          </section>

          {opportunities.length > 0 && (
            <div className="space-y-3">
              <div className="section-title">Detected opportunities</div>
              {opportunities.map((o) => (
                <div key={o.id} className="card card-hover p-5 animate-fade-in">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <ScoreBadge score={o.score} />
                    <ServiceBadge service={o.matched_service} />
                    <StatusPill status={o.status} />
                    <span className="ml-auto">
                      <ConfidenceBar value={o.confidence} />
                    </span>
                  </div>
                  <div className="text-sm font-medium text-ink">{o.problem}</div>
                  <div className="mt-2 text-sm leading-relaxed text-ink-soft">
                    <span className="text-ink-muted">Evidence: </span>
                    {o.evidence}
                  </div>
                  {o.business_impact && (
                    <div className="mt-2 text-sm text-ink-soft">
                      <span className="text-ink-muted">Impact: </span>
                      {o.business_impact}
                    </div>
                  )}
                  {o.recommended_solution && (
                    <div className="mt-2 rounded-lg border border-electric/15 bg-electric/5 p-3 text-sm text-ink-soft">
                      <span className="text-electric-bright">Solution: </span>
                      {o.recommended_solution}
                    </div>
                  )}
                  {o.score && (
                    <div className="mt-3 flex flex-wrap gap-3 rounded-lg bg-obsidian-raised/60 p-3 text-[11px] text-ink-soft">
                      <span>Evidence <b className="font-mono text-ink">{o.score_evidence_quality}</b></span>
                      <span>Severity <b className="font-mono text-ink">{o.score_problem_severity}</b></span>
                      <span>Fit <b className="font-mono text-ink">{o.score_alveron_fit}</b></span>
                      <span>Value <b className="font-mono text-ink">{o.score_operational_value}</b></span>
                      <span>Feasibility <b className="font-mono text-ink">{o.score_feasibility}</b></span>
                      <span>Complexity <b className="font-mono text-ink">{o.score_complexity}/5</b></span>
                      {o.score_rationale && <span className="w-full text-ink-muted">{o.score_rationale}</span>}
                    </div>
                  )}
                  {o.status === 'open' && (
                    <div className="mt-3 flex gap-2">
                      <button
                        className="btn-primary"
                        disabled={!!busy}
                        onClick={() => act('proposal', () => api.post(`/api/opportunities/${o.id}/proposal`))}
                      >
                        {busy === 'proposal' ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                        Generate proposal
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-6">
          {scan && (
            <div className="card p-5">
              <div className="section-title mb-3">Website scan</div>
              <div className="space-y-2 text-sm">
                <Row label="URL" value={scan.url.replace(/^https?:\/\//, '')} mono />
                <Row label="Pages fetched" value={String(scan.page_count)} />
                <Row label="Findings" value={String(scan.findings?.length || 0)} />
                <Row label="Status" value={scan.status} />
              </div>
            </div>
          )}

          <div className="card p-5">
            <div className="section-title mb-2">Verified public contact</div>
            {company.public_contact_email_verified && company.public_contact_email ? (
              <div className="mb-3 rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3 text-xs text-emerald-300">
                Verified email: {company.public_contact_email}
                <div className="mt-1 text-[11px] text-ink-muted">Source evidence is saved on this company record.</div>
              </div>
            ) : (
              <p className="mb-3 text-xs leading-relaxed text-ink-muted">Add an email address only after checking that it is publicly listed for this business. Alveron blocks sending until a contact is verified here.</p>
            )}
            <div className="space-y-2">
              <input className="input w-full" type="email" placeholder="Public contact email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} />
              <input className="input w-full" type="url" placeholder="Public source URL" value={contactSource} onChange={(e) => setContactSource(e.target.value)} />
              <textarea className="input min-h-20 w-full" placeholder="Where the address was found, for example the official contact page" value={contactNote} onChange={(e) => setContactNote(e.target.value)} />
              <button
                className="btn-primary w-full"
                disabled={!!busy || !contactEmail.trim() || !contactSource.trim() || !contactNote.trim()}
                onClick={() => {
                  if (!window.confirm('Have you checked that this email is publicly listed for this business?')) return;
                  void act('contact', () => api.patch(`/api/companies/${company.id}/contact`, {
                    email: contactEmail, source_url: contactSource, evidence_note: contactNote, confirm: true,
                  }));
                }}
              >
                {busy === 'contact' ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                Save verified contact
              </button>
            </div>
          </div>

          <div className="card p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <div className="section-title">Public contact discovery</div>
                <p className="mt-1 text-xs text-ink-muted">Find emails published in the company website. Every candidate needs human review.</p>
              </div>
              <button className="btn-ghost shrink-0" onClick={enrichContacts} disabled={!!busy || !company.website}>
                {busy === 'contact-enrichment' ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
                Find emails
              </button>
            </div>
            {contactCandidates.length ? (
              <div className="space-y-2">
                {contactCandidates.map((candidate) => (
                  <div key={candidate.id} className="rounded-lg border border-obsidian-border bg-obsidian-raised/50 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="break-all text-xs font-medium text-ink">{candidate.email}</span>
                      <StatusPill status={candidate.status} />
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-ink-muted">{candidate.evidence}</p>
                    <div className="mt-1 text-[10px] text-ink-muted">Confidence {Math.round(Number(candidate.confidence) * 100)}% · {candidate.extraction_method}</div>
                    <a href={candidate.source_url} target="_blank" rel="noreferrer" className="mt-1 inline-block text-[11px] text-electric-bright hover:underline">Open source page</a>
                    {candidate.status === 'pending' && (
                      <div className="mt-2 flex gap-2">
                        <button className="btn-primary text-xs" disabled={!!busy} onClick={() => verifyContactCandidate(candidate)}>Verify email</button>
                        <button className="btn-ghost text-xs" disabled={!!busy} onClick={() => rejectContactCandidate(candidate.id)}>Reject</button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : <p className="text-xs text-ink-muted">No public email candidates have been collected yet.</p>}
          </div>

          {proposals.length > 0 && (
            <div className="card p-5">
              <div className="section-title mb-3">Proposals</div>
              <div className="space-y-2.5">
                {proposals.map((p) => (
                  <div key={p.id} className="rounded-lg border border-obsidian-border bg-obsidian-raised/60 p-3">
                    <div className="mb-1 flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-xs font-medium text-ink-soft">
                        <FileText size={12} /> Proposal #{p.id}
                      </span>
                      <StatusPill status={p.status} />
                    </div>
                    <p className="line-clamp-2 text-xs leading-relaxed text-ink-muted">{p.opening}</p>
                    {p.status === 'draft' && (
                      <button
                        className="mt-2 inline-flex items-center gap-1 text-xs text-electric-bright hover:text-electric"
                        disabled={!!busy}
                        onClick={() => act('outreach', () => api.post(`/api/proposals/${p.id}/outreach`))}
                      >
                        {busy === 'outreach' ? <Loader2 size={11} className="animate-spin" /> : <Send size={11} />}
                        Generate outreach email
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {outreach.length > 0 && (
            <div className="card p-5">
              <div className="section-title mb-3">Outreach</div>
              <div className="space-y-2.5">
                {outreach.map((o) => (
                  <div key={o.id} className="rounded-lg border border-obsidian-border bg-obsidian-raised/60 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-medium text-ink">{o.subject}</span>
                      <StatusPill status={o.status} />
                    </div>
                    <div className="mt-1 text-[11px] text-ink-muted">
                      {o.status === 'sent' && o.sent_at ? `Sent ${timeAgo(o.sent_at)}` : `Drafted ${timeAgo(o.created_at)}`}
                      {o.approved_by && ` · approved by ${o.approved_by}`}
                      {o.latest_message && ` · ${o.latest_message.status}`}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="card p-5">
            <div className="mb-3 flex items-center gap-2">
              <History size={15} className="text-ink-muted" />
              <div className="section-title">Activity history</div>
            </div>
            {activity && activity.length > 0 ? (
              <div className="max-h-80 space-y-2 overflow-y-auto">
                {activity.map((a) => (
                  <div key={a.id} className="rounded-lg bg-obsidian-raised/50 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-ink-soft">{a.action.replace(/_/g, ' ')}</span>
                      <span className="shrink-0 text-[10px] text-ink-muted">{timeAgo(a.created_at)}</span>
                    </div>
                    {a.action === 'stage_changed' && a.detail && (
                      <div className="mt-0.5 text-[11px] text-ink-muted">
                        {a.detail.from} → {a.detail.to}
                        {a.detail.note ? ` · ${a.detail.note}` : ''}
                      </div>
                    )}
                    <div className="text-[10px] text-ink-muted">{a.actor}</div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-xs text-ink-muted">No activity yet</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Info({ label, value, mono }: { label: string; value: string | null; mono?: boolean }) {
  return (
    <div className="rounded-lg bg-obsidian-raised/60 p-3">
      <div className="text-[10px] font-medium uppercase tracking-wider text-ink-muted">{label}</div>
      <div className={`mt-1 text-xs text-ink-soft ${mono ? 'font-mono' : ''}`}>{value || '—'}</div>
    </div>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-xs text-ink-muted">{label}</span>
      <span className={`truncate text-xs text-ink-soft ${mono ? 'font-mono' : ''}`}>{value}</span>
    </div>
  );
}
