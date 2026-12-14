import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const API = 'http://127.0.0.1:3100';
const envText = readFileSync(new URL('../.env', import.meta.url), 'utf8');
const internalToken = envText.match(/^ALVERON_INTERNAL_TOKEN=(.*)$/m)?.[1]?.trim() || '';
const headers = {
  Authorization: 'Bearer ' + internalToken,
  'Content-Type': 'application/json',
};
const externalId = 'ci-' + Date.now();
let createdId: number;

async function request(path: string, method = 'GET', body?: unknown) {
  const response = await fetch(API + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json().catch(() => ({})) as any };
}

before(async () => {
  assert.ok(internalToken, 'CI internal token must be configured');
  const health = await fetch(API + '/api/health');
  assert.equal(health.status, 200, 'API must be running against the CI PostgreSQL service');
});

test('opportunity profile can be saved and read', async () => {
  const saved = await request('/api/opportunity-profile', 'PUT', {
    display_name: 'CI test profile',
    skills: ['TypeScript', 'React'],
    experience: { summary: 'Built production web applications', years: 2 },
    preferences: { remoteOnly: true, preferredTypes: ['remote_job'], country: 'Nigeria' },
    constraints: { minimumCompensation: 500, minimumCompensationCurrency: 'USD', allowedCurrencies: ['USD'], blockedTypes: [] },
  });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body.profile.skills, ['TypeScript', 'React']);

  const loaded = await request('/api/opportunity-profile');
  assert.equal(loaded.status, 200);
  assert.equal(loaded.body.profile.preferences.country, 'Nigeria');
});

test('opportunity records validate, deduplicate, list and update', async () => {
  const payload = {
    opportunity_type: 'remote_job',
    source_name: 'CI Test Feed',
    source_url: 'https://remoteok.com/remote-jobs/' + externalId,
    external_id: externalId,
    title: 'CI Test Opportunity',
    description: 'Build a TypeScript and React application.',
    organization_name: 'CI Test Company',
    location: 'Worldwide',
    is_remote: true,
    compensation_min: 1000,
    compensation_max: 2000,
    compensation_currency: 'USD',
    required_skills: ['TypeScript', 'React'],
    evidence: [{ url: 'https://remoteok.com/remote-jobs/' + externalId, text: 'Original listing' }],
    verification_status: 'partial',
  };

  const created = await request('/api/opportunity-records', 'POST', payload);
  assert.equal(created.status, 201);
  createdId = Number(created.body.opportunity.id);
  assert.ok(createdId > 0);

  const duplicate = await request('/api/opportunity-records', 'POST', payload);
  assert.equal(duplicate.status, 409);

  const listed = await request('/api/opportunity-records?type=remote_job&search=CI%20Test%20Opportunity');
  assert.equal(listed.status, 200);
  assert.ok(listed.body.opportunities.some((item: any) => Number(item.id) === createdId));

  const updated = await request('/api/opportunity-records/' + createdId, 'PATCH', { status: 'qualified' });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.opportunity.status, 'qualified');
});

test('matching produces an explainable score and rejects unsafe input', async () => {
  const assessed = await request('/api/opportunity-records/' + createdId + '/assess', 'POST', {});
  assert.equal(assessed.status, 200);
  assert.ok(assessed.body.quality.score >= 0);

  const draft = await request('/api/opportunity-records/' + createdId + '/application-draft', 'POST', {});
  assert.equal(draft.status, 200);
  assert.ok(draft.body.draft.body.includes('CI test profile'));
  assert.ok(draft.body.draft.disclaimer.includes('submit manually'));

  const scored = await request('/api/opportunity-records/' + createdId + '/score', 'POST', {});
  assert.equal(scored.status, 200);
  assert.equal(Number(scored.body.match.score), 100);
  assert.deepEqual(scored.body.match.matched_skills.sort(), ['React', 'TypeScript'].map((s) => s.toLowerCase()).sort());
  assert.equal(scored.body.match.candidate_country, 'Nigeria');

  const applied = await request('/api/opportunity-records/' + createdId + '/outcomes', 'POST', { event_type: 'applied', notes: 'Submitted manually after reviewing the listing.' });
  assert.equal(applied.status, 201);
  assert.equal(applied.body.outcome.event_type, 'applied');
  const outcomes = await request('/api/opportunity-records/' + createdId + '/outcomes');
  assert.equal(outcomes.status, 200);
  assert.equal(outcomes.body.outcomes.length, 1);
  assert.equal(outcomes.body.outcomes[0].notes, 'Submitted manually after reviewing the listing.');

  const latest = await request('/api/opportunity-records?type=remote_job&search=CI%20Test%20Opportunity');
  const savedRecord = latest.body.opportunities.find((item: any) => Number(item.id) === createdId);
  assert.equal(savedRecord.status, 'applied');
  assert.equal(savedRecord.latest_outcome_type, 'applied');

  const invalidOutcome = await request('/api/opportunity-records/' + createdId + '/outcomes', 'POST', { event_type: 'auto_apply' });
  assert.equal(invalidOutcome.status, 400);

  const unsafe = await request('/api/opportunity-records', 'POST', {
    opportunity_type: 'remote_job',
    source_name: 'Bad Source',
    source_url: 'javascript:alert(1)',
    title: 'Unsafe listing',
  });
  assert.equal(unsafe.status, 400);
});

