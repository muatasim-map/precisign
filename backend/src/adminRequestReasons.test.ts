import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createApp } from './app';
import { createSession, provisionUser } from './auth';
import { openDatabase } from './db';
import { adminRequestReasons, type AdminReasonRoutes, type AdminRequestReason } from '../../shared/utils/adminRequestReasons';
import { routeDraft } from '../../shared/utils/routeForms';
import { INITIAL_REQUESTS } from '../../shared/data/seedData';

test('reason routes select one final approver and release processor access and email in order', async () => {
  const db = openDatabase(':memory:');
  const people = ['Requester', 'Department', 'Final', 'Payment', 'GRO', 'Super admin', 'Delegate'];
  const ids = await Promise.all(people.map((name, index) => provisionUser(db, {
    name, email: `person${index}@example.test`, department: 'Synthetic', companyId: 'PEW', role: 'Admin',
  }, 'Synthetic-test-password-123')));
  const [requester, department, final, payment, gro, superAdmin, delegate] = ids;
  db.prepare('INSERT INTO account_access (user_id, is_super_admin) VALUES (?, 1)').run(superAdmin);
  db.prepare('UPDATE users SET route_rights=? WHERE id=?').run('{"PEW":{"companyAdmin":true}}', delegate);
  const cookies = new Map<string, string>(ids.map(id => [id, `precisign_session=${createSession(db, id)}`]));
  const origin = 'http://localhost:3000';
  const app = await createApp(db, { origin, secureCookies: false });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}/api`;
  const send = (actor: string, path: string, method = 'GET', body?: object) => fetch(base + path, {
    method, headers: { Origin: origin, Cookie: cookies.get(actor)!, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
  });
  const signature = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVR4nGMQMgkTMgljgFAAEA4CcUNrdOsAAAAASUVORK5CYII=';
  const formType = 'Administrative & Payment Request';
  const reasons = Object.fromEntries(Object.entries(adminRequestReasons).map(([key, value]) => [key, {
    department: [key === 'salary-certificate' ? final : department],
    ...(value.payment ? { payment: [payment] } : {}),
    ...(value.gro ? { gro: [gro] } : {}),
  }])) as unknown as AdminReasonRoutes['reasons'];
  const workflow = { ...routeDraft('PEW', formType), adminReasonRoutes: { final: [final, department], reasons } };
  const workflowPath = '/workflows/PEW/' + encodeURIComponent(formType);
  const form = INITIAL_REQUESTS[0].formData;
  const paymentDetails = { amount: '10', transferMode: 'Bank', purpose: 'Government Payment' };
  const submit = (reason: AdminRequestReason, signerChoices?: object, processorChoices?: object) => send(requester, '/requests', 'POST', {
    companyId: 'PEW', formType, signatureDataUrl: signature, submissionKey: crypto.randomUUID(),
    signerChoices, processorChoices, expectedWorkflowVersion: 1,
    formData: { dateOfRequest: form.dateOfRequest, department: 'Synthetic', priority: 'Medium', workDescription: 'Synthetic request',
      documents: form.documents, administrativePayment: { reason, documentDescription: '', payment: adminRequestReasons[reason].payment ? paymentDetails : undefined } },
  });
  const notifications = (requestId: string) => db.prepare(
    'SELECT event_type, recipient_user_id FROM email_outbox WHERE request_id=? ORDER BY rowid',
  ).all(requestId).map(row => [row.event_type, row.recipient_user_id]);
  const received = (requestId: string, event: string) => notifications(requestId).filter(row => row[0] === event).map(row => row[1]);
  try {
    assert.equal((await send(delegate, workflowPath, 'PUT', { expectedVersion: 0, workflow })).status, 403);
    const config = await send(superAdmin, workflowPath, 'PUT', { expectedVersion: 0, workflow });
    assert.equal(config.status, 200, await config.text());
    assert.equal((await submit('salary-certificate', { [workflow.stages[1].id]: final })).status, 400);
    assert.equal((await submit('iqama-renewal', undefined, { finance: [requester] })).status, 400);
    for (const reason of Object.keys(adminRequestReasons) as AdminRequestReason[]) {
      const response = await submit(reason);
      assert.equal(response.status, 201, await response.clone().text());
      const record = await response.json();
      assert.deepEqual(record.approvalSteps.map((step: { assignedUserId: string }) => step.assignedUserId),
        reason === 'salary-certificate' ? [final, department] : [department, final]);
      assert.deepEqual(record.processorHandoff.map((task: { taskId: string }) => task.taskId),
        [...(adminRequestReasons[reason].payment ? ['finance'] : []), ...(adminRequestReasons[reason].gro ? ['admin'] : [])]);
      const path = '/requests/' + record.id;
      const first = await send(record.approvalSteps[0].assignedUserId, path + '/approve', 'POST', { expectedRevision: 1, signatureDataUrl: signature });
      assert.equal(first.status, 200, await first.text());
      const approval = await send(record.approvalSteps[1].assignedUserId, path + '/approve', 'POST', { expectedRevision: 2, signatureDataUrl: signature });
      assert.equal(approval.status, 200, await approval.clone().text());
      assert.equal((await approval.json()).status, 'Approved');
      assert.deepEqual(received(record.id, 'ROUTE_COMPLETED'), [requester]);
      assert.deepEqual(received(record.id, 'PROCESSOR_HANDOFF'), adminRequestReasons[reason].payment ? [payment] : adminRequestReasons[reason].gro ? [gro] : []);
      let revision = 3;
      if (adminRequestReasons[reason].payment) {
        if (adminRequestReasons[reason].gro) {
          assert.equal((await send(gro, path)).status, 404);
          assert.equal((await send(gro, path + '/process', 'POST', { expectedRevision: revision, action: 'adminWork', note: '' })).status, 404);
        }
        const paid = await send(payment, path + '/process', 'POST', { expectedRevision: revision++, action: 'payment', note: '' });
        assert.equal(paid.status, 200, await paid.clone().text());
        assert.equal((await paid.json()).status, 'Approved');
      }
      if (adminRequestReasons[reason].gro) {
        assert.equal((await send(gro, path)).status, 200);
        assert.deepEqual(received(record.id, 'PROCESSOR_HANDOFF'), adminRequestReasons[reason].payment ? [payment, gro] : [gro]);
        assert.deepEqual(received(record.id, 'PROCESSING_COMPLETED'), []);
        const processed = await send(gro, path + '/process', 'POST', { expectedRevision: revision++, action: 'adminWork', note: '' });
        assert.equal(processed.status, 200, await processed.clone().text());
        assert.equal((await processed.json()).status, 'Approved');
      }
      assert.deepEqual(received(record.id, 'PROCESSING_COMPLETED'), adminRequestReasons[reason].payment || adminRequestReasons[reason].gro ? [requester] : []);
    }
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    db.close();
  }
});
