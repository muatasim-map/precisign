import type { UserProfile, WorkflowConfig } from '../types';
import { canAppearAsSigner, canUserAccessCompany } from './companyAccess';

export const adminRequestReasons = {
  'exit-re-entry': { label: 'Exit Re-Entry', payment: true, gro: true },
  'medical-insurance': { label: 'Medical Insurance', payment: true, gro: false },
  'iqama-renewal': { label: 'Iqama Renewal', payment: true, gro: true },
  'driving-license': { label: 'Driving License', payment: false, gro: true },
  'sim-card': { label: 'SIM Card', payment: false, gro: true },
  'chamber-document-other': { label: 'Chamber Document – Other', payment: false, gro: true },
  'local-transfer': { label: 'Local Transfer', payment: false, gro: false },
  'salary-certificate': { label: 'Salary Certificate', payment: false, gro: true },
} as const;

export type AdminRequestReason = keyof typeof adminRequestReasons;
export type AdminReasonRoutes = {
  final: string[];
  reasons: Record<AdminRequestReason, { department: string[]; payment?: string[]; gro?: string[] }>;
};

export function isAdminRequestReason(value: unknown): value is AdminRequestReason {
  return typeof value === 'string' && Object.hasOwn(adminRequestReasons, value);
}

export function adminReasonOptions(workflow: WorkflowConfig, reason: AdminRequestReason, users: UserProfile[], requesterId: string) {
  const route = workflow.adminReasonRoutes?.reasons[reason];
  const department = workflow.stages.find(stage => !stage.isFinalApproval);
  const final = workflow.stages.at(-1);
  if (!route || !department || !final?.isFinalApproval) return;
  const person = (user: UserProfile) => user.id !== requesterId && canUserAccessCompany(user, workflow.companyId);
  const allowedSigner = (ids: string[], stageId: string) => users.filter(user =>
    person(user) && ids.includes(user.id) && canAppearAsSigner(user, workflow.companyId, workflow.formType, stageId));
  const finalOptions = allowedSigner(workflow.adminReasonRoutes!.final, final.id);
  return {
    department: allowedSigner(route.department, department.id).filter(user => finalOptions.some(approver => approver.id !== user.id)),
    final: finalOptions,
    payment: users.filter(user => person(user) && route.payment?.includes(user.id)),
    gro: users.filter(user => person(user) && route.gro?.includes(user.id)),
  };
}

export function resolveAdminReasonRoute(workflow: WorkflowConfig, reason: AdminRequestReason, users: UserProfile[], requesterId: string, signers: unknown, processors: unknown) {
  const options = adminReasonOptions(workflow, reason, users, requesterId);
  if (!options) throw Error('Ask a super admin to configure the route for this reason.');
  const department = workflow.stages.find(stage => !stage.isFinalApproval)!;
  const final = workflow.stages.at(-1)!;
  const configured = adminRequestReasons[reason];
  const signerChoices = checkedChoices(signers, [department.id, final.id]);
  const processorChoices = checkedChoices(processors, [...(configured.payment ? ['finance'] : []), ...(configured.gro ? ['admin'] : [])]);
  const head = pick(options.department, signerChoices[department.id], 'department signer');
  const approver = pick(options.final.filter(user => user.id !== head.id), signerChoices[final.id], 'final approver');
  const payment = configured.payment ? pick(options.payment, singleProcessor(processorChoices.finance), 'Payment processor') : undefined;
  const gro = configured.gro ? pick(options.gro, singleProcessor(processorChoices.admin), 'GRO processor') : undefined;
  const stages = [[department, head], [final, approver]] as const;
  return {
    workflow: { ...workflow, processingUserIds: [], processorTasks: undefined, stages: stages.map(([stage, user], index) => ({
      ...stage, stageNumber: index + 1, assignedUserId: user.id, assignedRole: user.role, requiredOnSubmit: true,
      backupSignerIds: stage.backupSignerIds?.filter(id => id !== head.id && id !== approver.id && id !== requesterId),
      backupCompletionUserIds: stage.backupCompletionUserIds?.filter(id => id !== head.id && id !== approver.id && id !== requesterId),
    })) },
    omittedSigningSteps: [] as string[],
    handoff: [...(payment ? [{ taskId: 'finance', userIds: [payment.id] }] : []), ...(gro ? [{ taskId: 'admin', userIds: [gro.id] }] : [])],
  };
}

function checkedChoices(value: unknown, keys: string[]): Record<string, unknown> {
  if (value === undefined) return {};
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) {
    throw Error('Review the people selected for this reason.');
  }
  return value as Record<string, unknown>;
}

function singleProcessor(value: unknown) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length !== 1) throw Error('Choose one processor per step.');
  return value[0];
}

function pick(options: UserProfile[], value: unknown, label: string) {
  const person = value === undefined && options.length === 1 ? options[0] : options.find(user => user.id === value);
  if (!person) throw Error(options.length ? 'Choose an eligible ' + label + '.' : 'No eligible ' + label + ' is configured.');
  return person;
}
