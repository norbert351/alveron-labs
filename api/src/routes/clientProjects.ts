import type { FastifyInstance } from 'fastify';
import { pool } from '../db.ts';

const PROJECT_STATUSES = ['kickoff','planning','in_progress','client_review','completed','on_hold','cancelled'];
const MILESTONE_STATUSES = ['pending','in_progress','blocked','completed','skipped'];

export function registerClientProjectRoutes(app: FastifyInstance) {
  app.get('/api/client-projects', async (req) => {
    const query = req.query as Record<string, string | undefined>;
    const status = query.status;
    const params: unknown[] = [];
    const where = status ? (params.push(status), 'WHERE p.status=$1') : '';
    const result = await pool.query(
      `SELECT p.*, c.name AS company_name, c.website AS company_website,
        (SELECT count(*)::int FROM client_project_milestones m WHERE m.project_id=p.id AND m.status='completed') AS completed_milestones,
        (SELECT count(*)::int FROM client_project_milestones m WHERE m.project_id=p.id) AS total_milestones
       FROM client_projects p JOIN companies c ON c.id=p.company_id
       ${where} ORDER BY p.created_at DESC`,
      params
    );
    return { projects: result.rows };
  });

  app.get('/api/client-projects/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    if (!Number.isSafeInteger(id) || id <= 0) return reply.code(400).send({ error: 'Invalid project id' });
    const [project, milestones] = await Promise.all([
      pool.query(`SELECT p.*, c.name AS company_name, c.website AS company_website, c.public_contact_email, c.public_contact_phone
        FROM client_projects p JOIN companies c ON c.id=p.company_id WHERE p.id=$1`, [id]),
      pool.query(`SELECT * FROM client_project_milestones WHERE project_id=$1 ORDER BY sort_order`, [id]),
    ]);
    if (!project.rowCount) return reply.code(404).send({ error: 'Project not found' });
    return { project: project.rows[0], milestones: milestones.rows };
  });

  app.patch('/api/client-projects/:id', async (req, reply) => {
    const id = Number((req.params as any).id);
    const body = (req.body || {}) as Record<string, unknown>;
    const status = String(body.status || '');
    if (!PROJECT_STATUSES.includes(status)) return reply.code(400).send({ error: 'Invalid project status' });
    const result = await pool.query(
      `UPDATE client_projects SET status=$2, target_date=COALESCE($3,target_date), updated_at=now()
       WHERE id=$1 RETURNING *`,
      [id, status, body.target_date ? String(body.target_date) : null]
    );
    if (!result.rowCount) return reply.code(404).send({ error: 'Project not found' });
    return { project: result.rows[0] };
  });

  app.patch('/api/client-projects/:projectId/milestones/:milestoneId', async (req, reply) => {
    const projectId = Number((req.params as any).projectId);
    const milestoneId = Number((req.params as any).milestoneId);
    const body = (req.body || {}) as Record<string, unknown>;
    const status = String(body.status || '');
    if (!MILESTONE_STATUSES.includes(status)) return reply.code(400).send({ error: 'Invalid milestone status' });
    const result = await pool.query(
      `UPDATE client_project_milestones SET status=$3,
       completed_at=CASE WHEN $3='completed' THEN COALESCE(completed_at,now()) ELSE NULL END,
       due_date=COALESCE($4,due_date), updated_at=now()
       WHERE id=$1 AND project_id=$2 RETURNING *`,
      [milestoneId, projectId, status, body.due_date ? String(body.due_date) : null]
    );
    if (!result.rowCount) return reply.code(404).send({ error: 'Milestone not found' });
    return { milestone: result.rows[0] };
  });
}
