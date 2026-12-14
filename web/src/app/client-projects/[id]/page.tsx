'use client';

import { useEffect,useState } from 'react';
import { useParams } from 'next/navigation';
import { api } from '@/lib/api';
import { StatusPill } from '@/components/ui';

type Milestone={id:number;title:string;description:string;status:string;sort_order:number};
type Project={id:number;name:string;company_name:string;company_website:string|null;scope:string;service_code:string|null;status:string;public_contact_email:string|null;public_contact_phone:string|null};

export default function ClientProjectDetailPage(){
 const params=useParams(); const id=String(params.id);
 const [project,setProject]=useState<Project|null>(null); const [milestones,setMilestones]=useState<Milestone[]>([]); const [error,setError]=useState('');
 const load=()=>api.get<{project:Project;milestones:Milestone[]}>(`/api/client-projects/${id}`).then(x=>{setProject(x.project);setMilestones(x.milestones)}).catch(e=>setError(e.message||'Unable to load project'));
 useEffect(()=>{void load()},[id]);
 async function updateMilestone(mid:number,status:string){try{await api.patch(`/api/client-projects/${id}/milestones/${mid}`,{status});await load()}catch(e:any){setError(e.message||'Update failed')}}
 if(error)return <div className="text-sm text-red-300">{error}</div>;
 if(!project)return <div className="card skeleton h-32"/>;
 return <div className="mx-auto max-w-4xl animate-fade-up">
  <div className="mb-6"><p className="text-xs uppercase tracking-wider text-ink-muted">{project.company_name}</p><h1 className="mt-1 font-display text-2xl font-semibold text-ink">{project.name}</h1><div className="mt-2 flex items-center gap-3"><StatusPill status={project.status}/><span className="text-xs text-ink-muted">{project.service_code||'Custom project'}</span></div></div>
  <section className="card mb-6 p-5"><h2 className="mb-2 text-sm font-semibold text-ink">Agreed scope to confirm</h2><p className="whitespace-pre-wrap text-sm text-ink-soft">{project.scope}</p><div className="mt-3 text-xs text-ink-muted">Contact: {project.public_contact_email||project.public_contact_phone||'Add verified client contact details'}</div></section>
  <section className="card p-5"><h2 className="mb-4 text-sm font-semibold text-ink">Delivery milestones</h2><div className="space-y-4">{milestones.map(m=><div key={m.id} className="flex items-start justify-between gap-4 border-b border-obsidian-border/50 pb-4 last:border-0"><div><div className="text-sm font-medium text-ink">{m.sort_order}. {m.title}</div><p className="mt-1 text-xs text-ink-muted">{m.description}</p><div className="mt-2"><StatusPill status={m.status}/></div></div><select className="input max-w-40" value={m.status} onChange={e=>void updateMilestone(m.id,e.target.value)}><option value="pending">Pending</option><option value="in_progress">In progress</option><option value="blocked">Blocked</option><option value="completed">Completed</option><option value="skipped">Skipped</option></select></div>)}</div></section>
 </div>;
}
