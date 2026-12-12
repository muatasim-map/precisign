import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { renderEmailContent, renderEmailSubject } from '../backend/src/email/emailTemplates';
import type { EmailEventType, EmailPayload } from '../backend/src/email/types';
import { example } from './src/content';

const virtualModule = 'virtual:precisign-sample-emails';
const logo = 'data:image/png;base64,' + readFileSync(new URL('./public/media/precisign-mark.png', import.meta.url)).toString('base64');

const submitter = { name: 'Maya Hassan', email: 'maya@example.test' };
const department = { name: 'Omar Nasser', email: 'omar@example.test' };
const approver = { name: 'Lina Rahman', email: 'lina@example.test' };
const payment = { name: 'Sara Malik', email: 'sara@example.test' };
const gro = { name: 'Yusuf Ali', email: 'yusuf@example.test' };
const signerSteps = [
  { stageName: 'Department Head Signature', assignedUserName: department.name },
  { stageName: 'Approver Signature', assignedUserName: approver.name },
];
const trail = [
  { name: submitter.name, roleTag: 'Submitter', action: 'Submitted', initial: 'M', avatarBg: '#dbeafe', avatarColor: '#1e40af', timestamp: '10 Dec 2026' },
  { name: department.name, roleTag: 'Signer 1', action: 'Signed', initial: 'O', avatarBg: '#e0e7ff', avatarColor: '#3730a3', timestamp: '10 Dec 2026' },
  { name: approver.name, roleTag: 'Final approver', action: 'Signed', initial: 'L', avatarBg: '#d1fae5', avatarColor: '#065f46', timestamp: '10 Dec 2026' },
];
const base = {
  companyId: example.company,
  companyName: 'Precision Engineering Works',
  formType: example.form,
  requestId: example.id,
  displayId: example.id,
  requesterName: submitter.name,
  portalUrl: '#sample-request',
};

function preview(event: EmailEventType, role: string, recipient: typeof submitter, extra?: Partial<EmailPayload>) {
  const details = event === 'PROCESSOR_HANDOFF' ? {} : {
    amountHighlight: { label: 'Payment amount', amount: '650.00', currency: 'SAR' },
    dynamicSummary: [
      { label: 'Company', value: base.companyName },
      { label: 'Form', value: base.formType },
      { label: 'Reference', value: example.id, isMonospace: true },
      { label: 'Requester', value: submitter.name },
      { label: 'Submission Date', value: '10 Dec 2026' },
      { label: 'Department', value: 'Operations' },
      { label: 'Priority', value: 'Medium', isPriorityPill: true },
      { label: 'Work', value: example.reason },
    ],
  };
  const payload: EmailPayload = { ...base, ...details, recipientName: recipient.name, recipientEmail: recipient.email, ...extra };
  const { html } = renderEmailContent(event, payload);
  const offlineHtml = html
    .replace(/<head>/, '<head><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">')
    .replace(/<link\b[^>]*>/g, '')
    .replace(/(<img\s+src=")[^"]*"/g, `$1${logo}"`)
    .replaceAll(' href="#sample-request"', '');
  return { role, to: recipient.email, name: recipient.name, subject: renderEmailSubject(event, payload), html: offlineHtml };
}

export default defineConfig({
  plugins: [{
    name: 'precisign-email-previews',
    resolveId(id) {
      if (id === virtualModule) return '\0' + id;
    },
    load(id) {
      if (id !== '\0' + virtualModule) return;
      const afterSigning = { steps: signerSteps.map(step => ({ ...step, status: 'Signed' as const, actionDate: '10 Dec 2026' })), completedDate: '10 Dec 2026' };
      const emails = [
        [],
        [
          preview('REQUEST_SUBMITTED', 'Submitter · Confirmation', submitter, { stageBadge: 'SUBMITTED', precirouteTrail: trail.slice(0, 1) }),
          preview('ACTION_REQUIRED', 'Department signer · Action required', department, { stageName: signerSteps[0].stageName, stageNumber: 1, totalStages: 2, precirouteTrail: trail.slice(0, 1) }),
          preview('UPCOMING_FINAL_APPROVER_NOTICE', 'Final approver · Advance notice', approver, { stageName: signerSteps[1].stageName, isFinalApprover: true, stageNumber: 1, totalStages: 2, precirouteTrail: trail.slice(0, 1) }),
        ],
        [preview('ACTION_REQUIRED', 'Final approver · Action required', approver, { stageName: signerSteps[1].stageName, stageNumber: 2, totalStages: 2, precirouteTrail: trail.slice(0, 2) })],
        [
          preview('ROUTE_COMPLETED', 'Submitter · Signing complete', submitter, { processorHandoff: true, completionSummary: afterSigning, precirouteTrail: trail }),
          preview('PROCESSOR_HANDOFF', 'Payment processor · Handoff', payment),
        ],
        [preview('PROCESSOR_HANDOFF', 'GRO processor · Handoff', gro)],
        [preview('PROCESSING_COMPLETED', 'Submitter · Processing complete', submitter, { precirouteTrail: trail })],
      ];
      return 'export default ' + JSON.stringify(emails);
    },
  }],
});
