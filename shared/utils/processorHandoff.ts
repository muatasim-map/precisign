import type { CompanyId, ProcessorHandoff, RequestRecord, UserProfile, WorkflowConfig } from '../types';
import { canUserAccessCompany } from './companyAccess';

export function processorTaskLabels(form: string, reasonBased = false): Record<string, string> {
  if (form === 'Administrative & Payment Request' && reasonBased) return { finance: 'Payment', admin: 'GRO' };
  switch (form) {
    case 'Administrative & Payment Request': return { finance: 'Accounts', admin: 'Admin fulfillment' };
    case 'IT Request': return { it: 'IT fulfillment' };
    case 'Cash Voucher': return { cashier: 'Cash payout' };
    case 'Expense Claim': return { finance: 'Expense settlement' };
    case 'R&D Initiative': return { rnd: 'R&D follow-up' };
    default: return { admin: 'Admin fulfillment' };
  }
}

export function canAppearAsProcessor(user: UserProfile, company: CompanyId, form: string, taskId: string) {
  return canUserAccessCompany(user, company) && user.routeRights?.[company]?.processorTasks?.[form]?.includes(taskId) === true;
}

export function hasProcessorRights(user: UserProfile, companies: readonly CompanyId[]) {
  return companies.some(company => canUserAccessCompany(user, company) &&
    Object.values(user.routeRights?.[company]?.processorTasks ?? {}).some(tasks => tasks.length > 0));
}

export function assignedProcessorIds(record: RequestRecord) {
  return [...new Set(record.processorHandoff?.flatMap(task => task.userIds) ?? [])];
}

export function isProcessorTaskAvailable(record: RequestRecord, taskId: string) {
  return record.status === 'Approved' && !(taskId === 'admin' && record.formData.administrativePayment?.reason &&
    record.processorHandoff?.some(task => task.taskId === 'finance') && !record.processing?.payment);
}

export function canReplaceProcessorForTask(record: RequestRecord, user: UserProfile, taskId: string) {
  const reason = record.formData.administrativePayment?.reason;
  if (!reason) return canAppearAsProcessor(user, record.companyId, record.formType, taskId);
  const route = record.workflowConfig.adminReasonRoutes?.reasons[reason];
  const pool = taskId === 'finance' ? route?.payment : taskId === 'admin' ? route?.gro : undefined;
  return canUserAccessCompany(user, record.companyId) && user.id !== record.requesterId && pool?.includes(user.id) === true;
}

export function availableProcessorIds(record: RequestRecord) {
  return [...new Set(record.processorHandoff?.filter(task => isProcessorTaskAvailable(record, task.taskId))
    .flatMap(task => task.userIds) ?? [])];
}

export function hasProcessorHandoff(record: RequestRecord, userId: string) {
  return availableProcessorIds(record).includes(userId);
}

export function hasReadHandoff(record: RequestRecord, userId: string) {
  return record.processorReads?.some(read => read.userId === userId && read.version === record.documentVersion) === true;
}

export function canReassignProcessorTask(record: RequestRecord, taskId: string, userId: string) {
  if (!record.processorHandoff?.some(task => task.taskId === taskId && task.userIds.includes(userId))) return false;
  if (record.status === 'Pending Approval' || record.status === 'Returned for Correction') return true;
  if (record.status !== 'Approved') return false;
  if (taskId === 'admin' && record.formType === 'Administrative & Payment Request' && record.formData.administrativePayment) return !record.processing?.adminWork;
  if (taskId === 'finance' && record.formData.administrativePayment?.payment) return !record.processing?.payment;
  if (taskId === 'finance' && record.formType === 'Expense Claim' && record.formData.expenseClaim) return !record.processing?.expenseSettlement;
  if (taskId === 'it' && record.formData.itRequest) return !record.processing?.itWork;
  if (taskId === 'cashier' && record.formData.cashVoucher) return !record.processing?.cashPayout;
  return !hasReadHandoff(record, userId);
}

export type ProcessorChoices = Record<string, string[]>;

export function resolveProcessorChoices(workflow: WorkflowConfig, users: UserProfile[], choices: unknown): ProcessorHandoff[] | undefined {
  if (!workflow.processorTasks?.length) {
    if (choices !== undefined) throw new Error('Processors have not been configured for this form.');
    return undefined;
  }
  if (choices !== undefined && (!choices || typeof choices !== 'object' || Array.isArray(choices)
    || Object.keys(choices).some(id => !workflow.processorTasks!.some(task => task.id === id)))) {
    throw new Error('Review the selected processors.');
  }
  return workflow.processorTasks.map(task => {
    const selected = choices === undefined ? task.suggestedUserIds : (choices as ProcessorChoices)[task.id];
    const eligible = users.filter(user => canAppearAsProcessor(user, workflow.companyId, workflow.formType, task.id));
    const label = processorTaskLabels(workflow.formType)[task.id];
    if (!eligible.length) throw new Error(`Ask a route administrator to configure ${label} for ${workflow.companyId} · ${workflow.formType}.`);
    if (!Array.isArray(selected) || !selected.length || selected.length > 20 || new Set(selected).size !== selected.length
      || selected.some(id => !eligible.some(user => user.id === id))) throw new Error(`Choose at least one eligible processor for ${label}.`);
    return { taskId: task.id, userIds: selected };
  });
}
