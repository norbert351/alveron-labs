'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Loader2, Send, ArrowUpRight } from 'lucide-react';
import { api, type Proposal } from '@/lib/api';
import { StatusPill, ServiceBadge, EmptyState, timeAgo } from '@/components/ui';

export default function ProposalsPage() {
  const [props, setProps] = useState<Proposal[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<number | null>(null);
  const [contactDrafts, setContactDrafts] = useState<Record<number, any>>({});

  const load = useCallback(async () => {
    try {
      const [proposalData, draftData] = await Promise.all([
        api.get<{ proposals: Proposal[] }>('/api/proposals'),
        api.get<{ drafts: any[] }>('/api/contact-form-drafts'),
      ]);
      setProps(proposalData.proposals);
      const latest: Record<number, any> = {};
      for (const draft of draftData.drafts) {
        if (!latest[draft.proposal_id]) latest[draft.proposal_id] = draft;
      }
      setContactDrafts(latest);
    } catch (e: any) {
      setError(e.message || 'Could not load proposals');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function markAccepted(p: Proposal) {
    if (!window.confirm('Confirm that this client has accepted the proposal and create a delivery project?')) return;
    setBusy(p.id);
    try {
      const result = await api.post<{ project: { id: number } }>(`/api/proposals/${p.id}/accept`);
      load();
      window.location.href = `/client-projects/${result.project.id}`;
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  }

  async function prepareContactForm(p: Proposal) {
    setBusy(p.id);
    setError('');
    try {
      const result = await api.post<{ draft: any }>(`/api/proposals/${p.id}/contact-form-draft`, {});
      setContactDrafts((current) => ({ ...current, [p.id]: result.draft }));
    } catch (e: any) {
      const links = Array.isArray(e.contact_page_links) ? e.contact_page_links.join(', ') : '';
      setError((e.message || 'Could not prepare contact form draft') + (links ? ' Contact pages found: ' + links : ''));
    } finally {
      setBusy(null);
    }
  }

  async function markContactFormSubmitted(draft: any) {
    if (!window.confirm('Have you manually reviewed and submitted this message on the company website?')) return;
    setBusy(draft.proposal_id);
    try {
      const result = await api.patch<{ draft: any }>(`/api/contact-form-drafts/${draft.id}`, {
        status: 'submitted', confirm: true, notes: 'Marked submitted by dashboard user after manual form submission.',
      });
      setContactDrafts((current) => ({ ...current, [draft.proposal_id]: result.draft }));
    } catch (e: any) {
      setError(e.message || 'Could not update contact form draft');
    } finally {
      setBusy(null);
    }
  }

  async function generateOutreach(p: Proposal) {
    setBusy(p.id);
    try {
      await api.post(`/api/proposals/${p.id}/outreach`);
      load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="mx-auto max-w-5xl animate-fade-up">
      <div className="mb-8">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">Proposals</h1>
        <p className="mt-1 text-sm text-ink-muted">Personalized proposals, reviewed by a human before outreach</p>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-red-500/25 bg-red-500/5 p-4 text-sm text-red-300">{error}</div>
      )}

      {!props ? (
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="card skeleton h-48" />
          ))}
        </div>
      ) : props.length === 0 ? (
        <EmptyState title="No proposals yet" hint="Generate a proposal from an opportunity to get started" />
      ) : (
        <div className="space-y-5">
          {props.map((p) => (
            <div key={p.id} className="card card-hover p-6 animate-fade-in">
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <span className="font-display text-base font-semibold text-ink">Proposal #{p.id}</span>
                <Link href={`/companies/${p.company_id}`} className="inline-flex items-center gap-1 text-xs text-ink-muted hover:text-electric-bright">
                  {p.company_name} <ArrowUpRight size={11} />
                </Link>
                <span className="ml-auto flex items-center gap-2">
                  <StatusPill status={p.status} />
                  <span className="text-xs text-ink-muted">{timeAgo(p.created_at)}</span>
                </span>
              </div>

              <p className="text-sm leading-relaxed text-ink">{p.opening}</p>

              <div className="mt-4 space-y-2.5">
                <Section label="Observed opportunity" text={p.observed_opportunity} />
                <Section label="Evidence" text={p.evidence} />
                <Section label="Suggested solution" text={p.suggested_solution} accent />
                <Section label="Expected benefit" text={p.expected_benefit} />
                <Section label="Next step" text={p.next_step} />
                <Section label="Scope summary" text={p.scope_summary || ''} accent />
                <ArraySection label="Deliverables" items={p.deliverables || []} />
                <ArraySection label="Assumptions to confirm" items={p.assumptions || []} />
                <ArraySection label="Out of scope" items={p.exclusions || []} />
                <Section label="Pricing guidance" text={p.pricing_guidance || ''} />
                <Section label="Timeline guidance" text={p.timeline_guidance || ''} />
              </div>

              {contactDrafts[p.id] && (
                <div className="mt-4 rounded-lg border border-obsidian-border bg-obsidian-raised/50 p-4">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-ink">Contact form draft #{contactDrafts[p.id].id}</span>
                    <StatusPill status={contactDrafts[p.id].status} />
                  </div>
                  <a href={contactDrafts[p.id].target_page_url} target="_blank" rel="noreferrer" className="text-xs text-electric-bright hover:underline">Open public contact form page</a>
                  <div className="mt-1 text-[10px] text-ink-muted">
                    {contactDrafts[p.id].method} · {contactDrafts[p.id].same_origin ? 'same-origin form' : 'external form endpoint'}
                    {contactDrafts[p.id].has_captcha ? ' · CAPTCHA detected' : ''}
                    {contactDrafts[p.id].has_file_upload ? ' · file upload field present' : ''}
                  </div>
                  <textarea className="input mt-3 min-h-36 w-full text-xs" readOnly value={contactDrafts[p.id].message_body} />
                  {contactDrafts[p.id].status === 'draft' && (
                    <button className="btn-ghost mt-2" disabled={busy !== null} onClick={() => void markContactFormSubmitted(contactDrafts[p.id])}>
                      Mark manually submitted
                    </button>
                  )}
                  <p className="mt-2 text-[10px] text-ink-muted">Alveron prepares the message only. Review the page and submit it yourself. No form data or credentials are sent automatically.</p>
                </div>
              )}

              {p.status !== 'accepted' && (
                <div className="mt-4 border-t border-obsidian-border pt-4">
                  <div className="flex flex-wrap gap-2">
                    {p.status !== 'sent' && <button className="btn-ghost" disabled={busy !== null} onClick={() => generateOutreach(p)}>
                      {busy === p.id ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                      Generate outreach email
                    </button>}
                    <button className="btn-ghost" disabled={busy !== null || p.status === 'accepted'} onClick={() => prepareContactForm(p)}>
                      {busy === p.id ? <Loader2 size={14} className="animate-spin" /> : null}
                      Prepare contact form draft
                    </button>
                    <button className="btn-primary" disabled={busy !== null} onClick={() => markAccepted(p)}>
                      {busy === p.id ? <Loader2 size={14} className="animate-spin" /> : null}
                      Confirm client acceptance
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Section({ label, text, accent }: { label: string; text: string; accent?: boolean }) {
  if (!text) return null;
  return (
    <div>
      <div className="text-[10px] font-medium uppercase tracking-wider text-ink-muted">{label}</div>
      <p className={`mt-0.5 text-sm leading-relaxed ${accent ? 'text-electric-bright' : 'text-ink-soft'}`}>{text}</p>
    </div>
  );
}


function ArraySection({ label, items }: { label: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <div className="text-[10px] font-medium uppercase tracking-wider text-ink-muted">{label}</div>
      <ul className="mt-1 space-y-1 text-sm text-ink-soft">
        {items.map((item, index) => <li key={index}>• {item}</li>)}
      </ul>
    </div>
  );
}
