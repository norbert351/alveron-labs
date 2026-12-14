'use client';

import { useEffect, useState } from 'react';
import { BriefcaseBusiness, ChevronDown, ChevronUp, RefreshCw } from 'lucide-react';
import { api } from '@/lib/api';

type Service = {
  code: string;
  name: string;
  description: string | null;
  keywords: string[];
  categories: string[];
  capabilities: string[];
  deliverables: string[];
  typical_delivery_days: number | null;
  pricing_guidance: string | null;
  technical_requirements: string[];
  active: boolean;
};

export default function ServicesPage() {
  const [services, setServices] = useState<Service[] | null>(null);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);

  async function load() {
    setError('');
    try {
      const data = await api.get<{ services: Service[] }>('/api/services');
      setServices(data.services);
    } catch (e: any) {
      setError(e.message || 'Could not load service catalogue');
    }
  }

  useEffect(() => { void load(); }, []);

  return (
    <div className="mx-auto max-w-6xl animate-fade-up">
      <div className="mb-8 flex items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">Service Catalogue</h1>
          <p className="mt-1 max-w-2xl text-sm text-ink-muted">The services Alveron can scope and deliver. Pricing and timelines remain subject to discovery and written agreement.</p>
        </div>
        <button className="btn-ghost" onClick={() => void load()}><RefreshCw size={14} /> Refresh</button>
      </div>

      {error && <div className="mb-4 rounded-lg border border-red-500/25 bg-red-500/5 p-4 text-sm text-red-300">{error}</div>}
      {!services ? (
        <div className="grid gap-3 md:grid-cols-2">{Array.from({ length: 4 }).map((_, i) => <div key={i} className="card skeleton h-40" />)}</div>
      ) : services.length === 0 ? (
        <div className="card p-8 text-center text-sm text-ink-muted">No active services are configured.</div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {services.map((service) => {
            const isOpen = expanded === service.code;
            return (
              <section key={service.code} className="card p-5">
                <div className="flex items-start gap-3">
                  <div className="rounded-lg border border-electric/20 bg-electric/10 p-2 text-electric-bright"><BriefcaseBusiness size={17} /></div>
                  <div className="min-w-0 flex-1">
                    <h2 className="font-medium text-ink">{service.name}</h2>
                    <p className="mt-1 text-sm leading-relaxed text-ink-muted">{service.description}</p>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap gap-1.5">
                  {(service.categories || []).map((category) => <span key={category} className="badge border-obsidian-border bg-obsidian-raised text-ink-soft">{category}</span>)}
                </div>
                <button className="mt-4 flex w-full items-center justify-between border-t border-obsidian-border pt-3 text-xs font-medium text-ink-soft hover:text-ink" onClick={() => setExpanded(isOpen ? null : service.code)}>
                  {isOpen ? 'Hide delivery details' : 'View capabilities and deliverables'}
                  {isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>
                {isOpen && (
                  <div className="mt-3 space-y-4">
                    <div>
                      <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Capabilities</h3>
                      <ul className="space-y-1.5 text-xs text-ink-soft">{(service.capabilities || []).map((item) => <li key={item}>• {item}</li>)}</ul>
                    </div>
                    <div>
                      <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Typical deliverables</h3>
                      <ul className="space-y-1.5 text-xs text-ink-soft">{(service.deliverables || []).map((item) => <li key={item}>• {item}</li>)}</ul>
                    </div>
                    <div>
                      <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Technical requirements</h3>
                      <p className="text-xs leading-relaxed text-ink-soft">{(service.technical_requirements || []).join(' · ') || 'Confirm during discovery.'}</p>
                    </div>
                    <div className="rounded-lg bg-obsidian-raised p-3">
                      <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">Pricing and timeline</h3>
                      <p className="text-xs leading-relaxed text-ink-soft">{service.pricing_guidance || 'Quote after discovery.'}</p>
                      <p className="mt-1 text-[11px] text-ink-muted">{service.typical_delivery_days ? 'Typical delivery: ' + service.typical_delivery_days + ' days, subject to scope.' : 'Delivery timeline is set after requirements and dependencies are confirmed.'}</p>
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
