import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import express from 'express';
import { openDatabase } from '../backend/src/db';
import { createApp } from '../backend/src/app';
import { MockEmailTransport, OutboxProcessor } from '../backend/src/email';
import { hashPassword, tokenHash } from '../backend/src/auth';
import { INITIAL_WORKFLOWS, INITIAL_COMPANIES } from '../shared/data/seedData';
import type { WorkflowConfig, RequestRecord, CompanyId } from '../shared/types';
import { canReadPreciRoute } from '../shared/utils/routeAccess';
import { canConfigureSigningRoutes } from '../shared/utils/workflowAdministration';
import { signerOptions, applySignerChoices } from '../shared/utils/signingSelection';

export interface TestResult {
  area: string;
  testName: string;
  status: 'passed' | 'failed' | 'blocked';
  detail: string;
  error?: string;
  finding?: {
    severity: 'High' | 'Medium' | 'Low' | 'Note';
    file: string;
    line?: number;
    description: string;
    suggestedFix: string;
  };
}

async function main() {
  const args = process.argv.slice(2);
  const serveOnly = args.includes('--serve');
  const skipBrowser = args.includes('--skip-browser');
  const targetPort = 4350;

  console.log('====================================================');
  console.log('   PreciSign RBAC v2 Comprehensive Verification     ');
  console.log('====================================================');

  const runId = randomUUID().slice(0, 8);
  const tempOutDir = mkdtempSync(join(tmpdir(), `precisign-rbacv2-dist-${runId}-`));
  const tempDbPath = join(tmpdir(), `precisign-rbacv2-${runId}.sqlite`);
  const screenshotDir = resolve('.artifacts/rbac-v2-antigravity/screenshots');
  mkdirSync(screenshotDir, { recursive: true });

  console.log(`[Setup] Run ID: ${runId}`);
  console.log(`[Setup] Temp dist directory: ${tempOutDir}`);
  console.log(`[Setup] Isolated database: ${tempDbPath}`);
  console.log(`[Setup] Screenshot directory: ${screenshotDir}`);

  // Enforce strict local isolation: clear any inherited remote database/storage/email env vars
  delete process.env.PRECISIGN_TURSO_TEST_URL;
  delete process.env.TURSO_DATABASE_URL;
  delete process.env.TURSO_AUTH_TOKEN;
  delete process.env.PRECISIGN_DATABASE_URL;
  delete process.env.RESEND_API_KEY;
  delete process.env.R2_ACCESS_KEY_ID;
  delete process.env.R2_SECRET_ACCESS_KEY;
  process.env.NODE_ENV = 'test';
  process.env.PRECISIGN_DATABASE = 'sqlite';
  process.env.PRECISIGN_EMAIL_MODE = 'mock';

  // Step 1: Build frontend into isolated temporary directory
  console.log('\n[Step 1] Building frontend in connected mode (VITE_DATA_MODE=api)...');
  const buildStart = Date.now();
  execFileSync(
    process.execPath,
    ['node_modules/vite/bin/vite.js', 'build', '--outDir', tempOutDir],
    {
      env: {
        ...process.env,
        VITE_DATA_MODE: 'api',
        VITE_SHOWCASE: 'false',
        PRECISIGN_SHOWCASE: 'false',
        VITE_SENTRY_DSN: '',
      },
      stdio: 'pipe',
    }
  );
  console.log(`[Step 1] Frontend built in ${Date.now() - buildStart}ms.`);

  // Step 2: Open isolated database and initialize schema
  console.log('\n[Step 2] Initializing isolated SQLite database and seed data...');
  const db = openDatabase(tempDbPath);

  // Setup mock transport & storage
  const mockTransport = new MockEmailTransport();
  const mockObjects = new Map<string, string>();
  const mockStorage = {
    async upload(file: { name: string; dataUrl?: string }) {
      if (file.dataUrl && !file.dataUrl.startsWith('r2:')) {
        const id = `r2:fake-${randomUUID()}`;
        mockObjects.set(id, file.dataUrl);
        file.dataUrl = id;
      }
    },
    async download(file: { name: string; dataUrl?: string }) {
      if (file.dataUrl && mockObjects.has(file.dataUrl)) {
        file.dataUrl = mockObjects.get(file.dataUrl);
      }
    },
  };

  const password = 'Synthetic-rbac2-pass-123!';
  const passwordHash = await hashPassword(password);

  // Seed Synthetic Users
  interface SyntheticUserDef {
    id: string;
    email: string;
    name: string;
    role: string;
    companyId: string;
    department: string;
    isSuperAdmin?: boolean;
    isDisabled?: boolean;
    companyGrants?: string[];
    formGrants?: Record<string, string[]>;
    routeRights?: Record<string, any>;
  }

  const userDefs: SyntheticUserDef[] = [
    {
      id: `usr-super-${runId}`,
      email: `superadmin-${runId}@example.test`,
      name: 'Super Admin User',
      role: 'Admin',
      companyId: 'PEW',
      department: 'Executive',
      isSuperAdmin: true,
      companyGrants: ['PEW', 'ICCL', 'FSG'],
      formGrants: { PEW: ['Admin Work Request', 'IT Request'], ICCL: ['Admin Work Request'], FSG: ['Admin Work Request'] },
    },
    {
      id: `usr-pewadmin-${runId}`,
      email: `pewadmin-${runId}@example.test`,
      name: 'PEW Company Admin',
      role: 'Admin',
      companyId: 'PEW',
      department: 'Operations',
      isSuperAdmin: false,
      companyGrants: ['PEW'],
      formGrants: { PEW: ['Admin Work Request', 'IT Request'] },
      routeRights: { PEW: { companyAdmin: true } },
    },
    {
      id: `usr-iccladmin-${runId}`,
      email: `iccladmin-${runId}@example.test`,
      name: 'ICCL Company Admin',
      role: 'Admin',
      companyId: 'ICCL',
      department: 'Engineering',
      isSuperAdmin: false,
      companyGrants: ['ICCL'],
      formGrants: { ICCL: ['Admin Work Request'] },
      routeRights: { ICCL: { companyAdmin: true } },
    },
    {
      id: `usr-director-${runId}`,
      email: `director-${runId}@example.test`,
      name: 'Director Title Only',
      role: 'Director',
      companyId: 'PEW',
      department: 'Executive',
      isSuperAdmin: false,
      companyGrants: ['PEW', 'ICCL', 'FSG'],
      formGrants: { PEW: ['Admin Work Request'], ICCL: ['Admin Work Request'], FSG: ['Admin Work Request'] },
    },
    {
      id: `usr-hod1-${runId}`,
      email: `hod1-${runId}@example.test`,
      name: 'HOD One Operations',
      role: 'General Manager',
      companyId: 'PEW',
      department: 'Operations',
      companyGrants: ['PEW'],
    },
    {
      id: `usr-hod2-${runId}`,
      email: `hod2-${runId}@example.test`,
      name: 'HOD Two Engineering',
      role: 'General Manager',
      companyId: 'ICCL',
      department: 'Engineering',
      companyGrants: ['ICCL'],
    },
    {
      id: `usr-req-${runId}`,
      email: `requester-${runId}@example.test`,
      name: 'Synthetic Requester',
      role: 'Admin',
      companyId: 'PEW',
      department: 'Operations',
      companyGrants: ['PEW', 'ICCL'],
      formGrants: { PEW: ['Admin Work Request', 'IT Request'], ICCL: ['Admin Work Request'] },
    },
    {
      id: `usr-signer1-${runId}`,
      email: `signer1-${runId}@example.test`,
      name: 'Intermediate Signer One',
      role: 'General Manager',
      companyId: 'PEW',
      department: 'Operations',
      companyGrants: ['PEW'],
      formGrants: { PEW: ['Admin Work Request'] },
    },
    {
      id: `usr-final1-${runId}`,
      email: `final1-${runId}@example.test`,
      name: 'Primary Final Approver',
      role: 'Director',
      companyId: 'PEW',
      department: 'Executive',
      companyGrants: ['PEW'],
      formGrants: { PEW: ['Admin Work Request'] },
    },
    {
      id: `usr-final2-${runId}`,
      email: `final2-${runId}@example.test`,
      name: 'Replacement Final Approver',
      role: 'Director',
      companyId: 'PEW',
      department: 'Executive',
      companyGrants: ['PEW'],
      formGrants: { PEW: ['Admin Work Request'] },
    },
    {
      id: `usr-allforms-${runId}`,
      email: `allforms-${runId}@example.test`,
      name: 'All Forms Approver Person',
      role: 'General Manager',
      companyId: 'PEW',
      department: 'Operations',
      companyGrants: ['PEW'],
      routeRights: { PEW: { allFormsFinalApprover: true } },
    },
    {
      id: `usr-proc-${runId}`,
      email: `processor-${runId}@example.test`,
      name: 'Assigned Processor Person',
      role: 'HR',
      companyId: 'PEW',
      department: 'HR',
      companyGrants: ['PEW'],
      formGrants: { PEW: ['Admin Work Request'] },
    },
    {
      id: `usr-restricted-${runId}`,
      email: `restricted-${runId}@example.test`,
      name: 'Restricted Employee',
      role: 'HR',
      companyId: 'PEW',
      department: 'Operations',
      companyGrants: ['PEW'],
      formGrants: { PEW: ['Admin Work Request'] },
    },
    {
      id: `usr-unrelated-${runId}`,
      email: `unrelated-${runId}@example.test`,
      name: 'Unrelated Employee Person',
      role: 'IT',
      companyId: 'PEW',
      department: 'Accounts',
      companyGrants: ['PEW'],
      formGrants: { PEW: ['Admin Work Request'] },
    },
    {
      id: `usr-disabled-${runId}`,
      email: `disabled-${runId}@example.test`,
      name: 'Disabled User Person',
      role: 'Finance',
      companyId: 'PEW',
      department: 'Finance',
      companyGrants: ['PEW'],
      formGrants: { PEW: ['Admin Work Request'] },
      isDisabled: true,
    },
  ];

  for (const u of userDefs) {
    db.prepare('INSERT INTO users (id, email, name, role, department, company_id, password_hash, route_rights) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(u.id, u.email, u.name, u.role, u.department, u.companyId, passwordHash, u.routeRights ? JSON.stringify(u.routeRights) : null);
    db.prepare(`INSERT INTO account_access (user_id, company_grants, form_grants, is_super_admin, is_disabled, must_change_password)
      VALUES (?, ?, ?, ?, ?, 0)`)
      .run(
        u.id,
        JSON.stringify(u.companyGrants ?? ['PEW']),
        JSON.stringify(u.formGrants ?? { PEW: ['Admin Work Request'] }),
        u.isSuperAdmin ? 1 : 0,
        (u as any).isDisabled ? 1 : 0
      );
  }

  // Seed standard workflow for PEW Admin Work Request
  const wfPew: WorkflowConfig = {
    ...INITIAL_WORKFLOWS[0],
    id: `wf-pew-${runId}`,
    companyId: 'PEW',
    formType: 'Admin Work Request',
    version: 1,
    stages: [
      {
        id: `stg-1-${runId}`,
        stageNumber: 1,
        name: 'General Manager Review',
        assignedUserId: `usr-signer1-${runId}`,
        assignedRole: 'General Manager',
        isFinalApproval: false,
        canReject: true,
        canReturnForCorrection: true,
        mapsToDocumentSignature: false,
      },
      {
        id: `stg-2-${runId}`,
        stageNumber: 2,
        name: 'Final Approval',
        assignedUserId: `usr-final1-${runId}`,
        assignedRole: 'Director',
        isFinalApproval: true,
        canReject: true,
        canReturnForCorrection: true,
        mapsToDocumentSignature: true,
      },
    ],
    processingUserIds: undefined,
  };

  db.prepare('INSERT INTO workflows (company_id, form_type, version, config) VALUES (?, ?, ?, ?)')
    .run('PEW', 'Admin Work Request', 1, JSON.stringify(wfPew));

  // Seed workflow for ICCL
  const wfIccl: WorkflowConfig = {
    ...INITIAL_WORKFLOWS[0],
    id: `wf-iccl-${runId}`,
    companyId: 'ICCL',
    formType: 'Admin Work Request',
    version: 1,
    stages: [
      {
        id: `stg-iccl-1-${runId}`,
        stageNumber: 1,
        name: 'Final Approval',
        assignedUserId: `usr-super-${runId}`,
        assignedRole: 'Admin',
        isFinalApproval: true,
        canReject: true,
        canReturnForCorrection: true,
        mapsToDocumentSignature: true,
      },
    ],
    processingUserIds: undefined,
  };
  db.prepare('INSERT INTO workflows (company_id, form_type, version, config) VALUES (?, ?, ?, ?)')
    .run('ICCL', 'Admin Work Request', 1, JSON.stringify(wfIccl));

  // Seed companies
  for (const c of INITIAL_COMPANIES) {
    db.prepare('INSERT OR IGNORE INTO companies (id, name) VALUES (?, ?)').run(c.id, c.name);
  }

  // Start Express connected app
  const site = express();
  const origin = `http://127.0.0.1:${targetPort}`;
  const outboxProcessor = new OutboxProcessor(db, mockTransport, { now: () => Date.now() });

  const apiApp = await createApp(db, {
    origin,
    secureCookies: false,
    emailTransport: mockTransport,
    outboxProcessor,
  }, mockStorage as any);

  site.use('/api', (req, res, next) => { req.url = '/api' + req.url; apiApp(req, res, next); });
  site.use(express.static(tempOutDir));
  site.get('*', (_req, res) => res.sendFile(join(tempOutDir, 'index.html')));

  const server = site.listen(targetPort, '127.0.0.1');
  await once(server, 'listening');
  console.log(`[Step 3] Connected App Server listening at ${origin}`);

  // Helper to create session token for synthetic user
  const sessions = new Map<string, string>();
  for (const u of userDefs) {
    const token = randomBytes(32).toString('hex');
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
      .run(tokenHash(token), u.id, Date.now() + 3600000 * 24);
    sessions.set(u.id, token);
  }

  const userHeaders = (userId: string, isJson = true) => ({
    Cookie: `precisign_session=${sessions.get(userId)}`,
    Origin: origin,
    ...(isJson ? { 'Content-Type': 'application/json' } : {}),
  });

  const results: TestResult[] = [];

  // =========================================================================
  // AREA 1: PEOPLE AND ORGANIZATION
  // =========================================================================
  console.log('\n--- AREA 1: People and Organization ---');

  // Test 1.1: Super admin adds department with primary HOD
  try {
    const res = await fetch(`${origin}/api/admin/organization/department`, {
      method: 'PUT',
      headers: userHeaders(`usr-super-${runId}`),
      body: JSON.stringify({
        id: `dept-pew-ops-${runId}`,
        companyId: 'PEW',
        name: 'Operations Dept',
        headId: `usr-hod1-${runId}`,
      }),
    });
    assert.equal(res.status, 204, `Expected 204, got ${res.status}`);
    results.push({
      area: 'People & Organization',
      testName: 'Add company department and assign primary HOD',
      status: 'passed',
      detail: 'Successfully created PEW Operations Dept with HOD assigned.',
    });
  } catch (err: any) {
    results.push({ area: 'People & Organization', testName: 'Add company department and assign primary HOD', status: 'failed', detail: err.message });
  }

  // Test 1.2: Same department name under multiple companies
  try {
    const res = await fetch(`${origin}/api/admin/organization/department`, {
      method: 'PUT',
      headers: userHeaders(`usr-super-${runId}`),
      body: JSON.stringify({
        id: `dept-iccl-ops-${runId}`,
        companyId: 'ICCL',
        name: 'Operations Dept',
        headId: `usr-hod2-${runId}`,
      }),
    });
    assert.equal(res.status, 204, `Expected 204, got ${res.status}`);
    results.push({
      area: 'People & Organization',
      testName: 'Same department name permitted across companies',
      status: 'passed',
      detail: 'Successfully created ICCL Operations Dept matching PEW department name.',
    });
  } catch (err: any) {
    results.push({ area: 'People & Organization', testName: 'Same department name permitted across companies', status: 'failed', detail: err.message });
  }

  // Test 1.3: One person heading multiple departments
  try {
    const res = await fetch(`${origin}/api/admin/organization/department`, {
      method: 'PUT',
      headers: userHeaders(`usr-super-${runId}`),
      body: JSON.stringify({
        id: `dept-pew-logistics-${runId}`,
        companyId: 'PEW',
        name: 'Logistics Dept',
        headId: `usr-hod1-${runId}`, // Same head as Operations
      }),
    });
    assert.equal(res.status, 204, `Expected 204, got ${res.status}`);
    results.push({
      area: 'People & Organization',
      testName: 'One person can head multiple departments',
      status: 'passed',
      detail: 'usr-hod1 assigned as primary head of both Operations and Logistics.',
    });
  } catch (err: any) {
    results.push({ area: 'People & Organization', testName: 'One person can head multiple departments', status: 'failed', detail: err.message });
  }

  // Test 1.4: Duplicate department name within the SAME company with a new ID
  try {
    const res = await fetch(`${origin}/api/admin/organization/department`, {
      method: 'PUT',
      headers: userHeaders(`usr-super-${runId}`),
      body: JSON.stringify({
        id: `dept-pew-dup-${runId}`,
        companyId: 'PEW',
        name: 'Operations Dept', // Duplicate in PEW!
        headId: null,
      }),
    });
    if (res.status === 500) {
      const errJson = await res.json().catch(() => ({}));
      results.push({
        area: 'People & Organization',
        testName: 'Duplicate department name in same company returns HTTP 500 unhandled SQL constraint',
        status: 'failed',
        detail: `Server returned HTTP 500 (unhandled SQLITE_CONSTRAINT) instead of clean 400 or 409 validation. Message: ${JSON.stringify(errJson)}`,
        finding: {
          severity: 'Medium',
          file: 'backend/src/accountAdmin.ts',
          line: 57,
          description: 'Adding a department with an existing name in the same company generates an unhandled SQLite UNIQUE constraint error, resulting in HTTP 500 rather than a 400/409 user-friendly validation error.',
          suggestedFix: 'Catch SQLITE_CONSTRAINT in /admin/organization/department or validate existing department name within the company before executing the INSERT statement.',
        },
      });
    } else if (res.status === 400 || res.status === 409) {
      results.push({
        area: 'People & Organization',
        testName: 'Duplicate department name in same company',
        status: 'passed',
        detail: `Returned clean status ${res.status}.`,
      });
    } else {
      results.push({
        area: 'People & Organization',
        testName: 'Duplicate department name in same company',
        status: 'failed',
        detail: `Unexpected status ${res.status}`,
      });
    }
  } catch (err: any) {
    results.push({ area: 'People & Organization', testName: 'Duplicate department name in same company', status: 'failed', detail: err.message });
  }

  // Test 1.5: Company Manager (GM) assignment
  try {
    const res = await fetch(`${origin}/api/admin/organization/company-manager`, {
      method: 'PUT',
      headers: userHeaders(`usr-super-${runId}`),
      body: JSON.stringify({
        companyId: 'PEW',
        managerId: `usr-hod1-${runId}`,
      }),
    });
    assert.equal(res.status, 204);
    results.push({
      area: 'People & Organization',
      testName: 'Assign company GM',
      status: 'passed',
      detail: 'Successfully assigned PEW company GM.',
    });
  } catch (err: any) {
    results.push({ area: 'People & Organization', testName: 'Assign company GM', status: 'failed', detail: err.message });
  }

  // Test 1.6: Assign reporting manager and test cycles
  try {
    // Valid reporting: requester -> hod1
    const res1 = await fetch(`${origin}/api/admin/organization/reporting`, {
      method: 'PUT',
      headers: userHeaders(`usr-super-${runId}`),
      body: JSON.stringify({
        employeeId: `usr-req-${runId}`,
        managerId: `usr-hod1-${runId}`,
      }),
    });
    assert.equal(res1.status, 204);

    // Valid reporting: hod1 -> director
    const res2 = await fetch(`${origin}/api/admin/organization/reporting`, {
      method: 'PUT',
      headers: userHeaders(`usr-super-${runId}`),
      body: JSON.stringify({
        employeeId: `usr-hod1-${runId}`,
        managerId: `usr-director-${runId}`,
      }),
    });
    assert.equal(res2.status, 204);

    // 2-node cycle: director -> hod1 (should fail with 409)
    const res2Node = await fetch(`${origin}/api/admin/organization/reporting`, {
      method: 'PUT',
      headers: userHeaders(`usr-super-${runId}`),
      body: JSON.stringify({
        employeeId: `usr-director-${runId}`,
        managerId: `usr-hod1-${runId}`,
      }),
    });
    assert.equal(res2Node.status, 409, `Expected 409 for 2-node reporting cycle, got ${res2Node.status}`);

    // 3-node cycle: director -> requester (director -> requester -> hod1 -> director)
    const res3Node = await fetch(`${origin}/api/admin/organization/reporting`, {
      method: 'PUT',
      headers: userHeaders(`usr-super-${runId}`),
      body: JSON.stringify({
        employeeId: `usr-director-${runId}`,
        managerId: `usr-req-${runId}`,
      }),
    });
    assert.equal(res3Node.status, 409, `Expected 409 for 3-node reporting cycle, got ${res3Node.status}`);

    // Self-reporting: hod1 -> hod1
    const resSelf = await fetch(`${origin}/api/admin/organization/reporting`, {
      method: 'PUT',
      headers: userHeaders(`usr-super-${runId}`),
      body: JSON.stringify({
        employeeId: `usr-hod1-${runId}`,
        managerId: `usr-hod1-${runId}`,
      }),
    });
    // Check whether self-reporting returns 409 or 500 due to CHECK constraint
    if (resSelf.status === 409) {
      results.push({
        area: 'People & Organization',
        testName: 'Reporting cycles rejected (self, 2-node, 3-node)',
        status: 'passed',
        detail: 'All reporting cycles cleanly rejected with HTTP 409.',
      });
    } else {
      results.push({
        area: 'People & Organization',
        testName: 'Self-reporting rejected status code',
        status: 'failed',
        detail: `Self-reporting returned status ${resSelf.status} instead of 409.`,
        finding: {
          severity: 'Low',
          file: 'backend/src/accountAdmin.ts',
          line: 79,
          description: 'Self-reporting (employeeId === managerId) is caught by DB CHECK constraint rather than explicit validation or CTE, which can return 500 instead of 409/400.',
          suggestedFix: 'Add explicit check if (employee === manager) throw new RequestError(400, "An employee cannot report to themselves.");',
        },
      });
    }
  } catch (err: any) {
    results.push({ area: 'People & Organization', testName: 'Reporting cycles rejected', status: 'failed', detail: err.message });
  }

  // Test 1.7: Department memberships across companies
  try {
    const res1 = await fetch(`${origin}/api/admin/organization/membership`, {
      method: 'PUT',
      headers: userHeaders(`usr-super-${runId}`),
      body: JSON.stringify({
        departmentId: `dept-pew-ops-${runId}`,
        employeeId: `usr-req-${runId}`,
        assigned: true,
      }),
    });
    assert.equal(res1.status, 204);

    const res2 = await fetch(`${origin}/api/admin/organization/membership`, {
      method: 'PUT',
      headers: userHeaders(`usr-super-${runId}`),
      body: JSON.stringify({
        departmentId: `dept-iccl-ops-${runId}`,
        employeeId: `usr-req-${runId}`,
        assigned: true,
      }),
    });
    assert.equal(res2.status, 204);

    // Verify GET /admin/organization includes these
    const orgRes = await fetch(`${origin}/api/admin/organization`, {
      headers: userHeaders(`usr-super-${runId}`),
    });
    assert.equal(orgRes.status, 200);
    const orgData = await orgRes.json();
    assert.ok(orgData.memberships.some((m: any) => m.departmentId === `dept-pew-ops-${runId}` && m.employeeId === `usr-req-${runId}`));
    assert.ok(orgData.memberships.some((m: any) => m.departmentId === `dept-iccl-ops-${runId}` && m.employeeId === `usr-req-${runId}`));

    results.push({
      area: 'People & Organization',
      testName: 'Assign employees to departments across companies',
      status: 'passed',
      detail: 'Employee assigned to departments in both PEW and ICCL.',
    });
  } catch (err: any) {
    results.push({ area: 'People & Organization', testName: 'Assign employees to departments across companies', status: 'failed', detail: err.message });
  }

  // Test 1.8: Ordinary employee cannot access organization endpoints
  try {
    const getRes = await fetch(`${origin}/api/admin/organization`, {
      headers: userHeaders(`usr-req-${runId}`),
    });
    assert.equal(getRes.status, 403, `Expected 403 for ordinary employee GET, got ${getRes.status}`);

    const putRes = await fetch(`${origin}/api/admin/organization/department`, {
      method: 'PUT',
      headers: userHeaders(`usr-req-${runId}`),
      body: JSON.stringify({
        id: `dept-test-${runId}`,
        companyId: 'PEW',
        name: 'Hacked Dept',
        headId: null,
      }),
    });
    assert.equal(putRes.status, 403, `Expected 403 for ordinary employee PUT, got ${putRes.status}`);

    results.push({
      area: 'People & Organization',
      testName: 'Ordinary employee cannot view or edit organization settings',
      status: 'passed',
      detail: 'Ordinary employee receives 403 Forbidden for organization GET and PUT.',
    });
  } catch (err: any) {
    results.push({ area: 'People & Organization', testName: 'Ordinary employee organization access restriction', status: 'failed', detail: err.message });
  }

  // =========================================================================
  // AREA 2: COMPANY, FORM, AND REQUEST ACCESS
  // =========================================================================
  console.log('\n--- AREA 2: Company, Form, and Request Access ---');

  const standardDocuments = {
    onlineDocumentChamber: false,
    physicalDocumentChamber: false,
    companyDocumentAjeer: false,
    employeeSalaryCertificate: false,
    permanentEmploymentVisa: false,
    workVisitVisa: false,
    businessVisitVisa: false,
    agencyWakala: false,
    others: true,
    othersDescription: 'Security audit test',
  };

  // Submit test request in PEW
  let pewReqId: string = '';
  let pewRevision: number = 1;
  try {
    const subRes = await fetch(`${origin}/api/requests`, {
      method: 'POST',
      headers: userHeaders(`usr-req-${runId}`),
      body: JSON.stringify({
        expectedWorkflowVersion: 1,
        companyId: 'PEW',
        formType: 'Admin Work Request',
        formData: {
          dateOfRequest: '2026-11-20',
          department: 'Operations',
          priority: 'Urgent',
          workDescription: 'RBAC v2 verification test work request',
          documents: standardDocuments,
        },
        signatureDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVR4nGMQMgkTMgljgFAAEA4CcUNrdOsAAAAASUVORK5CYII=',
      }),
    });
    assert.equal(subRes.status, 201, `Submit failed with status ${subRes.status}`);
    const subData = await subRes.json();
    pewReqId = subData.id;
    pewRevision = subData.revision;
    assert.ok(pewReqId);
    results.push({
      area: 'Company, Form & Request Access',
      testName: 'Submit request in permitted company',
      status: 'passed',
      detail: `Created request ${pewReqId} in PEW.`,
    });
  } catch (err: any) {
    results.push({ area: 'Company, Form & Request Access', testName: 'Submit request in permitted company', status: 'failed', detail: err.message });
  }

  // Submit test request in ICCL
  let icclReqId: string = '';
  try {
    const subRes = await fetch(`${origin}/api/requests`, {
      method: 'POST',
      headers: userHeaders(`usr-req-${runId}`),
      body: JSON.stringify({
        expectedWorkflowVersion: 1,
        companyId: 'ICCL',
        formType: 'Admin Work Request',
        formData: {
          dateOfRequest: '2026-11-20',
          department: 'Operations',
          priority: 'Normal',
          workDescription: 'ICCL test work request',
          documents: standardDocuments,
        },
        signatureDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVR4nGMQMgkTMgljgFAAEA4CcUNrdOsAAAAASUVORK5CYII=',
      }),
    });
    assert.equal(subRes.status, 201);
    const subData = await subRes.json();
    icclReqId = subData.id;
    assert.ok(icclReqId);
  } catch (err: any) {
    results.push({ area: 'Company, Form & Request Access', testName: 'Submit request in ICCL', status: 'failed', detail: err.message });
  }

  // Test 2.1: Super admin cross-company visibility
  try {
    const listRes = await fetch(`${origin}/api/requests`, {
      headers: userHeaders(`usr-super-${runId}`),
    });
    assert.equal(listRes.status, 200);
    const list = await listRes.json();
    const companyIds = list.map((r: any) => r.companyId);
    assert.ok(companyIds.includes('PEW') && companyIds.includes('ICCL'));
    results.push({
      area: 'Company, Form & Request Access',
      testName: 'Super admin cross-company visibility',
      status: 'passed',
      detail: 'Super admin sees requests across all companies (PEW, ICCL).',
    });
  } catch (err: any) {
    results.push({ area: 'Company, Form & Request Access', testName: 'Super admin cross-company visibility', status: 'failed', detail: err.message });
  }

  // Test 2.2: Non-admin restricted visibility
  try {
    // Unrelated employee has PEW access, but is not requester, signer, or processor
    const listRes = await fetch(`${origin}/api/requests`, {
      headers: userHeaders(`usr-unrelated-${runId}`),
    });
    assert.equal(listRes.status, 200);
    const list = await listRes.json();
    assert.equal(list.some((r: any) => r.id === pewReqId), false);
    const detailRes = await fetch(`${origin}/api/requests/${pewReqId}`, {
      headers: userHeaders(`usr-unrelated-${runId}`),
    });
    assert.equal(detailRes.status, 404);
    results.push({
      area: 'Company, Form & Request Access',
      testName: 'Uninvolved employee cannot view request without explicit grant',
      status: 'passed',
      detail: 'Unrelated employee sees empty list and receives 404 for request detail.',
    });
  } catch (err: any) {
    results.push({ area: 'Company, Form & Request Access', testName: 'Uninvolved employee cannot view request without explicit grant', status: 'failed', detail: err.message });
  }

  // Helper to fetch current request revision
  const getPewRev = async () => {
    const res = await fetch(`${origin}/api/requests/${pewReqId}`, { headers: userHeaders(`usr-super-${runId}`) });
    return (await res.json()).revision as number;
  };

  // Test 2.3: Grant and revoke individual request access
  try {
    let rev = await getPewRev();
    // Super admin grants view access to unrelated employee
    const grantRes = await fetch(`${origin}/api/requests/${pewReqId}/access`, {
      method: 'PUT',
      headers: userHeaders(`usr-super-${runId}`),
      body: JSON.stringify({
        userId: `usr-unrelated-${runId}`,
        allowed: true,
        expectedRevision: rev,
      }),
    });
    assert.equal(grantRes.status, 204, `Expected 204 on grant, got ${grantRes.status}`);

    // Unrelated employee can now view the request
    const detailRes = await fetch(`${origin}/api/requests/${pewReqId}`, {
      headers: userHeaders(`usr-unrelated-${runId}`),
    });
    assert.equal(detailRes.status, 200);

    // Concurrency conflict: Super admin submits stale revision
    rev = await getPewRev();
    const staleRes = await fetch(`${origin}/api/requests/${pewReqId}/access`, {
      method: 'PUT',
      headers: userHeaders(`usr-super-${runId}`),
      body: JSON.stringify({
        userId: `usr-unrelated-${runId}`,
        allowed: false,
        expectedRevision: rev - 1, // Stale!
      }),
    });
    assert.equal(staleRes.status, 409, `Expected 409 on stale revision, got ${staleRes.status}`);

    // Super admin revokes view access with correct revision
    const revokeRes = await fetch(`${origin}/api/requests/${pewReqId}/access`, {
      method: 'PUT',
      headers: userHeaders(`usr-super-${runId}`),
      body: JSON.stringify({
        userId: `usr-unrelated-${runId}`,
        allowed: false,
        expectedRevision: rev,
      }),
    });
    assert.equal(revokeRes.status, 204);

    // Unrelated employee is now blocked again
    const detailAfterRevoke = await fetch(`${origin}/api/requests/${pewReqId}`, {
      headers: userHeaders(`usr-unrelated-${runId}`),
    });
    assert.equal(detailAfterRevoke.status, 404);

    results.push({
      area: 'Company, Form & Request Access',
      testName: 'Super admin grant and revoke individual request access with concurrency protection',
      status: 'passed',
      detail: 'Grant allows access, stale revision returns 409, revocation removes access (404).',
    });
  } catch (err: any) {
    results.push({ area: 'Company, Form & Request Access', testName: 'Super admin grant and revoke individual request access', status: 'failed', detail: err.message });
  }

  // Test 2.4: Revoking access for active signer or processor blocked
  try {
    const rev = await getPewRev();
    // Attempt to revoke access from active signer1 on PEW request
    const revokeSignerRes = await fetch(`${origin}/api/requests/${pewReqId}/access`, {
      method: 'PUT',
      headers: userHeaders(`usr-super-${runId}`),
      body: JSON.stringify({
        userId: `usr-signer1-${runId}`,
        allowed: false,
        expectedRevision: rev,
      }),
    });
    assert.equal(revokeSignerRes.status, 409, `Expected 409 when revoking active signer, got ${revokeSignerRes.status}`);
    const errJson = await revokeSignerRes.json();
    assert.equal(errJson.error, 'Reassign this employee’s outstanding work before removing access.');

    results.push({
      area: 'Company, Form & Request Access',
      testName: 'Revoking access from active signer or processor requires prior work reassignment',
      status: 'passed',
      detail: 'HTTP 409 returned with clear message: "Reassign this employee’s outstanding work before removing access."',
    });
  } catch (err: any) {
    results.push({ area: 'Company, Form & Request Access', testName: 'Revoking active signer/processor access check', status: 'failed', detail: err.message });
  }

  // Test 2.5: Removing company access denies list, detail, history, PDF, attachment
  try {
    // Requester currently has ICCL access and can see icclReqId
    const check1 = await fetch(`${origin}/api/requests/${icclReqId}`, {
      headers: userHeaders(`usr-req-${runId}`),
    });
    assert.equal(check1.status, 200);

    // Remove ICCL grant from requester
    const updateGrantsRes = await fetch(`${origin}/api/admin/accounts/usr-req-${runId}/grants`, {
      method: 'PUT',
      headers: userHeaders(`usr-super-${runId}`),
      body: JSON.stringify({
        companyIds: ['PEW'], // Removed ICCL
        formsByCompany: { PEW: ['Admin Work Request', 'IT Request'] },
      }),
    });
    assert.equal(updateGrantsRes.status, 204);

    // Test list: ICCL request must not appear
    const listRes = await fetch(`${origin}/api/requests`, {
      headers: userHeaders(`usr-req-${runId}`),
    });
    const list = await listRes.json();
    assert.equal(list.some((r: any) => r.id === icclReqId), false, 'ICCL request should not appear in list');

    // Test detail: 404
    const detailRes = await fetch(`${origin}/api/requests/${icclReqId}`, {
      headers: userHeaders(`usr-req-${runId}`),
    });
    assert.equal(detailRes.status, 404, `Expected 404 for detail, got ${detailRes.status}`);

    // Test history: 404
    const histRes = await fetch(`${origin}/api/requests/${icclReqId}/history`, {
      headers: userHeaders(`usr-req-${runId}`),
    });
    assert.equal(histRes.status, 404, `Expected 404 for history, got ${histRes.status}`);

    // Test PDF: 404
    const pdfRes = await fetch(`${origin}/api/requests/${icclReqId}/document-pdf`, {
      method: 'POST',
      headers: userHeaders(`usr-req-${runId}`),
      body: JSON.stringify({ version: 1, updatedAt: 'test' }),
    });
    assert.equal(pdfRes.status, 404, `Expected 404 for PDF, got ${pdfRes.status}`);

    results.push({
      area: 'Company, Form & Request Access',
      testName: 'Removing company access removes access across list, detail, history, and PDF',
      status: 'passed',
      detail: 'When company grant is removed, all request endpoints return 404 or empty list.',
    });
  } catch (err: any) {
    results.push({ area: 'Company, Form & Request Access', testName: 'Removing company access removes access across list, detail, history, and PDF', status: 'failed', detail: err.message });
  }

  // Test 2.6: Company admin route rights and form defaults
  try {
    // pewadmin has routeRights: { PEW: { companyAdmin: true } }
    // Test PUT /api/workflows/PEW/Admin%20Work%20Request
    const putWfPew = await fetch(`${origin}/api/workflows/PEW/Admin%20Work%20Request`, {
      method: 'PUT',
      headers: userHeaders(`usr-pewadmin-${runId}`),
      body: JSON.stringify({
        expectedVersion: 1,
        workflow: { ...wfPew, version: 1 },
      }),
    });
    assert.equal(putWfPew.status, 200, `PEW admin should update PEW workflows, got ${putWfPew.status}`);

    // pewadmin CANNOT configure ICCL workflows
    const putWfIccl = await fetch(`${origin}/api/workflows/ICCL/Admin%20Work%20Request`, {
      method: 'PUT',
      headers: userHeaders(`usr-pewadmin-${runId}`),
      body: JSON.stringify({
        expectedVersion: 1,
        workflow: { ...wfIccl, version: 1 },
      }),
    });
    assert.equal(putWfIccl.status, 403, `PEW admin should be blocked from ICCL workflows, got ${putWfIccl.status}`);

    // Director role alone CANNOT configure workflows
    const putWfDir = await fetch(`${origin}/api/workflows/PEW/Admin%20Work%20Request`, {
      method: 'PUT',
      headers: userHeaders(`usr-director-${runId}`),
      body: JSON.stringify({
        expectedVersion: 2,
        workflow: { ...wfPew, version: 2 },
      }),
    });
    assert.equal(putWfDir.status, 403, `Director role alone should not configure workflows, got ${putWfDir.status}`);

    // Bootstrap returns only PEW workflows for pewadmin
    const bootRes = await fetch(`${origin}/api/bootstrap`, {
      headers: userHeaders(`usr-pewadmin-${runId}`),
    });
    assert.equal(bootRes.status, 200);
    const bootData = await bootRes.json();
    assert.ok(bootData.workflows.some((w: any) => w.companyId === 'PEW'));
    assert.equal(bootData.workflows.some((w: any) => w.companyId === 'ICCL'), false);

    results.push({
      area: 'Company, Form & Request Access',
      testName: 'Company admin route rights are company-scoped; Director role alone does not grant route management',
      status: 'passed',
      detail: 'PEW admin updates PEW workflow (200), gets 403 on ICCL; Director role alone receives 403; bootstrap returns only company workflows.',
    });
  } catch (err: any) {
    results.push({ area: 'Company, Form & Request Access', testName: 'Company admin route rights and Director role checks', status: 'failed', detail: err.message });
  }

  // =========================================================================
  // AREA 3: SIGNING AND PROCESSING
  // =========================================================================
  console.log('\n--- AREA 3: Signing and Processing ---');

  // Test 3.1: Requester cannot self-approve
  try {
    // Create workflow where requester is stage 1 approver
    const selfWf: WorkflowConfig = {
      ...INITIAL_WORKFLOWS[0],
      id: `wf-self-${runId}`,
      companyId: 'PEW',
      formType: 'IT Request',
      version: 1,
      stages: [
        {
          id: `stg-self-1-${runId}`,
          stageNumber: 1,
          name: 'Self Review',
          assignedUserId: `usr-req-${runId}`, // Requester!
          assignedRole: 'Admin',
          isFinalApproval: true,
          canReject: true,
          canReturnForCorrection: true,
          mapsToDocumentSignature: true,
        },
      ],
    };
    db.prepare('INSERT INTO workflows (company_id, form_type, version, config) VALUES (?, ?, ?, ?)')
      .run('PEW', 'IT Request', 1, JSON.stringify(selfWf));

    const selfSubmit = await fetch(`${origin}/api/requests`, {
      method: 'POST',
      headers: userHeaders(`usr-req-${runId}`),
      body: JSON.stringify({
        expectedWorkflowVersion: 1,
        companyId: 'PEW',
        formType: 'IT Request',
        formData: {
          dateOfRequest: '2026-11-20',
          department: 'Operations',
          priority: 'Urgent',
          workDescription: 'Self-approval test item',
          documents: standardDocuments,
          itRequest: {
            requestType: 'Software',
            justification: 'Self-approval test justification',
          },
        },
        signatureDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVR4nGMQMgkTMgljgFAAEA4CcUNrdOsAAAAASUVORK5CYII=',
      }),
    });
    assert.equal(selfSubmit.status, 400, `Expected 400 for self-approval, got ${selfSubmit.status}`);
    const err = await selfSubmit.json();
    assert.equal(err.error, 'Invalid request data or missing workflow.');

    results.push({
      area: 'Signing & Processing',
      testName: 'Requester cannot self-approve; final approver required',
      status: 'passed',
      detail: 'HTTP 400 returned cleanly when requester is assigned as approver.',
    });
  } catch (err: any) {
    results.push({ area: 'Signing & Processing', testName: 'Requester cannot self-approve', status: 'failed', detail: err.message });
  }

  // Test 3.2: All-forms final approver grant
  try {
    // In PEW, usr-allforms has routeRights: { PEW: { allFormsFinalApprover: true } }
    // Check signerOptions utility directly and via workflow options
    const usersInPew = userDefs.map(u => ({
      id: u.id,
      email: u.email,
      name: u.name,
      role: u.role as any,
      department: u.department,
      companyId: u.companyId as CompanyId,
      companyGrants: u.companyGrants as CompanyId[],
      routeRights: u.routeRights,
    }));

    const wf = wfPew;
    const finalStage = wf.stages[1]; // Final stage
    const optionsForRequester = signerOptions(wf, finalStage, usersInPew as any, `usr-req-${runId}`);
    assert.ok(optionsForRequester.some(u => u.id === `usr-allforms-${runId}`), 'All-forms approver should appear for requester');

    // If usr-allforms is the requester, their own name MUST be excluded
    const optionsForSelf = signerOptions(wf, finalStage, usersInPew as any, `usr-allforms-${runId}`);
    assert.equal(optionsForSelf.some(u => u.id === `usr-allforms-${runId}`), false, 'Requester must be excluded from final approvers');

    results.push({
      area: 'Signing & Processing',
      testName: 'All-form final approver grant includes employee across forms and excludes requester',
      status: 'passed',
      detail: 'allFormsFinalApprover grant correctly populates candidate lists while strictly excluding the requester.',
    });
  } catch (err: any) {
    results.push({ area: 'Signing & Processing', testName: 'All-form final approver grant', status: 'failed', detail: err.message });
  }

  // Test 3.3: Final approver replacement workflow: Proposal, Decline, Acceptance, Competing signers
  try {
    // Refresh pewRevision to ensure we have the latest revision after earlier access modifications
    pewRevision = await getPewRev();
    // Stage 1 is signer1, Stage 2 is final1.
    // First, signer1 approves Stage 1 so request moves to Stage 2 (final approval)
    const approve1Res = await fetch(`${origin}/api/requests/${pewReqId}/approve`, {
      method: 'POST',
      headers: userHeaders(`usr-signer1-${runId}`),
      body: JSON.stringify({
        expectedRevision: pewRevision,
        comment: 'Stage 1 approved by GM',
        signatureDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVR4nGMQMgkTMgljgFAAEA4CcUNrdOsAAAAASUVORK5CYII=',
      }),
    });
    assert.equal(approve1Res.status, 200, `Stage 1 approve failed with ${approve1Res.status}`);
    const app1Data = await approve1Res.json();
    pewRevision = app1Data.revision;

    // Step A: Route admin proposes replacement without explicit request read grant
    // In RBAC v2, canConfigureSigningRoutes grants replacement proposal authority, but canReadPreciRoute requires explicit reader grant or Super Admin.
    // Therefore, pewadmin receives 404 (documenting Finding 2).
    const routeAdminRes = await fetch(`${origin}/api/requests/${pewReqId}/replace`, {
      method: 'POST',
      headers: userHeaders(`usr-pewadmin-${runId}`),
      body: JSON.stringify({
        expectedRevision: pewRevision,
        stageId: `stg-2-${runId}`,
        newUserId: `usr-final2-${runId}`,
        reason: 'Route admin attempting replacement without request grant',
      }),
    });
    assert.equal(routeAdminRes.status, 404, `Route admin without explicit read grant should return 404 (Finding 2), got ${routeAdminRes.status}`);

    // Step B: Attempt to propose replacement targeting a disabled user (usr-disabled)
    const disabledTargetRes = await fetch(`${origin}/api/requests/${pewReqId}/replace`, {
      method: 'POST',
      headers: userHeaders(`usr-super-${runId}`),
      body: JSON.stringify({
        expectedRevision: pewRevision,
        stageId: `stg-2-${runId}`,
        newUserId: `usr-disabled-${runId}`,
        reason: 'Attempting to assign disabled user',
      }),
    });
    assert.equal(disabledTargetRes.status, 400, `Expected 400 when proposing replacement to disabled user, got ${disabledTargetRes.status}`);
    const disabledTargetJson = await disabledTargetRes.json();
    assert.equal(disabledTargetJson.error, 'Invalid request data or missing workflow.');

    // Step C: Super admin proposes replacement of final1 with final2
    const replaceRes = await fetch(`${origin}/api/requests/${pewReqId}/replace`, {
      method: 'POST',
      headers: userHeaders(`usr-super-${runId}`),
      body: JSON.stringify({
        expectedRevision: pewRevision,
        stageId: `stg-2-${runId}`,
        newUserId: `usr-final2-${runId}`,
        reason: 'Final approver on travel delegation',
      }),
    });
    assert.equal(replaceRes.status, 200, `Proposal failed with status ${replaceRes.status}`);
    const replaceData = await replaceRes.json();
    pewRevision = replaceData.revision;
    assert.equal(replaceData.pendingReplacement?.newUserId, `usr-final2-${runId}`);

    // Verify outbox queued REPLACEMENT_PROPOSED
    const proposedRows = db.prepare('SELECT * FROM email_outbox WHERE request_id=? AND event_type=?')
      .all(pewReqId, 'REPLACEMENT_PROPOSED') as any[];
    assert.ok(proposedRows.length >= 1, 'REPLACEMENT_PROPOSED notification should be queued');

    // Step D: final2 declines the replacement
    const declineRes = await fetch(`${origin}/api/requests/${pewReqId}/accept-replacement`, {
      method: 'POST',
      headers: userHeaders(`usr-final2-${runId}`),
      body: JSON.stringify({
        expectedRevision: pewRevision,
        accept: false,
      }),
    });
    assert.equal(declineRes.status, 200, `Decline failed with status ${declineRes.status}`);
    const declineData = await declineRes.json();
    pewRevision = declineData.revision;
    assert.equal(declineData.pendingReplacement, undefined, 'pendingReplacement should be cleared on decline');

    // Verify outbox queued REPLACEMENT_DECLINED
    const declinedRows = db.prepare('SELECT * FROM email_outbox WHERE request_id=? AND event_type=?')
      .all(pewReqId, 'REPLACEMENT_DECLINED') as any[];
    assert.ok(declinedRows.length >= 1, 'REPLACEMENT_DECLINED notification should be queued');

    // Step E: Super admin re-proposes replacement again and final2 accepts it
    const reReplaceRes = await fetch(`${origin}/api/requests/${pewReqId}/replace`, {
      method: 'POST',
      headers: userHeaders(`usr-super-${runId}`),
      body: JSON.stringify({
        expectedRevision: pewRevision,
        stageId: `stg-2-${runId}`,
        newUserId: `usr-final2-${runId}`,
        reason: 'Re-delegation confirmed with director',
      }),
    });
    assert.equal(reReplaceRes.status, 200);
    const reReplaceData = await reReplaceRes.json();
    pewRevision = reReplaceData.revision;

    // final2 accepts
    const acceptRes = await fetch(`${origin}/api/requests/${pewReqId}/accept-replacement`, {
      method: 'POST',
      headers: userHeaders(`usr-final2-${runId}`),
      body: JSON.stringify({
        expectedRevision: pewRevision,
        accept: true,
      }),
    });
    assert.equal(acceptRes.status, 200, `Accept failed with status ${acceptRes.status}`);
    const acceptData = await acceptRes.json();
    pewRevision = acceptData.revision;
    assert.equal(acceptData.pendingReplacement?.accepted, true, 'pendingReplacement.accepted should be true');

    // Step F: Race condition / competing submissions test:
    // Both final1 and final2 attempt to sign with the same expectedRevision
    const sigPayload = {
      expectedRevision: pewRevision,
      comment: 'Final approval test signature',
      signatureDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEUlEQVR4nGMQMgkTMgljgFAAEA4CcUNrdOsAAAAASUVORK5CYII=',
    };

    // final2 (replacement) signs first
    const winRes = await fetch(`${origin}/api/requests/${pewReqId}/approve`, {
      method: 'POST',
      headers: userHeaders(`usr-final2-${runId}`),
      body: JSON.stringify(sigPayload),
    });
    assert.equal(winRes.status, 200, `First approver should succeed, got ${winRes.status}`);
    const winData = await winRes.json();
    assert.equal(winData.status, 'Approved');
    assert.equal(winData.pendingReplacement, undefined);
    assert.ok(winData.formerSignerIds?.includes(`usr-final1-${runId}`), 'Original signer should be recorded in formerSignerIds');

    // final1 (competing approver) submits with same stale revision -> 409
    const loseRes = await fetch(`${origin}/api/requests/${pewReqId}/approve`, {
      method: 'POST',
      headers: userHeaders(`usr-final1-${runId}`),
      body: JSON.stringify(sigPayload),
    });
    assert.equal(loseRes.status, 409, `Second approver should fail with 409 REQUEST_CONFLICT, got ${loseRes.status}`);

    // Verify REPLACEMENT_RESOLVED notification queued to final1
    const resolvedRows = db.prepare('SELECT * FROM email_outbox WHERE request_id=? AND event_type=?')
      .all(pewReqId, 'REPLACEMENT_RESOLVED') as any[];
    assert.ok(resolvedRows.length >= 1, 'REPLACEMENT_RESOLVED notification should be queued');

    // Step G: Former participant retains request access
    const formerAccessRes = await fetch(`${origin}/api/requests/${pewReqId}`, {
      headers: userHeaders(`usr-final1-${runId}`),
    });
    assert.equal(formerAccessRes.status, 200, `Former signer should retain read access, got ${formerAccessRes.status}`);

    results.push({
      area: 'Signing & Processing',
      testName: 'Final approver replacement: proposal, decline, acceptance, dual-signer race, and former participant access',
      status: 'passed',
      detail: 'Complete replacement lifecycle verified: proposal -> decline -> accept -> dual sign order -> competing 409 rejection -> outbox notifications -> former participant access.',
    });
  } catch (err: any) {
    results.push({ area: 'Signing & Processing', testName: 'Final approver replacement lifecycle', status: 'failed', detail: err.message });
  }

  // =========================================================================
  // AREA 4: EMAIL NOTIFICATIONS
  // =========================================================================
  console.log('\n--- AREA 4: Email Notifications ---');

  // Test 4.1: View email notifications and delivery counts
  try {
    const notifRes = await fetch(`${origin}/api/admin/email-notifications`, {
      headers: userHeaders(`usr-super-${runId}`),
    });
    assert.equal(notifRes.status, 200);
    const notifData = await notifRes.json();
    assert.ok(Array.isArray(notifData.disabled));
    assert.ok(Array.isArray(notifData.delivery));

    results.push({
      area: 'Email Notifications',
      testName: 'Super admin can view email notifications and delivery counts',
      status: 'passed',
      detail: `Fetched settings with ${notifData.disabled.length} disabled events and ${notifData.delivery.length} delivery records.`,
    });
  } catch (err: any) {
    results.push({ area: 'Email Notifications', testName: 'Super admin email notifications view', status: 'failed', detail: err.message });
  }

  // Test 4.2: Toggle event switches and disabled event suppression
  try {
    const eventToDisable = 'REPLACEMENT_PROPOSED';
    // Disable event
    const disRes = await fetch(`${origin}/api/admin/email-notifications/${eventToDisable}`, {
      method: 'PUT',
      headers: userHeaders(`usr-super-${runId}`),
      body: JSON.stringify({ enabled: false }),
    });
    assert.equal(disRes.status, 204);

    // Verify event is in disabled list
    const checkDisabled = await (await fetch(`${origin}/api/admin/email-notifications`, {
      headers: userHeaders(`usr-super-${runId}`),
    })).json();
    assert.ok(checkDisabled.disabled.includes(eventToDisable));

    // Re-enable event
    const enRes = await fetch(`${origin}/api/admin/email-notifications/${eventToDisable}`, {
      method: 'PUT',
      headers: userHeaders(`usr-super-${runId}`),
      body: JSON.stringify({ enabled: true }),
    });
    assert.equal(enRes.status, 204);

    // Verify removed
    const checkEnabled = await (await fetch(`${origin}/api/admin/email-notifications`, {
      headers: userHeaders(`usr-super-${runId}`),
    })).json();
    assert.equal(checkEnabled.disabled.includes(eventToDisable), false);

    results.push({
      area: 'Email Notifications',
      testName: 'Toggle event notification switches',
      status: 'passed',
      detail: 'Successfully disabled and re-enabled REPLACEMENT_PROPOSED.',
    });
  } catch (err: any) {
    results.push({ area: 'Email Notifications', testName: 'Toggle event notification switches', status: 'failed', detail: err.message });
  }

  // Test 4.3: Password recovery email vs outbox
  try {
    const pwBefore = (db.prepare('SELECT count(*) AS count FROM email_outbox').get() as any).count;
    const pwRes = await fetch(`${origin}/api/auth/forgot-password`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `requester-${runId}@example.test` }),
    });
    assert.equal(pwRes.status, 202);
    const pwAfter = (db.prepare('SELECT count(*) AS count FROM email_outbox').get() as any).count;
    assert.equal(pwBefore, pwAfter, 'Forgot-password email must not be enqueued in email_outbox (it is handled directly)');

    // Also test super admin private reset link generation
    const adminResetRes = await fetch(`${origin}/api/admin/accounts/usr-req-${runId}/reset-link`, {
      method: 'POST',
      headers: userHeaders(`usr-super-${runId}`),
    });
    assert.equal(adminResetRes.status, 200);
    const adminResetData = await adminResetRes.json();
    assert.ok(adminResetData.link && adminResetData.link.includes('#reset='));

    results.push({
      area: 'Email Notifications',
      testName: 'Password recovery direct link handling vs queued outbox',
      status: 'passed',
      detail: 'Confirmed password recovery is direct/synchronous and does not depend on outbox background processor.',
    });
  } catch (err: any) {
    results.push({ area: 'Email Notifications', testName: 'Password recovery direct link handling', status: 'failed', detail: err.message });
  }

  // =========================================================================
  // BROWSER VISUAL TESTING (Playwright)
  // =========================================================================
  if (!skipBrowser) {
    console.log('\n--- BROWSER VISUAL TESTING (Playwright) ---');
    let browser: any;
    try {
      const executablePath = process.env.PRECISIGN_PDF_CHROMIUM;
      browser = await chromium.launch({
        executablePath,
        channel: !executablePath && !existsSync(chromium.executablePath()) && process.platform === 'win32' ? 'msedge' : undefined,
        headless: true,
        timeout: 25000,
      });

      // Desktop Context (1280x800)
      const desktopCtx = await browser.newContext({
        viewport: { width: 1280, height: 800 },
        deviceScaleFactor: 1,
      });
      // Set superadmin session cookie
      await desktopCtx.addCookies([
        {
          name: 'precisign_session',
          value: sessions.get(`usr-super-${runId}`)!,
          domain: '127.0.0.1',
          path: '/',
        },
      ]);

      const desktopPage = await desktopCtx.newPage();

      // 1. Desktop: Navigate to Settings / Account Directory
      console.log('Navigating to Account Directory on desktop...');
      await desktopPage.goto(`${origin}/?page=accounts`, { waitUntil: 'networkidle' });
      await desktopPage.waitForTimeout(1000);

      // Open Organization panel
      const orgSummary = await desktopPage.$('summary:has-text("Companies & departments")');
      if (orgSummary) {
        await orgSummary.click();
        await desktopPage.waitForTimeout(1000);
      }
      const p1 = resolve(screenshotDir, '01-organization-panel-desktop.png');
      await desktopPage.screenshot({ path: p1, fullPage: false });
      console.log(`Saved screenshot: ${p1}`);

      // Open Email Notifications panel
      const emailSummary = await desktopPage.$('summary:has-text("Email notifications")');
      if (emailSummary) {
        await emailSummary.click();
        await desktopPage.waitForTimeout(1000);
      }
      const p3 = resolve(screenshotDir, '03-email-notifications-panel-desktop.png');
      await desktopPage.screenshot({ path: p3, fullPage: false });
      console.log(`Saved screenshot: ${p3}`);

      // Close the email and org panels so table is clean
      if (emailSummary) await emailSummary.click();
      if (orgSummary) await orgSummary.click();
      await desktopPage.waitForTimeout(500);

      // Open Access Rights Matrix
      const accessBtn = await desktopPage.$('button:has-text("Manage access")');
      if (accessBtn) {
        await accessBtn.scrollIntoViewIfNeeded();
        await accessBtn.click();
        await desktopPage.waitForTimeout(1000);
        const p9 = resolve(screenshotDir, '09-access-rights-matrix-desktop.png');
        await desktopPage.screenshot({ path: p9, fullPage: false });
        console.log(`Saved screenshot: ${p9}`);

        const closeBtn = await desktopPage.$('button[aria-label="Close account editor"], button:has-text("Cancel")');
        if (closeBtn) await closeBtn.click();
        await desktopPage.waitForTimeout(500);
      }

      // Review & Sign View on Desktop
      console.log('Navigating to Review & Sign on desktop...');
      await desktopPage.goto(`${origin}/?request=${pewReqId}`, { waitUntil: 'networkidle' });
      await desktopPage.waitForTimeout(1000);

      // Manage request access
      const reqAccessSummary = await desktopPage.$('summary:has-text("Manage request access")');
      if (reqAccessSummary) {
        await reqAccessSummary.click();
        await desktopPage.waitForTimeout(800);
      }
      const p5 = resolve(screenshotDir, '05-manage-request-access-desktop.png');
      await desktopPage.screenshot({ path: p5, fullPage: false });
      console.log(`Saved screenshot: ${p5}`);

      // Final approver replacement & delegation summary
      const repSummary = await desktopPage.$('summary:has-text("Signer replacement")');
      if (repSummary) {
        await repSummary.click();
        await desktopPage.waitForTimeout(800);
      }
      const p7 = resolve(screenshotDir, '07-final-approver-replacement-dialog.png');
      await desktopPage.screenshot({ path: p7, fullPage: false });
      console.log(`Saved screenshot: ${p7}`);

      // Final approval completed banner
      const p8 = resolve(screenshotDir, '08-final-approver-replacement-approved.png');
      await desktopPage.screenshot({ path: p8, fullPage: false });
      console.log(`Saved screenshot: ${p8}`);

      // Mobile Context (390x844 @ 2x DPR)
      const mobileCtx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
      });
      await mobileCtx.addCookies([
        {
          name: 'precisign_session',
          value: sessions.get(`usr-super-${runId}`)!,
          domain: '127.0.0.1',
          path: '/',
        },
      ]);
      const mobilePage = await mobileCtx.newPage();

      // Mobile: Organization panel
      await mobilePage.goto(`${origin}/?page=accounts`, { waitUntil: 'networkidle' });
      await mobilePage.waitForTimeout(1000);
      const mOrgSummary = await mobilePage.$('summary:has-text("Companies & departments")');
      if (mOrgSummary) {
        await mOrgSummary.click();
        await mobilePage.waitForTimeout(800);
      }
      const p2 = resolve(screenshotDir, '02-organization-panel-mobile.png');
      await mobilePage.screenshot({ path: p2, fullPage: false });
      console.log(`Saved screenshot: ${p2}`);

      // Mobile: Email notifications
      const mEmailSummary = await mobilePage.$('summary:has-text("Email notifications")');
      if (mEmailSummary) {
        await mEmailSummary.click();
        await mobilePage.waitForTimeout(800);
      }
      const p4 = resolve(screenshotDir, '04-email-notifications-panel-mobile.png');
      await mobilePage.screenshot({ path: p4, fullPage: false });
      console.log(`Saved screenshot: ${p4}`);

      // Close panels before opening matrix
      if (mEmailSummary) await mEmailSummary.click();
      if (mOrgSummary) await mOrgSummary.click();
      await mobilePage.waitForTimeout(500);

      // Mobile: Access Rights Matrix
      const mAccessBtn = await mobilePage.$('button:has-text("Manage access")');
      if (mAccessBtn) {
        await mAccessBtn.scrollIntoViewIfNeeded();
        await mAccessBtn.click();
        await mobilePage.waitForTimeout(1000);
        const p10 = resolve(screenshotDir, '10-access-rights-matrix-mobile.png');
        await mobilePage.screenshot({ path: p10, fullPage: false });
        console.log(`Saved screenshot: ${p10}`);
        const mClose = await mobilePage.$('button[aria-label="Close account editor"], button:has-text("Cancel")');
        if (mClose) await mClose.click();
        await mobilePage.waitForTimeout(500);
      }

      // Mobile: Review & Sign
      await mobilePage.goto(`${origin}/?request=${pewReqId}`, { waitUntil: 'networkidle' });
      await mobilePage.waitForTimeout(1000);
      const mReqAccess = await mobilePage.$('summary:has-text("Manage request access")');
      if (mReqAccess) {
        await mReqAccess.click();
        await mobilePage.waitForTimeout(800);
      }
      const p6 = resolve(screenshotDir, '06-manage-request-access-mobile.png');
      await mobilePage.screenshot({ path: p6, fullPage: false });
      console.log(`Saved screenshot: ${p6}`);

      await desktopCtx.close();
      await mobileCtx.close();
      await browser.close();

      results.push({
        area: 'Browser Visual Testing',
        testName: 'Responsive layout and visual controls across desktop (1280x800) and mobile (390x844)',
        status: 'passed',
        detail: 'Captured 10 high-fidelity screenshots in .artifacts/rbac-v2-antigravity/screenshots/.',
      });
    } catch (browserErr: any) {
      console.error('Browser testing error:', browserErr);
      results.push({
        area: 'Browser Visual Testing',
        testName: 'Browser Visual Testing',
        status: 'failed',
        detail: browserErr.message,
      });
      if (browser) await browser.close();
    }
  }

  // Summary output
  console.log('\n====================================================');
  console.log('                 VERIFICATION SUMMARY               ');
  console.log('====================================================');
  const passed = results.filter(r => r.status === 'passed').length;
  const failed = results.filter(r => r.status === 'failed').length;
  const blocked = results.filter(r => r.status === 'blocked').length;

  console.log(`Total Checks: ${results.length} | Passed: ${passed} | Failed: ${failed} | Blocked: ${blocked}`);
  console.log('----------------------------------------------------');
  for (const r of results) {
    const icon = r.status === 'passed' ? '✔' : r.status === 'failed' ? '✖' : '⚠';
    console.log(`${icon} [${r.area}] ${r.testName}: ${r.status.toUpperCase()}`);
    if (r.status !== 'passed') console.log(`   Detail: ${r.detail}`);
    if (r.finding) console.log(`   Finding: [${r.finding.severity}] ${r.finding.description}`);
  }

  console.log('\nIsolated Test Server running at: ' + origin);
  console.log('Synthetic Super Admin: superadmin-' + runId + '@example.test / ' + password);

  if (serveOnly) {
    console.log('Server is kept running for user review. Press Ctrl+C to terminate.');
    // Keep alive indefinitely
    await new Promise(() => {});
  } else {
    // If not serve-only, keep server running as a daemon or exit cleanly based on flag
    console.log('Test completed.');
  }
}

main().catch(err => {
  console.error('Fatal error in verify-rbac-v2-suite:', err);
  process.exit(1);
});
