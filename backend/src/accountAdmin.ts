import { emailNotificationGroups } from '../../shared/types/emailNotifications';
import express, { Router } from 'express';
import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { normalizeEmail, tokenHash, registerAccount } from './auth';
import { transaction } from './db';
import { fields, RequestError, text } from './requestValidation';
import type { AsyncDatabase, AsyncQueryConnection } from './asyncDatabase';

import { accountChangeAudit, emailChangeStatements, notifyPreviousEmail } from './accountIdentity';
import type { IEmailTransport } from './email';
import { processorTaskLabels } from '../../shared/utils/processorHandoff';
import type { EmployeeOrganization, EmployeeOrganizationUpdate } from '../../shared/types/organization';

const companies = ['PEW', 'ICCL', 'FSG'];
const forms = ['Administrative & Payment Request', 'IT Request', 'Cash Voucher', 'Expense Claim', 'R&D Initiative', 'Admin Work Request'];
const employeeDepartments = 'SELECT department_id AS departmentId, position FROM organization_memberships WHERE employee_id=?';
const employeeManager = 'SELECT manager_id AS managerId FROM organization_reporting WHERE employee_id=?';
const unsetManager = 'DELETE FROM organization_reporting WHERE employee_id=?';
const setManager = `WITH RECURSIVE ancestors(id) AS (
  SELECT ? UNION SELECT manager_id FROM organization_reporting JOIN ancestors ON employee_id=ancestors.id
)
INSERT INTO organization_reporting SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM ancestors WHERE id=?)
ON CONFLICT(employee_id) DO UPDATE SET manager_id=excluded.manager_id`;

function parseEmployeeOrganization(value: unknown): EmployeeOrganizationUpdate {
  fields(value, ['previous', 'next']);
  const read = (snapshot: unknown): EmployeeOrganization => {
    fields(snapshot, ['departments', 'managerId']);
    const { departments, managerId } = snapshot as EmployeeOrganization;
    if (!Array.isArray(departments)) throw new RequestError(400, 'Choose valid departments.');
    const choices = departments.map(item => {
      fields(item, ['departmentId', 'position']);
      if (item.position !== 'employee' && item.position !== 'manager') throw new RequestError(400, 'Choose a valid position.');
      return { departmentId: text(item.departmentId, 150), position: item.position };
    });
    if (new Set(choices.map(item => item.departmentId)).size !== choices.length) throw new RequestError(400, 'Choose each department once.');
    return { departments: choices, managerId: managerId === null ? null : text(managerId, 150) };
  };
  const { previous, next } = value as EmployeeOrganizationUpdate;
  return { previous: read(previous), next: read(next) };
}

function employeeOrganizationStatements(id: string, change: EmployeeOrganizationUpdate, memberships: { departmentId: unknown; position: unknown }[], manager: unknown) {
  const { previous, next } = change;
  const current = new Map(memberships.map(row => [row.departmentId, row.position]));
  if ((manager ?? null) !== previous.managerId || current.size !== previous.departments.length ||
    previous.departments.some(item => current.get(item.departmentId) !== item.position)) {
    throw new RequestError(409, 'Department or reporting assignments changed. Reopen Manage access to review the latest assignments.', 'ORGANIZATION_ASSIGNMENT');
  }
  const statements: { sql: string; args: string[]; error?: string }[] = [];
  const nextIds = new Set(next.departments.map(item => item.departmentId));
  for (const { departmentId } of previous.departments) {
    if (!nextIds.has(departmentId)) statements.push({ sql: 'DELETE FROM organization_memberships WHERE employee_id=? AND department_id=?', args: [id, departmentId] });
  }
  for (const { departmentId, position } of next.departments) {
    if (current.get(departmentId) === position) continue;
    statements.push({ sql: `INSERT INTO organization_memberships (department_id, employee_id, position)
      SELECT id, ?, ? FROM organization_departments WHERE id=?
      ON CONFLICT(department_id, employee_id) DO UPDATE SET position=excluded.position`,
    args: [id, position, departmentId], error: 'A selected department is no longer available.' });
  }
  if (next.managerId !== previous.managerId) statements.push(next.managerId === null
    ? { sql: unsetManager, args: [id] }
    : { sql: setManager, args: [next.managerId, id, next.managerId, id], error: 'The reporting manager would create a reporting cycle.' });
  return statements;
}

