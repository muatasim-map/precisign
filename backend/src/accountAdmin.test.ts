import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { openDatabase } from './db';
import { createSession, provisionUser, sessionUser, tokenHash, sessionUserAsync, hashPassword } from './auth';
import { openAsyncDatabase, migrateAsyncDatabase, type AsyncDatabase } from './asyncDatabase';
import { randomUUID } from 'node:crypto';
import { createApp } from './app';
import { initRemoteTursoTestDb } from './tursoTestSafety';

test('super-admin directory preserves identity, revokes sessions, and clears access on disable', async () => {
  const url = process.env.PRECISIGN_TURSO_TEST_URL;
  let remote: AsyncDatabase | undefined;
  if (url) {
    remote = await initRemoteTursoTestDb('accountAdmin test');
  }
  const local = remote ? undefined : openDatabase(':memory:');
  const db = remote ?? local!;
  const execute = async (sql: string, ...args: (string | number)[]) => remote ? (await remote.execute(sql, args)).rows : local!.prepare(sql).all(...args);
  const suffix = remote ? randomUUID() : 'local';
  const adminEmail = remote ? `admin-${suffix}@example.test` : 'admin@example.test';
  const workerEmail = remote ? `worker-${suffix}@example.test` : 'worker@example.test';
  const newEmail = remote ? `new-${suffix}@example.test` : 'new@example.test';
  const createEmail = `created-${suffix}@example.test`;
  const requestId = remote ? randomUUID() : 'request';
  const addUser = async (name: string, email: string) => {
    if (local) return provisionUser(local, {name, email, department:'Test', role:'Admin', companyId:'PEW'}, password);
    const id = randomUUID();
    await execute('INSERT INTO users (id,email,name,role,department,company_id,password_hash) VALUES (?,?,?,?,?,?,?)', id, email, name, 'Admin', 'Test', 'PEW', await hashPassword(password));
    return id;
  };
  const newSession = async (id: string) => {
    if (local) return createSession(local,id);
    const token = randomUUID().replaceAll('-','') + randomUUID().replaceAll('-','');
    await execute('INSERT INTO sessions VALUES (?,?,?)', tokenHash(token), id, Date.now()+3600000);
    return token;
  };
  const lookupSession = async (token: string) => remote ? sessionUserAsync(remote,token) : sessionUser(local!,token);
  const password = 'Synthetic-password-123';
  const adminId = await addUser('Admin', adminEmail);
  const userId = await addUser('Worker', workerEmail);
  await execute("INSERT INTO account_access (user_id, company_grants, is_super_admin) VALUES (?, '[\"PEW\"]', 1)", adminId);
  await execute("INSERT INTO account_access (user_id, company_grants, form_grants) VALUES (?, '[\"PEW\"]', '{\"PEW\":[\"IT Request\"]}')", userId);
  await execute("INSERT INTO requests VALUES (?,'PEW',?,'Approved',1,'{}')", requestId, userId);
  const admin = `precisign_session=${await newSession(adminId)}`;
  const oldToken = await newSession(userId);
  const user = `precisign_session=${oldToken}`;
  const origin = 'http://localhost:3000';
  const app = await createApp(db, { origin, secureCookies: false });
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/admin/accounts`;
  const get = (cookie: string) => fetch(base, { headers: { Cookie: cookie } });
  const patch = (id: string, cookie: string, body: unknown) => fetch(`${base}/${id}`, {
    method: 'PATCH', headers: { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  try {
    const create = (cookie: string, email: string) => fetch(base, {
      method: 'POST', headers: { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'New employee', email, department: 'Accounts', password, role: 'Finance' }),
    });
    assert.equal((await create(user, createEmail)).status, 403);
    const creation = await create(admin, createEmail);
    assert.equal(creation.status, 201);
    const created = await creation.json();
    assert.equal(created.role, 'Finance');
    const access = (await execute('SELECT must_change_password, is_super_admin FROM account_access WHERE user_id=?', created.id))[0];
    assert.equal(access.must_change_password, 1);
    assert.equal(access.is_super_admin, 0);
    assert.equal((await create(admin, createEmail.toUpperCase())).status, 409);
    const grantNewAccount = () => fetch(`${base}/${created.id}/grants`, {
      method: 'PUT', headers: { Cookie: admin, Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyIds: ['PEW'], formsByCompany: {}, routeRights: { PEW: { submission: { excludedForms: [] } } } }),
    });
    assert.equal((await grantNewAccount()).status, 204);
    assert.ok(JSON.parse(String((await execute('SELECT form_grants FROM account_access WHERE user_id=?', created.id))[0].form_grants)).PEW.includes('IT Request'));
    assert.equal((await grantNewAccount()).status, 204);
    const notifications = await execute("SELECT recipient_email FROM account_email_outbox WHERE recipient_user_id=? AND event_type='ACCOUNT_ACCESS_READY'", created.id);
    assert.deepEqual(notifications.map(row => row.recipient_email), [createEmail]);
    if (local) {
      const organization = new URL('/api/admin/organization', base).href;
      const change = (kind: string, body: unknown, cookie = admin) => fetch(`${organization}/${kind}`, {
        method: 'PUT', headers: { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      assert.equal((await fetch(organization, { headers: { Cookie: user } })).status, 403);
      assert.equal((await change('company-manager', { companyId: 'PEW', managerId: userId }, user)).status, 403);
      assert.equal((await change('company-manager', { companyId: 'PEW', managerId: userId })).status, 204);
      for (const companyId of ['PEW', 'ICCL']) {
        const departmentId = `${companyId}-quality`;
        assert.equal((await change('department', { id: departmentId, companyId, name: 'Quality', headId: userId })).status, 204);
        assert.equal((await change('membership', { departmentId, employeeId: created.id, assigned: true })).status, 204);
      }
      assert.equal((await change('reporting', { employeeId: created.id, managerId: userId })).status, 204);
      assert.equal((await change('reporting', { employeeId: userId, managerId: created.id })).status, 409);
      const settings = await (await fetch(organization, { headers: { Cookie: admin } })).json();
      assert.deepEqual(settings.departments.filter((department: { name: string }) => department.name === 'Quality').map((department: { headId: string }) => department.headId), [userId, userId]);
      assert.deepEqual(settings.departments.filter((department: { companyId: string; name: string }) => department.companyId === 'FSG').map((department: { name: string }) => department.name), ['Accounts', 'GRO', 'HR', 'IT', 'Operations', 'Purchase']);
      assert.deepEqual(settings.companyManagers, [{ companyId: 'PEW', managerId: userId }]);
      assert.deepEqual(settings.reporting, [{ employeeId: created.id, managerId: userId }]);
      assert.equal(settings.memberships.length, 2);
      const previous = { departments: [
        { departmentId: 'PEW-quality', position: 'employee' }, { departmentId: 'ICCL-quality', position: 'employee' },
      ], managerId: userId };
      const next = { departments: [
        { departmentId: 'PEW-quality', position: 'manager' }, { departmentId: 'starter-FSG-accounts', position: 'employee' },
      ], managerId: null };
      const saveAssignments = (from: unknown, to: unknown, cookie = admin) => fetch(`${base}/${created.id}/grants`, {
        method: 'PUT', headers: { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ organization: { previous: from, next: to } }),
      });
      const grantsBefore = await execute('SELECT * FROM account_access WHERE user_id=?', created.id);
      assert.equal((await saveAssignments(previous, next, user)).status, 403);
      assert.equal((await saveAssignments(previous, { ...next, managerId: created.id })).status, 409);
      assert.equal((await saveAssignments(previous, next)).status, 204, 'A rejected save leaves assignments intact');
      assert.equal((await saveAssignments(previous, next)).status, 409, 'Older editors cannot overwrite newer assignments');
      const updated = await (await fetch(organization, { headers: { Cookie: admin } })).json();
      assert.deepEqual(updated.memberships.map(({ employeeId: _, ...assignment }: { employeeId: string }) => assignment).sort((a: { departmentId: string }, b: { departmentId: string }) => a.departmentId.localeCompare(b.departmentId)), next.departments);
      assert.deepEqual(updated.reporting, []);
      assert.deepEqual(await execute('SELECT * FROM account_access WHERE user_id=?', created.id), grantsBefore);
    }
    const userSession = { headers: { Cookie: user } };
    const bootstrap = new URL('/api/bootstrap', base);
    const changeGrants = (forms: string[], submission?: unknown) => fetch(`${base}/${userId}/grants`, {
      method: 'PUT', headers: { Cookie: admin, Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyIds: ['PEW'], formsByCompany: { PEW: forms }, routeRights: submission === undefined ? undefined : { PEW: { submission } } }),
    });
    const before = await (await fetch(bootstrap, userSession)).json();
    assert.deepEqual(before.user.formGrants.PEW, ['IT Request']);
    assert.equal((await changeGrants(['Administrative & Payment Request'])).status, 204);
    const after = await (await fetch(bootstrap, userSession)).json();
    assert.deepEqual(after.user.formGrants.PEW, ['Administrative & Payment Request']);
    assert.equal((await changeGrants([])).status, 204);
    const removed = await (await fetch(bootstrap, userSession)).json();
    assert.deepEqual(removed.user.formGrants.PEW ?? [], []);
    const draft = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/drafts/PEW/Admin%20Work%20Request`;
    assert.equal((await fetch(draft, userSession)).status, 403);
    assert.equal((await changeGrants([], { excludedForms: [] })).status, 204);
    assert.equal((await fetch(draft, userSession)).status, 200);
    assert.equal((await changeGrants([], { excludedForms: ['Admin Work Request'] })).status, 204);
    assert.equal((await fetch(draft, userSession)).status, 403);
    assert.equal((await changeGrants([], false)).status, 204);
    assert.equal((await fetch(draft, userSession)).status, 403);
    const submit = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/requests`;
    assert.equal((await fetch(submit, { method: 'POST', headers: { Cookie: user, Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ companyId: 'PEW', formType: 'Cash Voucher' }) })).status, 403);
    assert.equal((await get(user)).status, 403);
    assert.equal((await patch(userId, user, { isDisabled: true })).status, 403);
    assert.equal((await patch(userId, user, { role: 'Finance' })).status, 403);
    assert.equal((await patch(userId, admin, { role: 'Super Admin' })).status, 400);
    assert.equal((await patch(userId, admin, { role: 'Finance' })).status, 204);
    assert.equal((await lookupSession(oldToken))?.role, 'Finance');
    assert.equal((await patch(userId, admin, { role: 'Employee' })).status, 204);
    assert.equal((await lookupSession(oldToken))?.role, 'Employee');
    const accounts = await (await get(admin)).json();
    assert.ok(accounts.some((account: { id: string }) => account.id === userId));
    assert.equal(accounts.find((account: { id: string }) => account.id === created.id)?.role, 'Finance');
    assert.equal(JSON.stringify(accounts).includes('password_hash'), false);
    assert.equal((await patch(adminId, admin, { isDisabled: true })).status, 409);
    assert.equal((await patch(userId, admin, { email: adminEmail.toUpperCase() })).status, 409);
    assert.equal((await patch(userId, admin, { email: newEmail.toUpperCase() })).status, 204);
    assert.equal((await lookupSession(oldToken)), null);
    assert.equal((await execute('SELECT requester_id FROM requests WHERE id=?', requestId))[0].requester_id, userId);
    const activeToken = await newSession(userId);
    assert.equal((await patch(userId, admin, { isDisabled: true })).status, 204);
    assert.equal((await lookupSession(activeToken)), null);
    assert.equal((await fetch(`${base}/../../auth/me`, { headers: { Cookie: `precisign_session=${activeToken}` } })).status, 401);
    assert.equal((await patch(userId, admin, { isDisabled: false })).status, 204);
    const restored = (await execute('SELECT company_grants,form_grants FROM account_access WHERE user_id=?', userId))[0];
    assert.equal(restored.company_grants, '[]');
    assert.equal(restored.form_grants, '{}');
    assert.equal((await execute('SELECT email FROM users WHERE id=?', userId))[0].email, newEmail);
    assert.equal((await patch(created.id, admin, { role: 'Director' })).status, 204);
    const director = (await execute('SELECT company_grants, form_grants FROM account_access WHERE user_id=?', created.id))[0];
    assert.deepEqual(JSON.parse(String(director.company_grants)), ['PEW', 'ICCL', 'FSG']);
    const directorForms = JSON.parse(String(director.form_grants));
    assert.ok(['PEW', 'ICCL', 'FSG'].every(company => directorForms[company].includes('Expense Claim')));
    const finalCompanyIds = ['PEW', 'ICCL', 'FSG'];
    const finalGrants = await fetch(`${base}/${created.id}/grants`, {
      method: 'PUT', headers: { Cookie: admin, Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        companyIds: finalCompanyIds, formsByCompany: directorForms,
        routeRights: Object.fromEntries(finalCompanyIds.map(company => [company, { allFormsFinalApprover: true }])),
      }),
    });
    assert.equal(finalGrants.status, 204);
    const roster = await (await fetch(bootstrap, { headers: { Cookie: admin } })).json();
    const finalApprover = roster.users.find((entry: { id: string }) => entry.id === created.id);
    assert.ok(finalCompanyIds.every(company => finalApprover.routeRights[company].allFormsFinalApprover));
    assert.equal((await patch(created.id, admin, { role: 'Employee' })).status, 204);
    const demoted = (await execute('SELECT role_override, company_grants FROM account_access WHERE user_id=?', created.id))[0];
    assert.equal(demoted.role_override, 'Employee');
    assert.deepEqual(JSON.parse(String(demoted.company_grants)), finalCompanyIds);
  } finally {
    server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve()));
    if (remote) await remote.transaction(async tx => {
      await tx.execute('DELETE FROM requests WHERE id=?', [requestId]);
      await tx.execute('DELETE FROM users WHERE id IN (?,?) OR email=?', [adminId,userId,createEmail]);
    });
    db.close();
  }
});
