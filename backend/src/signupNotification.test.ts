import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { openDatabase } from './db';
import { provisionUser } from './auth';
import { createApp } from './app';
import { MockEmailTransport } from './email';

test('signup queues one notification per active super admin and retries delivery', async () => {
  const db = openDatabase(':memory:');
  const password = 'Synthetic-password-123';
  const addAdmin = async (email: string, disabled = false) => {
    const id = await provisionUser(db, { name: 'Admin', email, role: 'Admin', department: 'Test', companyId: 'PEW' }, password);
    db.prepare('INSERT INTO account_access (user_id,is_super_admin,is_disabled) VALUES (?,1,?)').run(id, disabled ? 1 : 0);
  };
  await addAdmin('admin1@example.test');
  await addAdmin('admin2@example.test');
  await addAdmin('disabled@example.test', true);
  const transport = new MockEmailTransport();
  let now = 100000;
  const origin = 'http://localhost:3000';
  const app = await createApp(db, { origin, secureCookies: false, emailTransport: transport, now: () => now });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/auth/signup`;
  const post = (body: unknown) => fetch(url, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const input = { name: '<New Employee>', email: 'new@example.test', department: 'Engineering', jobTitle: 'Manager', password };
  try {
    assert.equal((await post(input)).status, 201);
    assert.equal((await post(input)).status, 409);
    assert.equal((await post({ ...input, email: 'invalid' })).status, 400);
    const rows = db.prepare('SELECT * FROM account_email_outbox ORDER BY recipient_email').all();
    assert.equal(rows.length, 2);
    assert.deepEqual(rows.map(r => r.recipient_email), ['admin1@example.test', 'admin2@example.test']);
    const worker = (app as any).accountOutboxProcessor;
    db.prepare("INSERT INTO disabled_email_events VALUES ('ACCOUNT_CREATED')").run();
    assert.equal((await worker.processBatch()).processed, 0);
    assert.equal(transport.sent.length, 0);
    db.prepare("DELETE FROM disabled_email_events WHERE event_type='ACCOUNT_CREATED'").run();
    transport.failNextWith = { message: 'Temporary failure', retryable: true };
    await worker.processBatch();
    assert.equal(transport.sent.length, 1);
    assert.equal(db.prepare("SELECT count(*) AS n FROM account_email_outbox WHERE status='pending'").get()?.n, 1);
    now += 10000;
    await worker.processBatch();
    assert.equal(transport.sent.length, 2);
    assert.match(transport.sent[0].html, /&lt;New Employee&gt;/);
    assert.match(transport.sent[0].text!, /new@example.test/);
    assert.match(transport.sent[0].text!, /Engineering/);
    assert.match(transport.sent[0].text!, /Manager/);
    assert.match(transport.sent[0].text!, /http:\/\/localhost:3000\/settings\/users/);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
    db.close();
  }
});

test('async database signup queues and sends the super admin notification', async () => {
  const { openAsyncDatabase, migrateAsyncDatabase } = await import('./asyncDatabase');
  const { registerAccount } = await import('./auth');
  const { OutboxProcessor } = await import('./email');
  const db = openAsyncDatabase('file::memory:');
  try {
    await migrateAsyncDatabase(db);
    await db.execute("INSERT INTO users (id,email,name,role,department,company_id,password_hash) VALUES ('admin','admin@example.test','Admin','Admin','Test','PEW','unused')");
    await db.execute("INSERT INTO account_access (user_id,is_super_admin) VALUES ('admin',1)");
    await registerAccount(db, { name: 'Employee', email: 'employee@example.test', department: 'Test', password: 'Synthetic-password-123' }, { signupNotification: { origin: 'https://example.test', now: 1000 } });
    const transport = new MockEmailTransport();
    await new OutboxProcessor(db, transport, { accountNotifications: true, now: () => 1000 }).processBatch();
    assert.equal(transport.sent.length, 1);
    assert.equal(transport.sent[0].to, 'admin@example.test');
    assert.match(transport.sent[0].text!, /https:\/\/example.test\/settings\/users/);
  } finally { db.close(); }
});
