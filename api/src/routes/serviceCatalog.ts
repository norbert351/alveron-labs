import type { FastifyInstance } from 'fastify';
import { pool, logActivity } from '../db.ts';

export function registerServiceCatalogRoutes(app: FastifyInstance) {
  app.get('/api/services', async (req, reply) => {
    const query = req.query as Record<string, string | undefined>;
    const includeInactive = query.include_inactive === 'true';
    const result = await pool.query(
      `SELECT code,name,description,keywords,categories,active,capabilities,deliverables,
              typical_delivery_days,pricing_guidance,technical_requirements,created_at,updated_at
       FROM service_catalog ${includeInactive ? '' : 'WHERE active=true'}
       ORDER BY name`
    );
    return reply.send({ services: result.rows, total: result.rowCount || 0 });
  });

  app.get('/api/services/:code', async (req, reply) => {
    const code = String((req.params as any).code || '').trim();
    const result = await pool.query(
      `SELECT code,name,description,keywords,categories,active,capabilities,deliverables,
              typical_delivery_days,pricing_guidance,technical_requirements,created_at,updated_at
       FROM service_catalog WHERE code=$1 LIMIT 1`,
      [code]
    );
    if (!result.rowCount) return reply.code(404).send({ error: 'Service not found' });
    return reply.send({ service: result.rows[0] });
  });

  app.patch('/api/services/:code', async (req, reply) => {
    const code = String((req.params as any).code || '').trim();
    const body: any = req.body || {};
    const allowed = ['name','description','keywords','categories','active','capabilities','deliverables',
      'typical_delivery_days','pricing_guidance','technical_requirements'] as const;
    const current = await pool.query('SELECT * FROM service_catalog WHERE code=$1 LIMIT 1', [code]);
    if (!current.rowCount) return reply.code(404).send({ error: 'Service not found' });
    const values: Record<string, unknown> = {};
    for (const key of allowed) {
      if (body[key] !== undefined) values[key] = body[key];
    }
    if (!Object.keys(values).length) return reply.code(400).send({ error: 'No supported service fields supplied' });
    if (values.name !== undefined && (typeof values.name !== 'string' || !values.name.trim())) {
      return reply.code(400).send({ error: 'Service name must be a non-empty string' });
    }
    for (const key of ['keywords','categories','capabilities','deliverables','technical_requirements']) {
      if (values[key] !== undefined && !Array.isArray(values[key])) {
        return reply.code(400).send({ error: key + ' must be an array' });
      }
    }
    if (values.typical_delivery_days !== undefined && values.typical_delivery_days !== null &&
        (!Number.isInteger(Number(values.typical_delivery_days)) || Number(values.typical_delivery_days) < 1)) {
      return reply.code(400).send({ error: 'typical_delivery_days must be a positive integer or null' });
    }
    const assignments: string[] = [];
    const params: unknown[] = [];
    for (const [key, value] of Object.entries(values)) {
      params.push(['keywords','categories','capabilities','deliverables','technical_requirements'].includes(key)
        ? JSON.stringify(value) : value);
      assignments.push(key + '=$' + params.length + (['keywords','categories','capabilities','deliverables','technical_requirements'].includes(key) ? '::jsonb' : ''));
    }
    params.push(code);
    const updated = await pool.query(
      `UPDATE service_catalog SET ${assignments.join(', ')}, updated_at=now() WHERE code=$${params.length}
       RETURNING code,name,description,keywords,categories,active,capabilities,deliverables,
                 typical_delivery_days,pricing_guidance,technical_requirements,updated_at`,
      params
    );
    await logActivity({ actor: (req as any).user?.email || 'system', action: 'service_catalog_updated', entityType: 'service_catalog', detail: { code, fields: Object.keys(values) } });
    return reply.send({ service: updated.rows[0] });
  });
}
