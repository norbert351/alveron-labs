'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { EmptyState, StatusPill, timeAgo } from '@/components/ui';

type Project = {
  id: number;
  name: string;
  company_name: string;
  service_code: string | null;
  status: string;
  completed_milestones: number;
  total_milestones: number;
  created_at: string;
};

export default function ClientProjectsPage() {
  const [projects,setProjects]=useState<Project[]|null>(null);
  const [error,setError]=useState('');
  useEffect(()=>{api.get<{projects:Project[]}>('/api/client-projects').then(x=>setProjects(x.projects)).catch(e=>setError(e.message||'Unable to load projects'));},[]);
  return <div className="mx-auto max-w-6xl animate-fade-up">
    <div className="mb-8"><h1 className="font-display text-2xl font-semibold tracking-tight text-ink">Client Projects</h1><p className="mt-1 text-sm text-ink-muted">Accepted proposals, delivery milestones and client handoff.</p></div>
    {error && <div className="mb-4 rounded-lg border border-red-500/25 bg-red-500/5 p-4 text-sm text-red-300">{error}</div>}
    {!projects ? <div className="card skeleton h-32"/> : projects.length===0 ? <EmptyState title="No client projects yet" hint="When a prospect accepts a proposal, use the proposal's Accept action to create a project and its initial delivery milestones."/> :
      <div className="card overflow-hidden"><div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr className="border-b border-obsidian-border text-xs uppercase tracking-wider text-ink-muted"><th className="px-5 py-3">Project</th><th className="px-4 py-3">Service</th><th className="px-4 py-3">Progress</th><th className="px-4 py-3">Status</th><th className="px-5 py-3">Created</th></tr></thead><tbody>{projects.map(p=><tr key={p.id} className="border-b border-obsidian-border/50 last:border-0 hover:bg-obsidian-raised/40"><td className="px-5 py-4"><Link href={`/client-projects/${p.id}`} className="font-medium text-ink hover:text-electric-bright">{p.name}</Link><div className="text-xs text-ink-muted">{p.company_name}</div></td><td className="px-4 py-4 text-ink-soft">{p.service_code||'Custom project'}</td><td className="px-4 py-4 font-mono text-ink-soft">{p.completed_milestones}/{p.total_milestones}</td><td className="px-4 py-4"><StatusPill status={p.status}/></td><td className="px-5 py-4 text-xs text-ink-muted">{timeAgo(p.created_at)}</td></tr>)}</tbody></table></div></div>}
  </div>;
}
