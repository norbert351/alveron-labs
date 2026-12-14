import { extractPublicContactForms, extractPublicEmails } from '../src/modules/websiteFetcher.ts';
import { auditSiteSnapshot } from '../src/modules/websiteAudit.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { classifyOpportunityType, normalizeArbeitnow, normalizeHackerNews, normalizeJobicy, normalizeRemotive, normalizeRemoteOk, safeListingUrl, salaryRange } from '../src/opportunities/discovery.ts';

const sourceRunMigration = readFileSync(
  new URL('../src/db/migrations/007_opportunity_source_runs.sql', import.meta.url),
  'utf8'
);

const migration = readFileSync(
  new URL('../src/db/migrations/006_unified_opportunities.sql', import.meta.url),
  'utf8'
);

test('unified opportunity migration is additive and repeatable', () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS opportunity_records/i);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS opportunity_profiles/i);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS opportunity_source_runs/i);
  assert.match(migration, /CREATE INDEX IF NOT EXISTS/i);
  assert.doesNotMatch(migration, /\bDROP\s+(TABLE|COLUMN|INDEX)\b/i);
  assert.doesNotMatch(migration, /\bDELETE\s+FROM\b/i);
});

test('unified opportunity schema supports all six planned channels', () => {
  for (const channel of [
    'remote_job',
    'paid_task',
    'agency_contract',
    'business_lead',
    'paid_research',
    'technical_content',
  ]) {
    assert.ok(migration.includes(channel), `missing channel: ${channel}`);
  }
});

test('opportunity schema stores provenance, evidence, fit and review state', () => {
  for (const field of [
    'source_name',
    'source_url',
    'external_id',
    'dedupe_key',
    'required_skills',
    'evidence',
    'fit_score',
    'verification_status',
    'deadline_at',
    'status',
  ]) {
    assert.match(migration, new RegExp('\\b' + field + '\\b', 'i'), `missing field: ${field}`);
  }
});

