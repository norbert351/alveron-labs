import Fastify from 'fastify';
import { randomUUID } from 'node:crypto';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import { initDb, pool } from './db.ts';
import { config } from './config.ts';
import { registerSecurity } from './plugins/security.ts';
import { registerCompanyRoutes } from './routes/companies.ts';
import { registerCompanyIntelligenceRoutes } from './routes/companyIntelligence.ts';
import { registerOpportunityRoutes } from './routes/opportunities.ts';
import { registerUnifiedOpportunityRoutes } from './routes/opportunityRecords.ts';
import { registerOpportunityIntelligenceRoutes } from './routes/opportunityIntelligence.ts';
import { registerProposalRoutes } from './routes/proposals.ts';
import { registerOutreachRoutes } from './routes/outreach.ts';
import { registerSettingsRoutes } from './routes/settings.ts';
import { registerOverviewRoutes } from './routes/overview.ts';
import { registerWebhookRoutes } from './routes/webhooks.ts';
import { registerWorkflowRoutes } from './routes/workflows.ts';
import { registerAuthRoutes } from './routes/auth.ts';
import { registerEmailAccountRoutes } from './routes/emailAccounts.ts';
import { registerLeadSourceRoutes } from './routes/leadSources.ts';
import { registerResearchRoutes } from './routes/research.ts';
import { registerClientProjectRoutes } from './routes/clientProjects.ts';
import { registerServiceCatalogRoutes } from './routes/serviceCatalog.ts';

async function main() {
  await initDb();
  // Reset jobs orphaned by a restart so duplicate-job guards never block re-analysis
  await pool.query(
    `UPDATE jobs SET status = 'failed', error = 'API restarted while job was active', updated_at = now()
     WHERE status IN ('pending', 'running')`
  );
  await pool.query(
    `UPDATE website_scans SET status = 'failed', error = 'API restarted while scan was active'
     WHERE status IN ('pending', 'running')`
  );
  await pool.query(
    `UPDATE research_reports SET status = 'failed', error = 'API restarted while report was active'
     WHERE status IN ('pending', 'running')`
  ).catch(() => {});
  await pool.query(
    `UPDATE research_runs SET status = 'failed', error = 'API restarted while research run was active', completed_at = now()
     WHERE status IN ('pending', 'running')`
  ).catch(() => {});
  await pool.query(
    `UPDATE research_company_results SET status = 'failed', error = 'API restarted while company research was active', updated_at = now()
     WHERE status IN ('pending', 'running')`
  ).catch(() => {});
  await pool.query(
    `UPDATE crawl_runs SET status = 'FAILED', error = 'API restarted while crawl was active', completed_at = now()
     WHERE status IN ('pending', 'running')`
  ).catch(() => {});
  console.log('[alveron-api] database ready');

  const app = Fastify({
    logger: {
      level: process.env.LOG_LEVEL || 'info',
      serializers: {
        req: (req: any) => ({
          method: req.method,
          url: req.url,
          request_id: req.id,
          ip: req.ip,
          user: (req.user as any)?.email || undefined,
        }),
        res: (res: any) => ({ statusCode: res.statusCode }),
      },
    },
    genReqId: () => randomUUID(),
    bodyLimit: 4 * 1024 * 1024,
  });
  app.addContentTypeParser('text/csv', { parseAs: 'string' }, (_req, body, done) => {
    done(null, body);
  });
  await app.register(cors, { origin: true });
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        fontSrc: ["'self'", 'https://fonts.gstatic.com'],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
    referrerPolicy: { policy: 'no-referrer' },
  });
  await registerSecurity(app);

  app.get('/api/health', async () => ({ ok: true, service: 'alveron-labs-api' }));
  app.get('/api/ready', async (_req, reply) => {
    try {
      await pool.query('SELECT 1');
      return { ok: true, service: 'alveron-labs-api', database: 'ready' };
    } catch {
      return reply.code(503).send({ ok: false, service: 'alveron-labs-api', database: 'unavailable' });
    }
  });

  registerCompanyRoutes(app);
  registerCompanyIntelligenceRoutes(app);
  registerOpportunityRoutes(app);
  registerUnifiedOpportunityRoutes(app);
  registerOpportunityIntelligenceRoutes(app);
  registerProposalRoutes(app);
  registerOutreachRoutes(app);
  registerSettingsRoutes(app);
  registerOverviewRoutes(app);
  registerWorkflowRoutes(app);
  registerWebhookRoutes(app);
  registerAuthRoutes(app);
  registerEmailAccountRoutes(app);
  registerLeadSourceRoutes(app);
  registerResearchRoutes(app);
  registerClientProjectRoutes(app);
  registerServiceCatalogRoutes(app);

  await app.listen({ port: config.port, host: '0.0.0.0' });
  console.log(`[alveron-api] listening on http://0.0.0.0:${config.port}`);
}

main().catch((err) => {
  console.error('[alveron-api] fatal:', err);
  process.exit(1);
});
