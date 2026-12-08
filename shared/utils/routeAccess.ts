import type { RequestRecord, UserProfile } from '../types/index';
import { canUserAccessCompany } from './companyAccess';
import { hasProcessorHandoff, isProcessorTaskAvailable } from './processorHandoff';

export function canReadPreciRoute(user: UserProfile, request: RequestRecord) {
  if (user.isSuperAdmin) return true;
  if (!canUserAccessCompany(user, request.companyId) || request.revokedReaderIds?.includes(user.id)) return false;
  return Boolean(
    request.grantedReaderIds?.includes(user.id) || request.processorReassignments?.some(change => change.from === user.id && (!request.formData.administrativePayment?.reason || isProcessorTaskAvailable(request, change.taskId))) ||
    hasProcessorHandoff(request, user.id) || request.requesterId === user.id || (request.formType === 'Cash Voucher' && request.status === 'Approved' && !!request.processing?.cashPayout && request.formData.cashVoucher?.recipientUserId === user.id) ||
    request.approvalSteps?.some(step => step.assignedUserId === user.id) ||
    request.formerSignerIds?.includes(user.id) || request.pendingReplacement?.newUserId === user.id ||
    request.workflowConfig?.processingUserIds?.includes(user.id));
}
