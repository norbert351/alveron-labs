export interface CompanyRow {
  id: number;
  name: string;
  website: string | null;
  notes: string;
  industry: string | null;
  products_services: string | null;
  target_customers: string | null;
  main_offering: string | null;
  technologies: string[];
  status: string;
  created_at: string;
  updated_at: string;
}

export interface JobStep {
  key: string;
  label: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  detail?: string;
}

export interface JobRow {
  id: number;
  company_id: number;
  type: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  current_step: string | null;
  steps: JobStep[];
  error: string | null;
  created_at: string;
  updated_at: string;
}

export interface OpportunityFinding {
  problem: string;
  evidence: string;
  confidence: number;
  business_impact: string;
  recommended_solution: string;
}

export interface DetectedOpportunity extends OpportunityFinding {
  matched_service: string;
  match_reason: string;
  expected_benefit: string;
}

export interface PublicContactForm {
  pageUrl: string;
  actionUrl: string;
  method: 'GET' | 'POST';
  sameOrigin: boolean;
  fields: Array<{ name: string | null; label: string | null; type: string; required: boolean }>;
  hasCaptcha: boolean;
  hasFileUpload: boolean;
}

export interface SiteSnapshot {
  url: string;
  title: string;
  metaDescription: string;
  h1s: string[];
  navLinks: string[];
  text: string;
  links: string[];
  tech: string[];
  pageCount: number;
  publicEmails?: Array<{ email: string; sourceUrl: string; evidence: string; confidence: number; method: 'mailto' | 'visible_text' }>;
  contactForms?: PublicContactForm[];
  contactPageLinks?: string[];
  auditSignals?: {
    hasViewportMeta: boolean;
    canonicalUrl: string | null;
    robotsMeta: string | null;
    hasOpenGraphTitle: boolean;
    hasOpenGraphDescription: boolean;
    formsCount: number;
    formFieldsCount: number;
    unlabeledFormFieldsCount: number;
    imagesCount: number;
    imagesMissingAltCount: number;
    buttonsCount: number;
    internalLinksCount: number;
    externalLinksCount: number;
    scriptCount: number;
  };
}

export interface ResearchResult {
  industry: string;
  products_services: string;
  target_customers: string;
  main_offering: string;
  technologies: string[];
  summary: string;
}
