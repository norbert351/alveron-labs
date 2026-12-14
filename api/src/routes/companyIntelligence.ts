import type { FastifyInstance } from 'fastify';
import { pool } from '../db.ts';
import { assertSafeUrl } from '../ssrf.ts';
import { fetchSite } from '../modules/websiteFetcher.ts';
import { auditSiteSnapshot } from '../modules/websiteAudit.ts';
import { runCompanyIntelligence, runAllCompanyIntelligence, listCompanyIntelligenceFindings, listCompanyDiscoveryCandidates, getLatestCompanyIntelligenceReport } from '../opportunities/companyIntelligence.ts';

export function registerCompanyIntelligenceRoutes(app: FastifyInstance) {
  let batchInProgress = false;
  app.post('/api/webhook/company-intelligence-discovery', async (_req, reply) => {
    if (batchInProgress) return reply.code(409).send({ error: 'Company intelligence batch is already running' });
    batchInProgress = true;
    try {
      return reply.send(await runAllCompanyIntelligence());
    } finally {
      batchInProgress = false;
    }
  });

  app.get('/api/company-intelligence/candidates', async (req, reply) => {
    const query = req.query as Record<string, string | undefined>;
    const candidates = await listCompanyDiscoveryCandidates(Number(query.limit) || 100);
    return reply.send({ candidates, total: candidates.length });
  });

  app.patch('/api/company-intelligence/candidates/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    const status = String(((req.body || {}) as any).status || '');
    if (!Number.isSafeInteger(id) || id <= 0) return reply.code(400).send({ error: 'Invalid candidate id' });
    if (!['reviewing', 'rejected'].includes(status)) return reply.code(400).send({ error: 'status must be reviewing or rejected' });
    const result = await pool.query(
      `UPDATE company_discovery_candidates SET status=$2, reviewed_at=now() WHERE id=$1 AND status <> 'promoted' RETURNING *`,
      [id, status]
    );
    if (!result.rowCount) return reply.code(404).send({ error: 'Candidate not found or already promoted' });
    return reply.send({ candidate: result.rows[0] });
  });

  app.post('/api/company-intelligence/candidates/:id/promote', async (req, reply) => {
    const id = Number((req.params as any).id);
    const body = (req.body || {}) as Record<string, unknown>;
    const name = String(body.name || '').trim().slice(0, 240);
    const rawWebsite = String(body.website || '').trim();
    if (!Number.isSafeInteger(id) || id <= 0) return reply.code(400).send({ error: 'Invalid candidate id' });
    if (!name || !rawWebsite) return reply.code(400).send({ error: 'A company name and verified website are required' });
    const website = rawWebsite.startsWith('http://') || rawWebsite.startsWith('https://') ? rawWebsite : 'https://' + rawWebsite;
    let parsed: URL;
    try { parsed = new URL(website); } catch { return reply.code(400).send({ error: 'Invalid website URL' }); }
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname.includes('.')) return reply.code(400).send({ error: 'Invalid website URL' });
    try { await assertSafeUrl(parsed.toString()); } catch { return reply.code(400).send({ error: 'Website failed SSRF safety validation' }); }
    const candidate = await pool.query('SELECT id, status FROM company_discovery_candidates WHERE id=$1 LIMIT 1', [id]);
    if (!candidate.rowCount || candidate.rows[0].status === 'promoted') return reply.code(404).send({ error: 'Candidate not found or already promoted' });
    const duplicate = await pool.query('SELECT id, name, website FROM companies WHERE lower(website)=lower($1) OR lower(name)=lower($2) LIMIT 1', [parsed.toString(), name]);
    if (duplicate.rowCount) return reply.code(409).send({ error: 'Company already exists', company: duplicate.rows[0] });
    const created = await pool.query(
      `INSERT INTO companies (name, website, notes, stage) VALUES ($1,$2,$3,'Discovered') RETURNING id,name,website,stage,created_at`,
      [name, parsed.toString(), 'Promoted from public company discovery candidate #' + id]
    );
    await pool.query(`UPDATE company_discovery_candidates SET status='promoted', reviewed_at=now() WHERE id=$1`, [id]);
    return reply.code(201).send({ company: created.rows[0], note: 'Company added after human verification. Run company intelligence to investigate it.' });
  });

  app.post('/api/companies/:id/website-audit', async (req, reply) => {
    const id = Number((req.params as any).id);
    if (!Number.isSafeInteger(id) || id <= 0) return reply.code(400).send({ error: 'Invalid company id' });
    const companyResult = await pool.query('SELECT id,name,website FROM companies WHERE id=$1 LIMIT 1', [id]);
    if (!companyResult.rowCount) return reply.code(404).send({ error: 'Company not found' });
    const company = companyResult.rows[0];
    if (!company.website) return reply.code(409).send({ error: 'No website URL is recorded. Verify the official website before running an audit.' });
    try {
      await assertSafeUrl(String(company.website));
      const snapshot = await fetchSite(String(company.website));
      const audit = auditSiteSnapshot(snapshot);
      const client = await pool.connect();
      let reportId: number;
      try {
        await client.query('BEGIN');
        const saved = await client.query(
          `INSERT INTO website_audit_reports
            (company_id,website_url,status,score,findings,checks,limitations,snapshot)
           VALUES ($1,$2,'completed',$3,$4::jsonb,$5::jsonb,$6::jsonb,$7::jsonb)
           RETURNING id,created_at`,
          [id, snapshot.url, audit.score, JSON.stringify(audit.findings), JSON.stringify(audit.checks),
            JSON.stringify(audit.limitations), JSON.stringify({
              title: snapshot.title, meta_description: snapshot.metaDescription,
              h1s: snapshot.h1s, tech: snapshot.tech, page_count: snapshot.pageCount,
              audit_signals: snapshot.auditSignals || {},
            })]
        );
        reportId = Number(saved.rows[0].id);
        for (const finding of audit.findings) {
          await client.query(
            `INSERT INTO website_audit_findings
              (report_id,company_id,category,severity,title,evidence,recommendation,confidence)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [reportId,id,finding.category,finding.severity,finding.title,finding.evidence,finding.recommendation,finding.confidence]
          );
        }
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
      return reply.code(201).send({ report: { id: reportId, company_id: id, website_url: snapshot.url, score: audit.score, findings: audit.findings, checks: audit.checks, limitations: audit.limitations } });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Website audit failed';
      return reply.code(502).send({ error: message.slice(0, 500) });
    }
  });

  app.get('/api/companies/:id/website-audits', async (req, reply) => {
    const id = Number((req.params as any).id);
    if (!Number.isSafeInteger(id) || id <= 0) return reply.code(400).send({ error: 'Invalid company id' });
    const result = await pool.query(
      `SELECT id,company_id,website_url,status,score,findings,checks,limitations,created_at
       FROM website_audit_reports WHERE company_id=$1 ORDER BY created_at DESC LIMIT 20`,
      [id]
    );
    return reply.send({ reports: result.rows });
  });

  app.get('/api/website-audits/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    if (!Number.isSafeInteger(id) || id <= 0) return reply.code(400).send({ error: 'Invalid audit id' });
    const report = await pool.query('SELECT * FROM website_audit_reports WHERE id=$1 LIMIT 1', [id]);
    if (!report.rowCount) return reply.code(404).send({ error: 'Website audit not found' });
    const findings = await pool.query('SELECT * FROM website_audit_findings WHERE report_id=$1 ORDER BY CASE severity WHEN \'high\' THEN 1 WHEN \'medium\' THEN 2 WHEN \'low\' THEN 3 ELSE 4 END,id', [id]);
    return reply.send({ report: report.rows[0], findings: findings.rows });
  });

  app.post('/api/companies/:id/intelligence/run', async (req, reply) => {
    const id = Number((req.params as any).id);
    if (!Number.isSafeInteger(id) || id <= 0) return reply.code(400).send({ error: 'Invalid company id' });
    try {
      return reply.send(await runCompanyIntelligence(id));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Research failed';
      return reply.code(message === 'Company not found' ? 404 : 502).send({ error: message });
    }
  });

  app.get('/api/companies/:id/intelligence/report', async (req, reply) => {
    const id = Number((req.params as any).id);
    if (!Number.isSafeInteger(id) || id <= 0) return reply.code(400).send({ error: 'Invalid company id' });
    const report = await getLatestCompanyIntelligenceReport(id);
    if (!report) return reply.code(404).send({ error: 'No local AI report yet. Configure Ollama and run company intelligence.' });
    return reply.send({ report });
  });

  app.get('/api/companies/:id/intelligence/findings', async (req, reply) => {
    const id = Number((req.params as any).id);
    if (!Number.isSafeInteger(id) || id <= 0) return reply.code(400).send({ error: 'Invalid company id' });
    const query = req.query as Record<string, string | undefined>;
    const findings = await listCompanyIntelligenceFindings(id, Number(query.limit) || 100);
    return reply.send({ findings, total: findings.length });
  });
}