test('Fastify exposes the profile and scoring endpoints', () => {
  const routes = readFileSync(
    new URL('../src/routes/opportunityRecords.ts', import.meta.url),
    'utf8'
  );
  assert.match(routes, /GET\x27, async|app\.get\('\/api\/opportunity-profile'/);
  assert.match(routes, /app\.put\('\/api\/opportunity-profile'/);
  assert.match(routes, /app\.post\('\/api\/opportunity-records\/:id\/score'/);
});


test('salary parser handles ranges, shorthand and missing compensation', () => {
  assert.deepEqual(salaryRange('$45k - $60k'), { min: 45000, max: 60000, currency: 'USD' });
  assert.deepEqual(salaryRange('€2,000 - €3,500 monthly'), { min: 2000, max: 3500, currency: 'EUR' });
  assert.deepEqual(salaryRange('Competitive'), { min: null, max: null, currency: null });
});

test('provider listing URLs are restricted to HTTPS and their source domain', () => {
  assert.equal(safeListingUrl('https://remoteok.com/jobs/123', 'remoteok.com'), 'https://remoteok.com/jobs/123');
  assert.equal(safeListingUrl('http://remoteok.com/jobs/123', 'remoteok.com'), null);
  assert.equal(safeListingUrl('https://evil.example/jobs/123', 'remoteok.com'), null);
});

test('RemoteOK and Remotive records normalize source links and required fields', () => {
  const remoteOk = normalizeRemoteOk({
    id: 123, position: 'TypeScript Engineer', company: 'Example',
    url: 'https://remoteok.com/remote-jobs/123', salary_min: 80000, salary_max: 100000,
    tags: ['typescript', 'react'], description: '<p>Build web apps</p>',
  });
  assert.ok(remoteOk);
  assert.equal(remoteOk.source, 'RemoteOK');
  assert.equal(remoteOk.salaryMin, 80000);
  assert.deepEqual(remoteOk.tags, ['typescript', 'react']);

  const remotive = normalizeRemotive({
    id: 456, title: 'Technical Writer', company_name: 'Docs Co',
    url: 'https://remotive.com/remote-jobs/writing/technical-writer-456',
    description: '<p>Write developer docs</p>', salary: '$50k - $70k',
    category: 'Writing', tags: ['documentation'],
  });
  assert.ok(remotive);
  assert.equal(remotive.salaryMin, 50000);
  assert.equal(remotive.salaryMax, 70000);
  assert.equal(classifyOpportunityType(remotive), 'technical_content');
});

test('provider classifier defaults ambiguous roles to remote jobs', () => {
  const job = normalizeRemoteOk({
    id: 99, position: 'Software Engineer', company: 'Example',
    url: 'https://remoteok.com/remote-jobs/99', tags: ['typescript'],
  });
  assert.ok(job);
  assert.equal(classifyOpportunityType(job), 'remote_job');
});

test('source run migration adds nullable lineage without rewriting existing data', () => {
  assert.match(sourceRunMigration, /ADD COLUMN IF NOT EXISTS source_run_id/i);
  assert.match(sourceRunMigration, /REFERENCES opportunity_source_runs\(id\) ON DELETE SET NULL/i);
  assert.match(sourceRunMigration, /CREATE INDEX IF NOT EXISTS/i);
  assert.doesNotMatch(sourceRunMigration, /\bDROP\s+(TABLE|COLUMN|INDEX)\b/i);
});

test('Hacker News adapter only keeps actionable, category-matched comments', () => {
  const hit = normalizeHackerNews({
    objectID: '987654',
    story_title: 'Ask HN: Who is hiring?',
    comment_text: 'We are looking for a freelance TypeScript developer for a paid short-term contract. Remote worldwide.',
    author: 'sample-company',
    created_at: '2026-11-08T12:00:00.000Z',
  }, 'paid_task');
  assert.ok(hit);
  assert.equal(hit.source, 'Hacker News');
  assert.equal(hit.forcedType, 'paid_task');
  assert.equal(hit.isRemote, true);
  assert.ok(hit.tags.includes('TypeScript'));
  assert.match(hit.url, /news\.ycombinator\.com\/item\?id=987654/);

  const irrelevant = normalizeHackerNews({
    objectID: '987655',
    comment_text: 'I used to freelance as a developer and learned TypeScript.',
  }, 'paid_task');
  assert.equal(irrelevant, null);
});

test('Hacker News paid research comments are classified only with paid-study evidence', () => {
  const hit = normalizeHackerNews({
    objectID: '987656',
    comment_text: 'We are recruiting participants for a paid user research study. Looking for developers.',
    author: 'research-team',
  }, 'paid_research');
  assert.ok(hit);
  assert.equal(hit.forcedType, 'paid_research');
  assert.equal(normalizeHackerNews({
    objectID: '987657',
    comment_text: 'We are looking for a research analyst to join our team.',
  }, 'paid_research'), null);
});

test('procurement opportunities have a distinct persisted type and classifier', () => {
  const procurementMigration = readFileSync(
    new URL('../src/db/migrations/016_procurement_opportunities.sql', import.meta.url),
    'utf8'
  );
  assert.match(procurementMigration, /'procurement'/);
  const sample = normalizeArbeitnow({
    slug: 'rfp-1', title: 'Software RFP', company_name: 'Public Buyer',
    url: 'https://arbeitnow.com/jobs/rfp-1',
    description: 'Invitation to bid for software development services.',
  });
  assert.ok(sample);
  assert.equal(classifyOpportunityType({ ...sample, title: 'Request for Proposal: Software Development', description: 'Invitation to bid for IT services.' }), 'procurement');
});

test('opportunity outcome migration stores a durable human event history', () => {
  const outcomes = readFileSync(
    new URL('../src/db/migrations/008_opportunity_outcomes.sql', import.meta.url),
    'utf8'
  );
  assert.match(outcomes, /CREATE TABLE IF NOT EXISTS opportunity_outcomes/i);
  assert.match(outcomes, /REFERENCES opportunity_records\(id\) ON DELETE CASCADE/i);
  for (const event of ['approved', 'rejected', 'applied', 'interview', 'offer', 'won', 'lost', 'no_response', 'follow_up']) {
    assert.ok(outcomes.includes("'" + event + "'"), 'missing outcome event: ' + event);
  }
  assert.doesNotMatch(outcomes, /\bDROP\s+(TABLE|COLUMN|INDEX)\b/i);
});

test('Arbeitnow and Jobicy public job feeds normalize and retain source provenance', () => {
  const arbeitnow = normalizeArbeitnow({
    slug: 'sample-role-123', title: 'Backend Engineer', company_name: 'Example Co',
    url: 'https://www.arbeitnow.com/jobs/sample-role-123',
    description: '<p>Build APIs with Node.js</p>', remote: true,
    location: 'Worldwide', job_types: ['Full-time'], tags: ['Node.js'],
    created_at: '2026-12-01T00:00:00.000Z',
  });
  assert.ok(arbeitnow);
  assert.equal(arbeitnow.source, 'Arbeitnow');
  assert.equal(arbeitnow.isRemote, true);
  assert.equal(arbeitnow.description, 'Build APIs with Node.js');

  const jobicy = normalizeJobicy({
    id: 12345, jobTitle: 'Frontend Engineer', companyName: 'Web Co',
    url: 'https://jobicy.com/jobs/12345',
    jobDescription: '<p>React and TypeScript</p>', jobGeo: 'Remote',
    jobType: 'Full-time', pubDate: '2026-12-01T00:00:00.000Z',
    annualSalaryMin: 70000, annualSalaryMax: 90000, salaryCurrencyCode: 'USD',
    jobIndustry: ['Technology'],
  });
  assert.ok(jobicy);
  assert.equal(jobicy.source, 'Jobicy');
  assert.equal(jobicy.salaryMin, 70000);
  assert.equal(jobicy.salaryMax, 90000);
  assert.equal(jobicy.currency, 'USD');
  assert.equal(normalizeJobicy({ id: 1, jobTitle: 'Unsafe', url: 'https://evil.example/jobs/1' }), null);
});

test('website audit, service catalogue and contact enrichment migrations are additive', () => {
  const auditMigration = readFileSync(new URL('../src/db/migrations/015_website_audits_service_catalog.sql', import.meta.url), 'utf8');
  const proposalMigration = readFileSync(new URL('../src/db/migrations/017_service_specific_proposals.sql', import.meta.url), 'utf8');
  const contactsMigration = readFileSync(new URL('../src/db/migrations/018_public_contact_candidates.sql', import.meta.url), 'utf8');
  assert.match(auditMigration, /CREATE TABLE IF NOT EXISTS website_audit_reports/i);
  assert.match(auditMigration, /ON CONFLICT \(code\) DO UPDATE/i);
  for (const code of ['website_development','ecommerce','website_redesign','seo_improvement','api_integration','ai_automation','crm_system','business_dashboard','mobile_app','maintenance_support']) {
    assert.ok(auditMigration.includes("'" + code + "'"), 'missing service: ' + code);
  }
  assert.match(proposalMigration, /scope_summary/);
  assert.match(proposalMigration, /deliverables JSONB/);
  assert.match(contactsMigration, /CREATE TABLE IF NOT EXISTS company_contact_candidates/i);
  assert.match(contactsMigration, /UNIQUE \(company_id,email,source_url\)/i);
  for (const migration of [auditMigration,proposalMigration,contactsMigration]) {
    assert.doesNotMatch(migration, /\bDROP\s+(TABLE|COLUMN|INDEX)\b/i);
  }
});

test('opportunity source freshness tracks reachability without equating it to open status', () => {
  const migration = readFileSync(new URL('../src/db/migrations/022_opportunity_source_freshness.sql', import.meta.url), 'utf8');
  const sourceChecks = readFileSync(new URL('../src/opportunities/sourceVerification.ts', import.meta.url), 'utf8');
  const routes = readFileSync(new URL('../src/routes/opportunityIntelligence.ts', import.meta.url), 'utf8');
  assert.match(migration, /source_checked_at/);
  assert.match(migration, /source_http_status/);
  assert.match(sourceChecks, /redirect: 'manual'/);
  assert.match(sourceChecks, /response.status === 404 \|\| response.status === 410/);
  assert.match(routes, /source_reachable_unverified/);
  assert.match(routes, /check.state === 'not_found'/);
});

test('initial outreach approval checks recipient verification before queueing', () => {
  const routes = readFileSync(new URL('../src/routes/outreach.ts', import.meta.url), 'utf8');
  assert.match(routes, /public_contact_email_verified/);
  assert.match(routes, /Verify a public company contact email with source evidence before approving outreach/);
});

test('automation outbox supports leased retries and project creation events', () => {
  const migration = readFileSync(new URL('../src/db/migrations/021_automation_outbox.sql', import.meta.url), 'utf8');
  const webhooks = readFileSync(new URL('../src/routes/webhooks.ts', import.meta.url), 'utf8');
  const proposals = readFileSync(new URL('../src/routes/proposals.ts', import.meta.url), 'utf8');
  assert.match(migration, /CREATE TABLE IF NOT EXISTS automation_outbox/i);
  assert.match(migration, /'dead_letter'/);
  assert.match(webhooks, /FOR UPDATE SKIP LOCKED/);
  assert.match(webhooks, /automation-outbox\/:id\/ack/);
  assert.match(webhooks, /automation-outbox\/:id\/fail/);
  assert.match(proposals, /client_project\.created:/);
  assert.match(proposals, /ON CONFLICT \(event_key\) DO NOTHING/);
});

test('contact form drafts are stored as manual-only records', () => {
  const migration = readFileSync(new URL('../src/db/migrations/020_contact_form_drafts.sql', import.meta.url), 'utf8');
  assert.match(migration, /CREATE TABLE IF NOT EXISTS contact_form_drafts/i);
  assert.match(migration, /status IN \('draft','submitted','dismissed'\)/i);
  assert.match(migration, /form_fields JSONB/);
  assert.match(migration, /has_captcha BOOLEAN/);
  assert.doesNotMatch(migration, /\bDROP\s+(TABLE|COLUMN|INDEX)\b/i);
  const routes = readFileSync(new URL('../src/routes/proposals.ts', import.meta.url), 'utf8');
  assert.match(routes, /app\.post\('\/api\/proposals\/:id\/contact-form-draft'/);
  assert.match(routes, /Alveron does not submit this form/);
});

test('client project update migration keeps an append-only project timeline', () => {
  const migration = readFileSync(new URL('../src/db/migrations/019_client_project_updates.sql', import.meta.url), 'utf8');
  assert.match(migration, /CREATE TABLE IF NOT EXISTS client_project_updates/i);
  assert.match(migration, /visibility IN \('internal','client'\)/i);
  assert.match(migration, /update_type IN \('note','status','milestone','handover'\)/i);
  assert.doesNotMatch(migration, /\bDROP\s+(TABLE|COLUMN|INDEX)\b/i);
  const routes = readFileSync(new URL('../src/routes/clientProjects.ts', import.meta.url), 'utf8');
  assert.match(routes, /app\.get\('\/api\/client-projects\/:id\/updates'/);
  assert.match(routes, /app\.post\('\/api\/client-projects\/:id\/updates'/);
});

test('contact form extraction returns field metadata without collecting values', () => {
  const forms = extractPublicContactForms(
    '<html><body><form action="/contact/send" method="post"><label for="full-name">Full name</label><input id="full-name" name="name" required value="private"><input name="email" type="email" aria-label="Work email"><textarea name="message"></textarea><div class="g-recaptcha"></div><input name="attachment" type="file"></form></body></html>',
    'https://company.example/contact'
  );
  assert.equal(forms.length, 1);
  assert.equal(forms[0].actionUrl, 'https://company.example/contact/send');
  assert.equal(forms[0].method, 'POST');
  assert.equal(forms[0].sameOrigin, true);
  assert.equal(forms[0].hasCaptcha, true);
  assert.equal(forms[0].hasFileUpload, true);
  assert.equal(forms[0].fields.length, 4);
  assert.equal(forms[0].fields[0].label, 'Full name');
  assert.equal(forms[0].fields[0].required, true);
  assert.ok(!JSON.stringify(forms).includes('private'));
});

test('public contact forms expose only metadata and manual submission targets', () => {
  const forms = extractPublicContactForms(
    '<form action="/contact/send" method="post"><label for="name">Name</label><input id="name" name="name" value="private"><textarea name="message"></textarea><div class="hcaptcha"></div></form>',
    'https://business.example/contact'
  );
  assert.equal(forms.length, 1);
  assert.equal(forms[0].actionUrl, 'https://business.example/contact/send');
  assert.equal(forms[0].method, 'POST');
  assert.equal(forms[0].sameOrigin, true);
  assert.equal(forms[0].hasCaptcha, true);
  assert.ok(!JSON.stringify(forms).includes('private'));
});

test('public email extraction keeps source evidence and filters placeholder domains', () => {
  const candidates = extractPublicEmails(
    '<html><body><a href="mailto:hello@realbusiness.com">Email us</a><p>For support contact support@realbusiness.com or test@example.com</p></body></html>',
    'https://realbusiness.com/contact'
  );
  assert.equal(candidates.length, 2);
  assert.equal(candidates.find((item) => item.email === 'hello@realbusiness.com')?.method, 'mailto');
  assert.equal(candidates.find((item) => item.email === 'hello@realbusiness.com')?.confidence, 0.95);
  assert.equal(candidates.find((item) => item.email === 'support@realbusiness.com')?.method, 'visible_text');
  assert.ok(candidates.every((item) => item.sourceUrl === 'https://realbusiness.com/contact'));
  assert.ok(candidates.every((item) => !item.email.includes('example.com')));
});

test('static website audit reports only observed HTML signals and explicit test limits', () => {
  const audit = auditSiteSnapshot({
    url: 'https://example.com/',
    title: '',
    metaDescription: '',
    h1s: [],
    navLinks: [],
    text: 'Example business website',
    links: [],
    tech: [],
    pageCount: 1,
    auditSignals: {
      hasViewportMeta: false,
      canonicalUrl: null,
      robotsMeta: null,
      hasOpenGraphTitle: false,
      hasOpenGraphDescription: false,
      formsCount: 0,
      formFieldsCount: 0,
      unlabeledFormFieldsCount: 0,
      imagesCount: 2,
      imagesMissingAltCount: 1,
      buttonsCount: 0,
      internalLinksCount: 0,
      externalLinksCount: 0,
      scriptCount: 2,
    },
  });
  assert.ok(audit.score < 100);
  assert.ok(audit.findings.some((item) => item.title === 'Homepage title is missing'));
  assert.ok(audit.findings.some((item) => item.title === 'Some homepage images lack alternative text'));
  assert.ok(audit.checks.some((item) => item.key === 'performance' && item.status === 'not_tested'));
  assert.ok(audit.limitations.some((item) => /Core Web Vitals/i.test(item)));
});
