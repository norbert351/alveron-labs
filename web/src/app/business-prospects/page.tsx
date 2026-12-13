'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { EmptyState, timeAgo } from '@/components/ui';

type Prospect = {
  id: number;
  name: string;
  website: string | null;
  website_status: string | null;
  industry: string | null;
  city: string | null;
  region: string | null;
  country: string | null;
  discovery_source: string | null;
  opportunity_count: number;
  created_at: string;
};

export default function BusinessProspectsPage() {
  const [prospects, setProspects] = useState<Prospect[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<number | null>(null);

  useEffect(() => {
    api.get<{ prospects: Prospect[] }>('/api/companies/without-website')
      .then((data) => setProspects(data.prospects))
      .catch((err) => setError(err.message || 'Unable to load business prospects'));
  }, []);

  async function verifyAbsent(id: number) {
    if (!window.confirm('Have you checked the business website and public profiles and confirmed that no official website exists?')) return;
    setBusy(id); setError('');
    try {
      await api.patch(`/api/companies/${id}/website-status`, { status: 'verified_absent' });
      setProspects((current) => current?.filter((item) => item.id !== id) || []);
    } catch (err: any) { setError(err.message || 'Unable to update website status'); }
    finally { setBusy(null); }
  }

  return (
    <div className="mx-auto max-w-6xl animate-fade-up">
      <div className="mb-8">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">Businesses Without Website Listings</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-muted">
          Businesses for which discovery sources returned no website URL. This is an unverified signal, so check their public profiles before making a website claim or sending a proposal.
        </p>
      </div>
      {error && <div className="mb-4 rounded-lg border border-red-500/25 bg-red-500/5 p-4 text-sm text-red-300">{error}</div>}
      {!prospects ? (
        <div className="card skeleton h-32" />
      ) : prospects.length === 0 ? (
        <EmptyState title="No prospects in this queue" hint="Run global business discovery with website_required set to false to collect businesses whose listings do not include a website." />
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead><tr className="border-b border-obsidian-border text-xs uppercase tracking-wider text-ink-muted">
                <th className="px-5 py-3">Business</th><th className="px-4 py-3">Location</th><th className="px-4 py-3">Industry</th><th className="px-4 py-3">Source</th><th className="px-4 py-3">Opportunities</th><th className="px-5 py-3">Added</th><th className="px-5 py-3">Review</th>
              </tr></thead>
              <tbody>
                {prospects.map((p) => <tr key={p.id} className="border-b border-obsidian-border/50 last:border-0 hover:bg-obsidian-raised/40">
                  <td className="px-5 py-4">
                    <Link href={`/companies/${p.id}`} className="font-medium text-ink hover:text-electric-bright">{p.name}</Link>
                    <div className="mt-1 text-xs text-amber-300">Website not listed, absence unverified</div>
                  </td>
                  <td className="px-4 py-4 text-ink-soft">{[p.city, p.region, p.country].filter(Boolean).join(', ') || 'Unknown'}</td>
                  <td className="px-4 py-4 text-ink-soft">{p.industry || 'Unknown'}</td>
                  <td className="px-4 py-4 text-ink-muted">{p.discovery_source || 'Public discovery'}</td>
                  <td className="px-4 py-4 font-mono text-ink-soft">{p.opportunity_count || 0}</td>
                  <td className="px-5 py-4 text-xs text-ink-muted">{timeAgo(p.created_at)}</td>
                  <td className="px-5 py-4"><button className="btn-ghost text-xs" disabled={busy !== null} onClick={() => void verifyAbsent(p.id)}>{busy === p.id ? 'Saving…' : 'Confirm no website'}</button></td>
                </tr>)}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
