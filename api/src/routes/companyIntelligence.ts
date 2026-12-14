import type { FastifyInstance } from 'fastify';
import { pool, logActivity } from '../db.ts';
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

  app.post('/api/companies/:id/contact-enrichment', async (req, reply) => {
    const id = Number((req.params as any).id);
    if (!Number.isSafeInteger(id) || id <= 0) return reply.code(400).send({ error: 'Invalid company id' });
    const companyResult = await pool.query('SELECT id,name,website FROM companies WHERE id=$1 LIMIT 1', [id]);
    if (!companyResult.rowCount) return reply.code(404).send({ error: 'Company not found' });
    const company = companyResult.rows[0];
    if (!company.website) return reply.code(409).send({ error: 'A verified website URL is required before contact enrichment.' });
    try {
      const snapshot = await fetchSite(String(company.website));
      const candidates = snapshot.publicEmails || [];
      let inserted = 0;
      for (const candidate of candidates) {
        const result = await pool.query(
          `INSERT INTO company_contact_candidates
            (company_id,email,source_url,evidence,confidence,extraction_method)
           VALUES ($1,$2,$3,$4,$5,$6)
           ON CONFLICT (company_id,email,source_url) DO NOTHING RETURNING id`,
          [id,candidate.email,candidate.sourceUrl,candidate.evidence,candidate.confidence,candidate.method]
        );
        if (result.rowCount) inserted++;
      }
      const saved = await pool.query(
        `SELECT id,email,source_url,evidence,confidence,extraction_method,status,created_at
         FROM company_contact_candidates WHERE company_id=$1 ORDER BY status,confidence DESC,created_at DESC LIMIT 50`,
        [id]
      );
      await logActivity({ actor: (req as any).user?.email || 'system', action: 'public_contact_enrichment_run', entityType: 'company', entityId: id, detail: { found: candidates.length, inserted } });
      return reply.send({ candidates: saved.rows, found: candidates.length, inserted, verified_automatically: false, note: 'Candidates require human verification before they can be used for outreach.' });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Contact enrichment failed';
      return reply.code(502).send({ error: message.slice(0, 500) });
    }
  });

  app.get('/api/companies/:id/contact-candidates', async (req, reply) => {
    const id = Number((req.params as any).id);
    if (!Number.isSafeInteger(id) || id <= 0) return reply.code(400).send({ error: 'Invalid company id' });
    const result = await pool.query(
      `SELECT id,email,source_url,evidence,confidence,extraction_method,status,reviewed_at,created_at
       FROM company_contact_candidates WHERE company_id=$1 ORDER BY status,confidence DESC,created_at DESC LIMIT 100`,
      [id]
    );
    return reply.send({ candidates: result.rows });
  });

  app.post('/api/contact-candidates/:id/verify', async (req, reply) => {
    const id = Number((req.params as any).id);
    const body: any = req.body || {};
    if (!Number.isSafeInteger(id) || id <= 0) return reply.code(400).send({ error: 'Invalid candidate id' });
    if (body.confirm !== true) return reply.code(400).send({ error: 'Human confirmation is required before verifying this email.' });
    const candidateResult = await pool.query(
      `SELECT cc.*,c.public_contact_email,c.public_contact_email_verified
       FROM company_contact_candidates cc JOIN companies c ON c.id=cc.company_id WHERE cc.id=$1 LIMIT 1`,
      [id]
    );
    if (!candidateResult.rowCount) return reply.code(404).send({ error: 'Contact candidate not found' });
    const candidate = candidateResult.rows[0];
    if (candidate.status === 'rejected') return reply.code(409).send({ error: 'Rejected contact candidates cannot be verified.' });
    if (candidate.public_contact_email_verified && candidate.public_contact_email !== candidate.email && body.replace_existing !== true) {
      return reply.code(409).send({ error: 'A different contact is already verified. Confirm replace_existing to change it.' });
    }
    try { await assertSafeUrl(String(candidate.source_url)); } catch (error) {
      return reply.code(400).send({ error: error instanceof Error ? error.message : 'Contact evidence URL failed safety checks.' });
    }
    const evidence = {
      type: 'public_contact_email',
      email: candidate.email,
      source_url: candidate.source_url,
      note: candidate.evidence,
      extraction_method: candidate.extraction_method,
      verified_by: (req as any).user?.email || 'dashboard',
      verified_at: new Date().toISOString(),
    };
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `UPDATE companies SET public_contact_email=$2,public_contact_email_verified=true,
          public_contact_email_verified_at=now(),
          contact_evidence=COALESCE(contact_evidence,'[]'::jsonb) || $3::jsonb,
          updated_at=now() WHERE id=$1`,
        [candidate.company_id,candidate.email,JSON.stringify([evidence])]
      );
      await client.query(`UPDATE company_contact_candidates SET status='verified',reviewed_at=now() WHERE id=$1`,[id]);
      await client.query(
        `UPDATE company_contact_candidates SET status='rejected',reviewed_at=now()
         WHERE company_id=$1 AND email<>$2 AND status='pending'`,
        [candidate.company_id,candidate.email]
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    await logActivity({ actor: (req as any).user?.email || 'dashboard', action: 'public_contact_candidate_verified', entityType: 'company', entityId: Number(candidate.company_id), detail: { candidate_id: id, email: candidate.email, source_url: candidate.source_url } });
    return reply.send({ verified: true, company_id: candidate.company_id, email: candidate.email });
  });

  app.patch('/api/contact-candidates/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    const status = String(((req.body || {}) as any).status || '');
    if (!Number.isSafeInteger(id) || id <= 0) return reply.code(400).send({ error: 'Invalid candidate id' });
    if (!['rejected','pending'].includes(status)) return reply.code(400).send({ error: 'status must be rejected or pending' });
    const result = await pool.query(
      `UPDATE company_contact_candidates SET status=$2,reviewed_at=CASE WHEN $2='rejected' THEN now() ELSE NULL END
       WHERE id=$1 AND status<>'verified' RETURNING id,status`,
      [id,status]
    );
    if (!result.rowCount) return reply.code(404).send({ error: 'Contact candidate not found or already verified' });
    return reply.send({ candidate: result.rows[0] });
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