test('discovery run history endpoint is available', async () => {
  const result = await request('/api/opportunity-discovery/runs?limit=5');
  assert.equal(result.status, 200);
  assert.ok(Array.isArray(result.body.runs));
});

test('opportunity intelligence summary, briefing and learning endpoints are available', async () => {
  const summary = await request('/api/opportunity-intelligence/summary');
  assert.equal(summary.status, 200);
  assert.ok(Number(summary.body.summary.total) >= 1);
  assert.ok(Array.isArray(summary.body.by_type));

  const briefing = await request('/api/opportunity-intelligence/briefing?limit=5');
  assert.equal(briefing.status, 200);
  assert.ok(Array.isArray(briefing.body.opportunities));

  const learning = await request('/api/opportunity-intelligence/learning');
  assert.equal(learning.status, 200);
  assert.ok(Array.isArray(learning.body.by_type));
});


test('business prospects without listed websites are available after migration', async () => {
  const result = await request('/api/companies/without-website?limit=10');
  assert.equal(result.status, 200);
  assert.ok(Array.isArray(result.body.prospects));
  assert.equal(typeof result.body.total, 'number');
  assert.match(result.body.note, /unverified/i);
});

test('client project delivery tables and API are available after migration', async () => {
  const result = await request('/api/client-projects');
  assert.equal(result.status, 200);
  assert.ok(Array.isArray(result.body.projects));
});

test('public contact verification rejects invalid or unsupported contact claims', async () => {
  const invalidEmail = await request('/api/companies/1/contact', 'PATCH', {
    email: 'not-an-email',
    source_url: 'https://example.com/contact',
    evidence_note: 'Listed on public contact page',
    confirm: true,
  });
  assert.equal(invalidEmail.status, 400);

  const missingConfirmation = await request('/api/companies/1/contact', 'PATCH', {
    email: 'sales@example.com',
    source_url: 'https://example.com/contact',
    evidence_note: 'Listed on public contact page',
    confirm: false,
  });
  assert.equal(missingConfirmation.status, 400);
});

test('service catalogue is seeded with scoped services and delivery guidance', async () => {
  const result = await request('/api/services');
  assert.equal(result.status, 200);
  assert.ok(Array.isArray(result.body.services));
  assert.ok(result.body.services.length >= 8);
  const automation = result.body.services.find((service: any) => service.code === 'ai_automation');
  assert.ok(automation);
  assert.ok(Array.isArray(automation.capabilities));
  assert.ok(Array.isArray(automation.deliverables));
  assert.match(automation.pricing_guidance, /Quote after/i);
});

test('website audit endpoint refuses unverified or missing website URLs', async () => {
  const result = await request('/api/companies/999999/website-audit', 'POST', {});
  assert.equal(result.status, 404);
});

test('public contact enrichment only returns candidates for existing companies', async () => {
  const result = await request('/api/companies/999999/contact-enrichment', 'POST', {});
  assert.equal(result.status, 404);
  const candidates = await request('/api/companies/999999/contact-candidates');
  assert.equal(candidates.status, 200);
  assert.ok(Array.isArray(candidates.body.candidates));
});

test('project update timeline validates project existence and message visibility', async () => {
  const missing = await request('/api/client-projects/999999/updates');
  assert.equal(missing.status, 404);
  const create = await request('/api/client-projects/999999/updates', 'POST', { message: 'Test update', visibility: 'internal' });
  assert.equal(create.status, 404);
});

test('contact form draft creation requires an existing proposal', async () => {
  const result = await request('/api/proposals/999999/contact-form-draft', 'POST', {});
  assert.equal(result.status, 404);
});

test('API readiness endpoint confirms PostgreSQL connectivity', async () => {
  const result = await request('/api/ready');
  assert.equal(result.status, 200);
  assert.equal(result.body.ok, true);
  assert.equal(result.body.database, 'ready');
});

test('stale opportunity queue is available and source checks reject unknown ids', async () => {
  const stale = await request('/api/opportunity-records/stale?limit=5');
  assert.equal(stale.status, 200);
  assert.ok(Array.isArray(stale.body.items));
  const missing = await request('/api/opportunity-records/999999/check-source', 'POST', {});
  assert.equal(missing.status, 404);
});