export function accountAdminRoutes(db: DatabaseSync | AsyncDatabase, origin: string, now: () => number, transport?: IEmailTransport) {
  const router = Router();
  router.use('/admin/accounts', (_req, res, next) => {
    if (!res.locals.user.isSuperAdmin) { next(new RequestError(403, 'Administrator required.')); return; }
    next();
  });
  router.get('/admin/organization', async (_req, res, next) => {
    try {
      if (!res.locals.user.isSuperAdmin) throw new RequestError(403, 'Super admin required.');
      const query = async (sql: string) => 'prepare' in db ? db.prepare(sql).all() : (await db.execute(sql)).rows;
      const [departments, companyManagers, reporting, memberships] = await Promise.all([
        query('SELECT id, company_id AS companyId, name, head_id AS headId FROM organization_departments ORDER BY company_id, name'),
        query('SELECT company_id AS companyId, manager_id AS managerId FROM organization_company_managers'),
        query('SELECT employee_id AS employeeId, manager_id AS managerId FROM organization_reporting'),
        query('SELECT department_id AS departmentId, employee_id AS employeeId, position FROM organization_memberships'),
      ]);
      res.json({ departments, companyManagers, reporting, memberships });
    } catch (error) { next(error); }
  });

  router.put('/admin/organization/:kind', async (req, res, next) => {
    try {
      const id = (value: unknown) => {
        const result = text(value, 150).trim();
        if (!result) throw new RequestError(400, 'Choose a valid account or department.');
        return result;
      };
      const company = (value: unknown) => {
        if (typeof value !== 'string' || !companies.includes(value)) throw new RequestError(400, 'Choose a company.');
        return value;
      };
      const input = req.body;
      let sql: string;
      let args: (string | null)[];
      let requiresChange = false;
      switch (req.params.kind) {
        case 'department': {
          fields(input, ['id', 'companyId', 'name', 'headId']);
          const name = text(input.name, 100).trim();
          if (!name) throw new RequestError(400, 'Enter a department name.');
          sql = `INSERT INTO organization_departments (id, company_id, name, head_id) VALUES (?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET name=excluded.name, head_id=excluded.head_id
            WHERE organization_departments.company_id=excluded.company_id`;
          args = [id(input.id), company(input.companyId), name, input.headId === null ? null : id(input.headId)];
          requiresChange = true;
          break;
        }
        case 'company-manager':
          fields(input, ['companyId', 'managerId']);
          sql = input.managerId === null ? 'DELETE FROM organization_company_managers WHERE company_id=?'
            : `INSERT INTO organization_company_managers VALUES (?, ?)
               ON CONFLICT(company_id) DO UPDATE SET manager_id=excluded.manager_id`;
          args = input.managerId === null ? [company(input.companyId)] : [company(input.companyId), id(input.managerId)];
          break;
        case 'reporting': {
          fields(input, ['employeeId', 'managerId']);
          const employee = id(input.employeeId);
          if (input.managerId === null) {
            sql = unsetManager;
            args = [employee];
            break;
          }
          const manager = id(input.managerId);
          sql = setManager;
          args = [manager, employee, manager, employee];
          requiresChange = true;
          break;
        }
        case 'membership':
          fields(input, ['departmentId', 'employeeId', 'assigned']);
          if (typeof input.assigned !== 'boolean') throw new RequestError(400, 'Choose whether to assign the employee.');
          sql = input.assigned ? 'INSERT OR IGNORE INTO organization_memberships (department_id, employee_id) VALUES (?, ?)'
            : 'DELETE FROM organization_memberships WHERE department_id=? AND employee_id=?';
          args = [id(input.departmentId), id(input.employeeId)];
          break;
        default: throw new RequestError(404, 'Organization setting not found.');
      }
      const changed = 'prepare' in db ? transaction(db, () => {
        if (!res.locals.requireCurrentUser().isSuperAdmin) throw new RequestError(403, 'Super admin required.');
        return db.prepare(sql).run(...args).changes;
      }) : await db.transaction(async tx => {
        if (!(await res.locals.requireCurrentUserAsync(tx)).isSuperAdmin) throw new RequestError(403, 'Super admin required.');
        return (await tx.execute(sql, args)).rowsAffected;
      });
      if (requiresChange && !Number(changed)) throw new RequestError(409, 'This change would create a reporting cycle or move an existing department.');
      res.status(204).end();
    } catch (error) { next(error); }
  });

  router.get('/admin/email-notifications', async (_req, res, next) => {
    try {
      if (!res.locals.user.isSuperAdmin) throw new RequestError(403, 'Super admin required.');
      const query = async (sql: string) => 'prepare' in db ? db.prepare(sql).all() : (await db.execute(sql)).rows;
      const disabled = await query('SELECT event_type FROM disabled_email_events');
      const delivery = await query(`SELECT event_type, status, COUNT(*) AS count FROM (
        SELECT event_type, status FROM email_outbox
        UNION ALL SELECT event_type, status FROM account_email_outbox
      ) GROUP BY event_type, status`);
      res.json({
        disabled: disabled.map(row => String(row.event_type)),
        delivery: delivery.map(row => ({ event: String(row.event_type), status: String(row.status), count: Number(row.count) })),
      });
    } catch (error) { next(error); }
  });
  router.put('/admin/email-notifications/:event', async (req, res, next) => {
    try {
      const event = req.params.event;
      fields(req.body, ['enabled']);
      if (!Object.values(emailNotificationGroups).some(group => Object.hasOwn(group, event)) || typeof req.body.enabled !== 'boolean') {
        throw new RequestError(400, 'Invalid notification setting.');
      }
      const sql = req.body.enabled ? 'DELETE FROM disabled_email_events WHERE event_type=?'
        : 'INSERT OR IGNORE INTO disabled_email_events (event_type) VALUES (?)';
      if ('prepare' in db) transaction(db, () => {
        if (!res.locals.requireCurrentUser().isSuperAdmin) throw new RequestError(403, 'Super admin required.');
        db.prepare(sql).run(event);
      });
      else await db.transaction(async tx => {
        if (!(await res.locals.requireCurrentUserAsync(tx)).isSuperAdmin) throw new RequestError(403, 'Super admin required.');
        await tx.execute(sql, [event]);
      });
      res.status(204).end();
    } catch (error) { next(error); }
  });
  router.get('/admin/accounts', async (_req, res, next) => {
    try {
    const sql = `SELECT id,name,email,notification_email,department,COALESCE(role_override,role) AS effective_role,company_grants,form_grants,is_super_admin,is_disabled,group_admin,company_permissions,job_title,route_rights,company_id,allowed_companies,
      EXISTS(SELECT 1 FROM route_administrators WHERE user_id=account_profiles.id) AS is_route_admin,
      (SELECT json_group_array(json_object('id', id, 'oldName', old_name, 'newName', new_name, 'changedAt', changed_at))
       FROM (SELECT * FROM account_name_changes WHERE user_id = account_profiles.id ORDER BY id DESC)) AS name_history,
      (SELECT json_group_array(json_object('id', id, 'actorId', actor_id, 'field', field,
        'oldValue', old_value, 'newValue', new_value, 'changedAt', changed_at))
       FROM (SELECT * FROM account_identity_changes WHERE user_id=account_profiles.id ORDER BY id DESC)) AS identity_history
      FROM account_profiles ORDER BY name COLLATE NOCASE, id`;
    const accounts = 'prepare' in db ? db.prepare(sql).all() : (await db.execute(sql)).rows;
    res.json(accounts.map(row => ({
      id: row.id, name: row.name, email: row.email, notificationEmail: row.notification_email ? String(row.notification_email) : undefined, department: row.department, role: row.effective_role,
      jobTitle: row.job_title ?? undefined,
      routeRights: typeof row.route_rights === 'string' ? JSON.parse(row.route_rights) : undefined,
      companyId: row.company_id,
      allowedCompanyIds: JSON.parse(String(row.allowed_companies)),
      companyGrants: typeof row.company_grants === 'string' ? JSON.parse(row.company_grants) : null,
      formGrants: typeof row.form_grants === 'string' ? JSON.parse(row.form_grants) : null,
      companyPermissions: typeof row.company_permissions === 'string' ? JSON.parse(row.company_permissions) : undefined,
      isSuperAdmin: row.is_super_admin === 1,
      isDisabled: row.is_disabled === 1,
      isGroupAdmin: row.group_admin === 1,
      identityHistory: JSON.parse(String(row.identity_history)),
      nameHistory: JSON.parse(String(row.name_history)),
      isRouteAdmin: (row as any).is_route_admin === 1,
    })));
    } catch (error) { next(error); }
  });
  router.post('/admin/accounts', express.json({ limit: '3mb' }), async (req, res, next) => {
    try {
      fields(req.body, ['name', 'email', 'department', 'password', 'role', 'mustChangePassword', 'signatureDataUrl']);
      const { name, email, department, password, role, signatureDataUrl } = req.body ?? {};
      const staffRole = role === 'Admin' || role === 'IT' || role === 'Finance' ? role : 'Employee';
      const requireSuperAdmin = 'prepare' in db
        ? () => {
            const actor = res.locals.requireCurrentUser();
            if (!actor.isSuperAdmin) throw new RequestError(403, 'Administrator required.');
          }
        : async (tx: AsyncQueryConnection) => {
            const actor = await res.locals.requireCurrentUserAsync(tx);
            if (!actor.isSuperAdmin) throw new RequestError(403, 'Administrator required.');
          };
      const result = await registerAccount(db, { name, email, department, password, signatureDataUrl }, {
        role: staffRole,
        mustChangePassword: true,
        requireSuperAdmin,
      });
      res.status(201).json(result);
    } catch (error) { next(error); }
  });
  router.patch('/admin/accounts/:id', async (req, res, next) => {
    try {
      fields(req.body, ['name', 'email', 'isDisabled', 'role', 'notificationEmail']);
      const { name, email, isDisabled, role, notificationEmail } = req.body;
      if (role !== undefined && !['Employee', 'Admin', 'IT', 'Finance', 'Director'].includes(role)) throw new RequestError(400, 'Invalid staff role.');
      if (name === undefined && email === undefined && isDisabled === undefined && role === undefined && notificationEmail === undefined) throw new RequestError(400, 'No change requested.');
      if (isDisabled !== undefined && typeof isDisabled !== 'boolean') throw new RequestError(400, 'Invalid account status.');
      const directorGrants = 'UPDATE account_access SET company_grants=?, form_grants=? WHERE user_id=?';
      const directorDefaults = [JSON.stringify(companies), JSON.stringify(Object.fromEntries(companies.map(company => [company, forms])))];
      const normalizedName = name === undefined ? undefined : text(name, 150).trim();
      let previousEmail: string | undefined;
      const normalizedEmail = email === undefined ? undefined : normalizeEmail(text(email, 254));
      if (normalizedEmail !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) throw new RequestError(400, 'Invalid email.');
      const normalizedNotificationEmail = notificationEmail === undefined ? undefined : (notificationEmail === null ? null : normalizeEmail(text(notificationEmail, 254)));
      if (normalizedNotificationEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedNotificationEmail)) throw new RequestError(400, 'Invalid notification email.');
      if ('prepare' in db) transaction(db, () => {
        const actor = res.locals.requireCurrentUser();
        if (!actor.isSuperAdmin) throw new RequestError(403, 'Administrator required.');
        const target = db.prepare('SELECT id,name,email,is_super_admin,is_disabled,COALESCE(role_override,role) AS effective_role FROM account_profiles WHERE id=?').get(req.params.id);
        if (!target) throw new RequestError(404, 'Account not found.');
        if (target.is_disabled === null && (email !== undefined || isDisabled !== undefined || role !== undefined || notificationEmail !== undefined)) throw new RequestError(409, 'Legacy account access requires migration.');
        if (role !== undefined && role !== target.effective_role) {
          db.prepare('UPDATE users SET role=? WHERE id=?').run(role === 'Employee' ? 'Admin' : role, target.id!);
          db.prepare('UPDATE account_access SET role_override=? WHERE user_id=?').run(role === 'Employee' ? 'Employee' : null, target.id!);
          if (role === 'Director') db.prepare(directorGrants).run(...directorDefaults, target.id!);
        }
        if (isDisabled === true && target.is_super_admin === 1 && target.is_disabled !== 1) {
          const active = db.prepare('SELECT count(*) AS count FROM account_access WHERE is_super_admin=1 AND is_disabled=0').get()!;
          if (Number(active.count) <= 1) throw new RequestError(409, 'At least one active administrator is required.');
        }
        if (normalizedEmail !== undefined && normalizedEmail !== target.email) {
          const duplicate = db.prepare('SELECT id FROM users WHERE email=? AND id<>?').get(normalizedEmail, target.id!);
          if (duplicate) throw new RequestError(409, 'Email is already in use.');
          previousEmail = String(target.email);
          for (const [sql, args] of emailChangeStatements(String(target.id), actor.id, previousEmail, normalizedEmail, now())) db.prepare(sql).run(...args);
        }
        if (normalizedName !== undefined && normalizedName !== target.name) {
          db.prepare('UPDATE users SET name=? WHERE id=?').run(normalizedName, target.id!);
          const [sql, args] = accountChangeAudit(String(target.id), actor.id, 'name', String(target.name), normalizedName, now());
          db.prepare(sql).run(...args);
        }
        if (isDisabled !== undefined && Number(isDisabled) !== target.is_disabled) {
          if (isDisabled) {
            db.prepare('UPDATE users SET route_rights=NULL WHERE id=?').run(target.id!);
            db.prepare("UPDATE account_access SET is_disabled=1,company_grants='[]',form_grants='{}' WHERE user_id=?").run(target.id!);
            db.prepare('DELETE FROM account_email_pending WHERE user_id=?').run(target.id!);
            db.prepare('DELETE FROM sessions WHERE user_id=?').run(target.id!);
            db.prepare('DELETE FROM password_resets WHERE user_id=?').run(target.id!);
          } else {
            db.prepare("UPDATE account_access SET is_disabled=0,company_grants='[]',form_grants='{}' WHERE user_id=?").run(target.id!);
          }
        }
        if (normalizedNotificationEmail !== undefined) {
          db.prepare('UPDATE account_access SET notification_email=? WHERE user_id=?').run(normalizedNotificationEmail, target.id!);
        }
      });
      else await db.transaction(async tx => {
        const actor = await res.locals.requireCurrentUserAsync(tx);
        if (!actor.isSuperAdmin) throw new RequestError(403, 'Administrator required.');
        const target = (await tx.execute('SELECT id,name,email,is_super_admin,is_disabled,COALESCE(role_override,role) AS effective_role FROM account_profiles WHERE id=?', [req.params.id])).rows[0];
        if (!target) throw new RequestError(404, 'Account not found.');
        if (target.is_disabled === null && (email !== undefined || isDisabled !== undefined || role !== undefined || notificationEmail !== undefined)) throw new RequestError(409, 'Legacy account access requires migration.');
        const id = String(target.id);
        if (role !== undefined && role !== target.effective_role) {
          await tx.execute('UPDATE users SET role=? WHERE id=?', [role === 'Employee' ? 'Admin' : role, id]);
          await tx.execute('UPDATE account_access SET role_override=? WHERE user_id=?', [role === 'Employee' ? 'Employee' : null, id]);
          if (role === 'Director') await tx.execute(directorGrants, [...directorDefaults, id]);
        }
        if (isDisabled === true && target.is_super_admin === 1 && target.is_disabled !== 1) {
          const active = (await tx.execute('SELECT count(*) AS count FROM account_access WHERE is_super_admin=1 AND is_disabled=0')).rows[0];
          if (Number(active.count) <= 1) throw new RequestError(409, 'At least one active administrator is required.');
        }
        if (normalizedEmail !== undefined && normalizedEmail !== target.email) {
          if ((await tx.execute('SELECT id FROM users WHERE email=? AND id<>?', [normalizedEmail, id])).rows.length) throw new RequestError(409, 'Email is already in use.');
          previousEmail = String(target.email);
          for (const [sql, args] of emailChangeStatements(id, actor.id, previousEmail, normalizedEmail, now())) await tx.execute(sql, args);
        }
        if (normalizedName !== undefined && normalizedName !== target.name) {
          await tx.execute('UPDATE users SET name=? WHERE id=?', [normalizedName, id]);
          const [sql, args] = accountChangeAudit(id, actor.id, 'name', String(target.name), normalizedName, now());
          await tx.execute(sql, args);
        }
        if (isDisabled !== undefined && Number(isDisabled) !== target.is_disabled) {
          await tx.execute("UPDATE account_access SET is_disabled=?,company_grants='[]',form_grants='{}' WHERE user_id=?", [Number(isDisabled), id]);
          if (isDisabled) {
            await tx.execute('UPDATE users SET route_rights=NULL WHERE id=?', [id]);
            await tx.execute('DELETE FROM account_email_pending WHERE user_id=?', [id]);
            await tx.execute('DELETE FROM sessions WHERE user_id=?', [id]);
            await tx.execute('DELETE FROM password_resets WHERE user_id=?', [id]);
          }
        }
        if (normalizedNotificationEmail !== undefined) {
          await tx.execute('UPDATE account_access SET notification_email=? WHERE user_id=?', [normalizedNotificationEmail, id]);
        }
      });
      if (previousEmail && transport) await notifyPreviousEmail(transport, previousEmail);
      res.status(204).end();
    } catch (error) { next(error); }
  });
  router.post('/admin/accounts/:id/reset-link', async (req, res, next) => {
    try {
      const token = randomBytes(32).toString('hex');
      if ('prepare' in db) transaction(db, () => {
        if (!res.locals.requireCurrentUser().isSuperAdmin) throw new RequestError(403, 'Administrator required.');
        const target = db.prepare('SELECT id,is_disabled FROM account_profiles WHERE id=?').get(req.params.id);
        if (!target) throw new RequestError(404, 'Account not found.');
        if (target.is_disabled === 1) throw new RequestError(409, 'Account is disabled.');
        db.prepare(`INSERT INTO password_resets (user_id,token_hash,expires_at) VALUES (?,?,?)
          ON CONFLICT(user_id) DO UPDATE SET token_hash=excluded.token_hash, expires_at=excluded.expires_at`)
          .run(target.id!, tokenHash(token), now() + 30 * 60 * 1000);
      });
      else await db.transaction(async tx => {
        if (!(await res.locals.requireCurrentUserAsync(tx)).isSuperAdmin) throw new RequestError(403, 'Administrator required.');
        const target = (await tx.execute('SELECT id,is_disabled FROM account_profiles WHERE id=?', [req.params.id])).rows[0];
        if (!target) throw new RequestError(404, 'Account not found.');
        if (target.is_disabled === 1) throw new RequestError(409, 'Account is disabled.');
        await tx.execute(`INSERT INTO password_resets (user_id,token_hash,expires_at) VALUES (?,?,?)
          ON CONFLICT(user_id) DO UPDATE SET token_hash=excluded.token_hash, expires_at=excluded.expires_at`, [String(target.id), tokenHash(token), now() + 30 * 60 * 1000]);
      });
      res.json({ link: `${origin}/#reset=${token}` });
    } catch (error) { next(error); }
  });
  router.put('/admin/accounts/:id/grants', async (req, res, next) => {
    try {
      fields(req.body, ['companyIds', 'formsByCompany', 'routeRights', 'jobTitle', 'organization']);
      const { companyIds, formsByCompany, routeRights } = req.body;
      const organization = req.body.organization === undefined ? undefined : parseEmployeeOrganization(req.body.organization);
      const title = req.body.jobTitle === undefined ? undefined : text(req.body.jobTitle, 150, false).trim();
      const organizationOnly = organization && companyIds === undefined && formsByCompany === undefined && routeRights === undefined && title === undefined;
      if (!organizationOnly && (!Array.isArray(companyIds) || companyIds.some(id => !companies.includes(id)) || new Set(companyIds).size !== companyIds.length ||
        !formsByCompany || typeof formsByCompany !== 'object' || Array.isArray(formsByCompany))) throw new RequestError(400, 'Invalid grants.');
      for (const [company, allowed] of Object.entries(formsByCompany ?? {})) {
        if (!companyIds.includes(company) || !Array.isArray(allowed) || allowed.some(form => !forms.includes(form)) || new Set(allowed).size !== allowed.length) throw new RequestError(400, 'Invalid grants.');
      }
      if (routeRights !== undefined) {
        fields(routeRights, companyIds);
        for (const rights of Object.values(routeRights) as Record<string, unknown>[]) {
          fields(rights, ['companyAdmin', 'allFormsFinalApprover', 'finalApproverExcludedForms', 'signerSteps', 'processorTasks', 'submission']);
          if (rights.companyAdmin !== undefined && typeof rights.companyAdmin !== 'boolean') throw new RequestError(400, 'Invalid company admin grant.');
          for (const [kind, scoped] of Object.entries(rights)) {
            if (kind === 'allFormsFinalApprover' && typeof scoped !== 'boolean') throw new RequestError(400, 'Invalid final approver grant.');
            if (kind === 'companyAdmin' || kind === 'allFormsFinalApprover') continue;
            if (kind === 'finalApproverExcludedForms') {
              if (!Array.isArray(scoped) || scoped.some(form => !forms.includes(form)) || new Set(scoped).size !== scoped.length) {
                throw new RequestError(400, 'Invalid final approver form exceptions.');
              }
              continue;
            }
            if (kind === 'submission') {
              if (scoped === false) continue;
              fields(scoped, ['excludedForms']);
              const { excludedForms } = scoped as { excludedForms?: unknown };
              if (!Array.isArray(excludedForms) || excludedForms.some(form => !forms.includes(form)) ||
                new Set(excludedForms).size !== excludedForms.length) throw new RequestError(400, 'Invalid form exceptions.');
              continue;
            }
            fields(scoped, forms);
            for (const [form, ids] of Object.entries(scoped as Record<string, unknown>)) {
              if (!Array.isArray(ids) || ids.length > 20 || new Set(ids).size !== ids.length
                || ids.some(id => typeof id !== 'string' || !id.trim() || id.length > 150
                  || (kind === 'processorTasks' && !Object.hasOwn(processorTaskLabels(form), id)))) {
                throw new RequestError(400, 'Invalid signer or processor grant.');
              }
            }
          }
        }
      }
      const rightsSql = 'UPDATE users SET job_title=CASE WHEN ? THEN ? ELSE job_title END,route_rights=CASE WHEN ? THEN ? ELSE route_rights END WHERE id=?';
      const setGrants = 'INSERT INTO account_access (user_id,company_grants,form_grants) VALUES (?,?,?) ON CONFLICT(user_id) DO UPDATE SET company_grants=excluded.company_grants,form_grants=excluded.form_grants';
      const lookup = 'SELECT id,email,name,is_disabled,route_rights,company_grants FROM account_profiles WHERE id=?';
      const queueAccessReady = `INSERT INTO account_email_outbox
        (id,request_id,event_type,recipient_user_id,recipient_email,recipient_name,subject,payload_json,idempotency_key,status,next_attempt_at,created_at)
        VALUES (lower(hex(randomblob(16))), ?, 'ACCOUNT_ACCESS_READY', ?, ?, ?, 'Your PreciSign access is ready', ?, ?, 'pending', ?, ?)
        ON CONFLICT(idempotency_key) DO NOTHING`;
      const accessReadyArgs = (target: Record<string, unknown>) => {
        if (!companyIds.length || target.company_grants !== '[]') return;
        const timestamp = now();
        return [String(target.id), String(target.id), String(target.email), String(target.name),
          JSON.stringify({ name: target.name, portalUrl: origin }), `precisign/account-access-ready/${target.id}`, timestamp, timestamp];
      };
      const args = (target: Record<string, unknown>) => {
        if (target.is_disabled === 1 || (target.is_disabled === null && routeRights === undefined)) throw new RequestError(409, 'Account cannot receive grants.');
        const id = String(target.id);
        const current = typeof target.route_rights === 'string' ? JSON.parse(target.route_rights) as Record<string, unknown> : undefined;
        const rights = routeRights ?? (current && Object.fromEntries(Object.entries(current).filter(([company]) => companyIds.includes(company))));
        const previousCompanies = typeof target.company_grants === 'string' ? JSON.parse(target.company_grants) as string[] : [];
        const nextForms = { ...formsByCompany };
        for (const companyId of companyIds) {
          if (!previousCompanies.includes(companyId) && !Object.hasOwn(nextForms, companyId)) {
            nextForms[companyId] = [...forms];
          }
        }
        return { grants: [id, JSON.stringify(companyIds), JSON.stringify(nextForms)],
          rights: [Number(title !== undefined), title || null, Number(rights !== undefined), rights === undefined ? null : JSON.stringify(rights), id] };
      };
      const activeManager = 'SELECT id FROM account_profiles WHERE id=? AND COALESCE(is_disabled,0)=0';
      const rejectUnavailableManager = () => { throw new RequestError(400, 'Choose an active reporting manager.', 'ORGANIZATION_ASSIGNMENT'); };
      const validateOrganizationWrite = (changes: number | bigint, error?: string) => {
        if (!changes && error) throw new RequestError(409, error, 'ORGANIZATION_ASSIGNMENT');
      };
      if ('prepare' in db) transaction(db, () => {
        if (!res.locals.requireCurrentUser().isSuperAdmin) throw new RequestError(403, 'Administrator required.');
        const target = db.prepare(lookup).get(req.params.id);
        if (!target) throw new RequestError(404, 'Account not found.');
        if (target.is_disabled === 1) throw new RequestError(409, 'Account cannot receive grants.');
        if (organization) {
          const managerId = organization.next.managerId;
          if (managerId && managerId !== organization.previous.managerId && !db.prepare(activeManager).get(managerId)) rejectUnavailableManager();
          const memberships = db.prepare(employeeDepartments).all(req.params.id) as { departmentId: string; position: string }[];
          const manager = db.prepare(employeeManager).get(req.params.id)?.managerId;
          for (const statement of employeeOrganizationStatements(String(target.id), organization, memberships, manager)) {
            validateOrganizationWrite(db.prepare(statement.sql).run(...statement.args).changes, statement.error);
          }
        }
        if (!organizationOnly) {
          const values = args(target);
          db.prepare(setGrants).run(...values.grants);
          db.prepare(rightsSql).run(...values.rights);
          const notification = accessReadyArgs(target);
          if (notification) db.prepare(queueAccessReady).run(...notification);
        }
      });
      else await db.transaction(async tx => {
        if (!(await res.locals.requireCurrentUserAsync(tx)).isSuperAdmin) throw new RequestError(403, 'Administrator required.');
        const target = (await tx.execute(lookup, [req.params.id])).rows[0];
        if (!target) throw new RequestError(404, 'Account not found.');
        if (target.is_disabled === 1) throw new RequestError(409, 'Account cannot receive grants.');
        if (organization) {
          const managerId = organization.next.managerId;
          if (managerId && managerId !== organization.previous.managerId && !(await tx.execute(activeManager, [managerId])).rows.length) rejectUnavailableManager();
          const memberships = (await tx.execute(employeeDepartments, [req.params.id])).rows as unknown as { departmentId: string; position: string }[];
          const manager = (await tx.execute(employeeManager, [req.params.id])).rows[0]?.managerId;
          for (const statement of employeeOrganizationStatements(String(target.id), organization, memberships, manager)) {
            validateOrganizationWrite((await tx.execute(statement.sql, statement.args)).rowsAffected, statement.error);
          }
        }
        if (!organizationOnly) {
          const values = args(target);
          await tx.execute(setGrants, values.grants);
          await tx.execute(rightsSql, values.rights);
          const notification = accessReadyArgs(target);
          if (notification) await tx.execute(queueAccessReady, notification);
        }
      });
      res.status(204).end();
    } catch (error) { next(error); }
  });
  return router;
}
