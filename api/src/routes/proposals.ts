import type { FastifyInstance } from 'fastify';
import { pool } from '../db.ts';
import { generateProposal } from '../modules/ProposalGeneration.ts';
import { fetchSite } from '../modules/websiteFetcher.ts';

export function registerProposalRoutes(app: FastifyInstance) {
  app.get('/api/proposals', async (req, reply) => {
    const { company_id, status } = req.query as any;
    const conds: string[] = [];
    const params: any[] = [];
    if (company_id) {
      params.push(Number(company_id));
      conds.push(`p.company_id = $${params.length}`);
    }
    if (status) {
      params.push(status);
      conds.push(`p.status = $${params.length}`);
    }
    const where = conds.length ? 'WHERE ' + conds.join(' AND ') : '';
    const res = await pool.query(
      `SELECT p.*, c.name AS company_name, c.website AS company_website, o.problem AS opportunity_problem
       FROM proposals p
       JOIN companies c ON c.id = p.company_id
       LEFT JOIN opportunities o ON o.id = p.opportunity_id
       ${where} ORDER BY p.created_at DESC`,
      params
    );
    reply.send({ proposals: res.rows });
  });

  app.get('/api/proposals/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    const res = await pool.query(
      `SELECT p.*, c.name AS company_name, c.website AS company_website,
              o.problem AS opportunity_problem, o.matched_service
       FROM proposals p
       JOIN companies c ON c.id = p.company_id
       LEFT JOIN opportunities o ON o.id = p.opportunity_id
       WHERE p.id = $1`,
      [id]
    );
    if (res.rowCount === 0) return reply.code(404).send({ error: 'Proposal not found' });
    reply.send({ proposal: res.rows[0] });
  });

  app.post('/api/opportunities/:id/proposal', async (req, reply) => {
    const oppId = Number((req.params as any).id);
    const oppRes = await pool.query(
      `SELECT o.*, c.name AS company_name, c.website AS company_website, c.industry
       FROM opportunities o JOIN companies c ON c.id = o.company_id
       WHERE o.id = $1`,
      [oppId]
    );
    if (oppRes.rowCount === 0) return reply.code(404).send({ error: 'Opportunity not found' });
    const opp = oppRes.rows[0];
    if (!opp.company_website && opp.matched_service === 'Website Development') {
      const companyStatus = await pool.query('SELECT website_status FROM companies WHERE id=$1', [opp.company_id]);
      if (companyStatus.rows[0]?.website_status !== 'verified_absent') {
        return reply.code(409).send({ error: 'Verify that the business has no official website before generating a website-development proposal.' });
      }
    }

    const serviceResult = await pool.query(
      `SELECT code,name,description,capabilities,deliverables,technical_requirements,
              pricing_guidance,typical_delivery_days
       FROM service_catalog WHERE active=true AND (code=$1 OR lower(name)=lower($1)) LIMIT 1`,
      [String(opp.matched_service || '')]
    );
    const serviceContext = serviceResult.rows[0] || null;

    const proposal = await generateProposal({
      companyName: opp.company_name,
      website: opp.company_website,
      industry: opp.industry || '',
      problem: opp.problem,
      evidence: opp.evidence,
      business_impact: opp.business_impact,
      solution: opp.recommended_solution,
      expected_benefit: opp.business_impact,
      service: serviceContext?.name || opp.matched_service,
      serviceContext: serviceContext ? {
        description: serviceContext.description || '',
        capabilities: serviceContext.capabilities || [],
        deliverables: serviceContext.deliverables || [],
        requirements: serviceContext.technical_requirements || [],
        pricingGuidance: serviceContext.pricing_guidance,
        typicalDeliveryDays: serviceContext.typical_delivery_days,
      } : undefined,
    });

    const res = await pool.query(
      `INSERT INTO proposals
         (company_id, opportunity_id, opening, observed_opportunity, evidence,
          suggested_solution, expected_benefit, next_step, status, proposal_type,
          service_code, scope_summary, deliverables, assumptions, exclusions,
          pricing_guidance, timeline_guidance)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'draft',$9,$10,$11,$12::jsonb,$13::jsonb,$14::jsonb,$15,$16)
       RETURNING *`,
      [
        opp.company_id,
        oppId,
        proposal.opening,
        proposal.observed_opportunity,
        proposal.evidence,
        proposal.suggested_solution,
        proposal.expected_benefit,
        proposal.next_step,
        serviceContext?.code || null,
        serviceContext?.code || 'general',
        proposal.scope_summary,
        JSON.stringify(proposal.deliverables),
        JSON.stringify(proposal.assumptions),
        JSON.stringify(proposal.exclusions),
        proposal.pricing_guidance,
        proposal.timeline_guidance,
      ]
    );
    await pool.query(`UPDATE opportunities SET status = 'proposed' WHERE id = $1`, [oppId]);
    await pool.query(
      `UPDATE companies SET status = 'proposed', stage = 'Proposal Ready', updated_at = now() WHERE id = $1`,
      [opp.company_id]
    );
    await pool.query(
      `INSERT INTO activity_logs (actor, action, entity_type, entity_id, detail) VALUES ('system', 'stage_changed', 'company', $1, $2)`,
      [opp.company_id, JSON.stringify({ from: 'Qualified', to: 'Proposal Ready', note: 'Proposal generated' })]
    ).catch(() => {});
    reply.code(201).send({ proposal: res.rows[0] });
  });

  app.get('/api/contact-form-drafts', async (req, reply) => {
    const query = req.query as Record<string,string | undefined>;
    const params: unknown[] = [];
    const proposalId = query.proposal_id === undefined ? null : Number(query.proposal_id);
    if (proposalId !== null && (!Number.isSafeInteger(proposalId) || proposalId <= 0)) {
      return reply.code(400).send({ error: 'Invalid proposal_id' });
    }
    const where = proposalId !== null ? (params.push(proposalId), 'WHERE d.proposal_id=$1') : '';
    const result = await pool.query(
      `SELECT d.*,p.opening,c.name AS company_name
       FROM contact_form_drafts d JOIN proposals p ON p.id=d.proposal_id
       JOIN companies c ON c.id=d.company_id ${where}
       ORDER BY d.created_at DESC LIMIT 100`,
      params
    );
    return reply.send({ drafts: result.rows });
  });

  app.get('/api/proposals/:id/contact-form-drafts', async (req, reply) => {
    const proposalId = Number((req.params as any).id);
    if (!Number.isSafeInteger(proposalId) || proposalId <= 0) return reply.code(400).send({ error: 'Invalid proposal id' });
    const result = await pool.query(
      `SELECT * FROM contact_form_drafts WHERE proposal_id=$1 ORDER BY created_at DESC LIMIT 20`,
      [proposalId]
    );
    return reply.send({ drafts: result.rows });
  });

  app.post('/api/proposals/:id/contact-form-draft', async (req, reply) => {
    const proposalId = Number((req.params as any).id);
    if (!Number.isSafeInteger(proposalId) || proposalId <= 0) return reply.code(400).send({ error: 'Invalid proposal id' });
    const result = await pool.query(
      `SELECT p.*,c.name AS company_name,c.website AS company_website
       FROM proposals p JOIN companies c ON c.id=p.company_id WHERE p.id=$1 LIMIT 1`,
      [proposalId]
    );
    if (!result.rowCount) return reply.code(404).send({ error: 'Proposal not found' });
    const proposal = result.rows[0];
    if (!proposal.company_website) return reply.code(409).send({ error: 'A verified company website is required to find a public contact form.' });
    let snapshot;
    try {
      snapshot = await fetchSite(String(proposal.company_website));
    } catch (error) {
      return reply.code(502).send({ error: error instanceof Error ? error.message.slice(0,500) : 'Could not inspect the public website' });
    }
    const forms = snapshot.contactForms || [];
    if (!forms.length) {
      return reply.code(409).send({
        error: 'No public HTML contact form was detected on the homepage or crawled contact pages.',
        contact_page_links: snapshot.contactPageLinks || [],
        note: 'A JavaScript-only, embedded or login-gated form may not be visible to the static crawler.',
      });
    }
    const form = [...forms].sort((a,b) =>
      Number(b.sameOrigin) - Number(a.sameOrigin) +
      Number(a.hasCaptcha) - Number(b.hasCaptcha) +
      b.fields.length - a.fields.length
    )[0];
    const service = String(proposal.service_code || proposal.proposal_type || 'the proposed service').replace(/_/g,' ');
    const message = [
      'Hello ' + proposal.company_name + ',',
      '',
      'I am reaching out from Alveron Labs after reviewing the public information available about your business.',
      '',
      'The opportunity we identified: ' + String(proposal.observed_opportunity || 'There may be an opportunity to improve part of your digital workflow.'),
      '',
      'We believe we could help with ' + service + '.',
      String(proposal.scope_summary || proposal.suggested_solution || ''),
      '',
      'If this is relevant to your current priorities, I would be glad to share a short plan and confirm the requirements with you.',
      '',
      'Regards,',
      'Alveron Labs',
    ].filter((line) => line !== undefined).join('\n').slice(0, 5000);
    const saved = await pool.query(
      `INSERT INTO contact_form_drafts
        (proposal_id,company_id,target_page_url,action_url,method,same_origin,form_fields,has_captcha,has_file_upload,message_body)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10) RETURNING *`,
      [proposalId,proposal.company_id,form.pageUrl,form.actionUrl,form.method,form.sameOrigin,
        JSON.stringify(form.fields),form.hasCaptcha,form.hasFileUpload,message]
    );
    return reply.code(201).send({
      draft: saved.rows[0],
      note: 'Draft only. Open the public page, review the fields and message, then submit manually. Alveron does not submit this form.',
    });
  });

  app.get('/api/contact-form-drafts/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    if (!Number.isSafeInteger(id) || id <= 0) return reply.code(400).send({ error: 'Invalid contact form draft id' });
    const result = await pool.query('SELECT * FROM contact_form_drafts WHERE id=$1 LIMIT 1', [id]);
    if (!result.rowCount) return reply.code(404).send({ error: 'Contact form draft not found' });
    return reply.send({ draft: result.rows[0] });
  });

  app.patch('/api/contact-form-drafts/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    const body: any = req.body || {};
    const status = String(body.status || '');
    if (!Number.isSafeInteger(id) || id <= 0) return reply.code(400).send({ error: 'Invalid contact form draft id' });
    if (!['submitted','dismissed'].includes(status)) return reply.code(400).send({ error: 'status must be submitted or dismissed' });
    if (body.confirm !== true) return reply.code(400).send({ error: 'Explicit confirmation is required to record this manual action' });
    const result = await pool.query(
      `UPDATE contact_form_drafts SET status=$2,
        submitted_at=CASE WHEN $2='submitted' THEN now() ELSE submitted_at END,
        notes=COALESCE($3,notes),updated_at=now()
       WHERE id=$1 AND status='draft' RETURNING *`,
      [id,status,body.notes ? String(body.notes).slice(0,1000) : null]
    );
    if (!result.rowCount) return reply.code(404).send({ error: 'Draft not found or already closed' });
    return reply.send({ draft: result.rows[0] });
  });

  app.post('/api/proposals/:id/accept', async (req, reply) => {
    const id = Number((req.params as any).id);
    if (!Number.isSafeInteger(id) || id <= 0) return reply.code(400).send({ error: 'Invalid proposal id' });
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const proposal = await client.query(
        `SELECT p.*, c.name AS company_name, c.id AS company_id, o.matched_service, o.recommended_solution
         FROM proposals p JOIN companies c ON c.id=p.company_id
         LEFT JOIN opportunities o ON o.id=p.opportunity_id WHERE p.id=$1 FOR UPDATE`,
        [id]
      );
      if (!proposal.rowCount) {
        await client.query('ROLLBACK');
        return reply.code(404).send({ error: 'Proposal not found' });
      }
      const p = proposal.rows[0];
      if (p.status === 'draft') {
        await client.query('ROLLBACK');
        return reply.code(409).send({ error: 'A draft proposal cannot be marked accepted. Send the proposal first or confirm its delivery status.' });
      }
      const existing = await client.query('SELECT * FROM client_projects WHERE proposal_id=$1', [id]);
      if (existing.rowCount) {
        await client.query('COMMIT');
        return reply.send({ project: existing.rows[0], already_created: true });
      }
      const project = await client.query(
        `INSERT INTO client_projects (proposal_id, company_id, name, service_code, scope, status)
         VALUES ($1,$2,$3,$4,$5,'kickoff') RETURNING *`,
        [id, p.company_id, p.company_name + ' - ' + (p.matched_service || 'Client Project'),
         p.matched_service || null, p.suggested_solution || p.recommended_solution || 'Confirm project scope with the client.']
      );
      const milestones = [
        ['Kickoff and requirements confirmation','Confirm goals, users, scope, access and acceptance criteria.'],
        ['Solution and delivery plan','Agree technical approach, milestones, dependencies and delivery dates.'],
        ['Implementation','Build the agreed website, software or automation deliverables.'],
        ['Quality assurance and client review','Test the work, collect feedback and resolve agreed issues.'],
        ['Handover and support','Transfer access, documentation and agreed support arrangements.'],
      ];
      for (let i=0;i<milestones.length;i++) {
        await client.query(
          `INSERT INTO client_project_milestones (project_id,title,description,sort_order) VALUES ($1,$2,$3,$4)`,
          [project.rows[0].id,milestones[i][0],milestones[i][1],i+1]
        );
      }
      await client.query(
        `INSERT INTO automation_outbox
          (event_key,event_type,aggregate_type,aggregate_id,payload)
         VALUES ($1,'client_project.created','client_project',$2,$3::jsonb)
         ON CONFLICT (event_key) DO NOTHING`,
        ['client_project.created:' + project.rows[0].id, project.rows[0].id, JSON.stringify({
          project_id: project.rows[0].id,
          proposal_id: id,
          company_id: p.company_id,
          company_name: p.company_name,
          project_name: project.rows[0].name,
          service_code: p.service_code || p.matched_service || null,
          scope_summary: p.scope_summary || p.suggested_solution || '',
        })]
      );
      await client.query(`UPDATE proposals SET status='accepted', updated_at=now() WHERE id=$1`,[id]);
      await client.query(`UPDATE companies SET stage='Won', status='won', updated_at=now() WHERE id=$1`,[p.company_id]);
      await client.query('COMMIT');
      return reply.code(201).send({ project: project.rows[0], already_created: false });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  });

  app.patch('/api/proposals/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    const body: any = req.body || {};
    const res = await pool.query(
      `UPDATE proposals SET
         opening = COALESCE($2, opening),
         observed_opportunity = COALESCE($3, observed_opportunity),
         evidence = COALESCE($4, evidence),
         suggested_solution = COALESCE($5, suggested_solution),
         expected_benefit = COALESCE($6, expected_benefit),
         next_step = COALESCE($7, next_step),
         updated_at = now()
       WHERE id = $1 RETURNING *`,
      [
        id,
        body.opening != null ? String(body.opening) : null,
        body.observed_opportunity != null ? String(body.observed_opportunity) : null,
        body.evidence != null ? String(body.evidence) : null,
        body.suggested_solution != null ? String(body.suggested_solution) : null,
        body.expected_benefit != null ? String(body.expected_benefit) : null,
        body.next_step != null ? String(body.next_step) : null,
      ]
    );
    if (res.rowCount === 0) return reply.code(404).send({ error: 'Proposal not found' });
    reply.send({ proposal: res.rows[0] });
  });
}
