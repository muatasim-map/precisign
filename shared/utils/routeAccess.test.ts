import test from 'node:test';
import assert from 'node:assert/strict';
import { canReadPreciRoute } from './routeAccess';
import { proposeSignerReplacement, acceptSignerReplacement } from './routeReplacement';
import { INITIAL_REQUESTS, INITIAL_USERS } from '../data/seedData';
import { needsMyAction } from './actionQueue';
import { approveRequestStage, completePreciRoute } from './workflowEngine';

test('route reads require participation or explicit processing membership, within company access', () => {
  const route=structuredClone(INITIAL_REQUESTS.find(r=>r.companyId==='PEW')!);
  const unrelated={...INITIAL_USERS[0],id:'unrelated',role:'HR' as const,companyId:'PEW' as const,isGroupAdmin:false};
  assert.equal(canReadPreciRoute(unrelated,route),false);
  route.workflowConfig.processingUserIds=[unrelated.id];
  assert.equal(canReadPreciRoute(unrelated,route),true);
  assert.equal(canReadPreciRoute({...unrelated,companyId:'FSG',allowedCompanyIds:[]},route),false);
  route.workflowConfig.processingUserIds=[];
  route.formerSignerIds=[unrelated.id];assert.equal(canReadPreciRoute(unrelated,route),true);
  route.revokedReaderIds = [unrelated.id];
  assert.equal(canReadPreciRoute(unrelated, route), false);
  assert.equal(canReadPreciRoute({ ...unrelated, isSuperAdmin: true, companyGrants: [] }, route), true);
  route.revokedReaderIds = [];
  route.formerSignerIds = [];
  assert.equal(canReadPreciRoute({ ...unrelated, role: 'Director', isGroupAdmin: true, canReplaceFinalApprover: true }, route), false);
  route.grantedReaderIds = [unrelated.id];
  assert.equal(canReadPreciRoute(unrelated, route), true);
  assert.equal(canReadPreciRoute({ ...unrelated, companyGrants: [] }, route), false);
});

test('declined replacement keeps original final signer and signed stages cannot be replaced', () => {
  const route=structuredClone(INITIAL_REQUESTS.find(r=>r.companyId==='PEW')!);
  route.status='Pending Approval';route.approvalSteps=route.approvalSteps.map((s,i)=>({...s,status:i===0?'Pending':'Waiting',signatureDataUrl:undefined}));
  const admin={...INITIAL_USERS[0],id:'route-admin',role:'HR' as const,companyId:'PEW' as const,canReplaceFinalApprover:true};
  const target={...admin,id:'new-final',canReplaceFinalApprover:false};
  const original=route.approvalSteps.at(-1)!.assignedUserId;
  const proposal=proposeSignerReplacement(route,admin,target,route.approvalSteps.at(-1)!.stageId,'Unavailable').updatedRequest!;
  assert.ok(proposal);
  assert.equal(acceptSignerReplacement(proposal,admin,true).success,false);
  const declined=acceptSignerReplacement(proposal,target,false).updatedRequest!;
  assert.equal(declined.pendingReplacement,undefined);
  assert.equal(declined.approvalSteps.at(-1)!.assignedUserId,original);
  route.approvalSteps.at(-1)!.status='Approved';
  assert.equal(proposeSignerReplacement(route,admin,target,route.approvalSteps.at(-1)!.stageId,'Unavailable').success,false);
});

test('a configured backup gets the signing task only after activation and cannot bypass without permission', () => {
  const route = structuredClone(INITIAL_REQUESTS.find(record => record.companyId === 'PEW' && record.approvalSteps.length === 2)!);
  route.formType = 'Administrative & Payment Request';
  route.status = 'Pending Approval';
  route.currentStageIndex = 0;
  route.approvalSteps.forEach((step, index) => { step.status = index ? 'Waiting' : 'Pending'; });
  route.currentApproverId = route.approvalSteps[0].assignedUserId;
  const final = route.approvalSteps[1];
  const admin = { ...INITIAL_USERS[0], id: 'coordinator', role: 'HR' as const, companyId: 'PEW' as const, canReplaceFinalApprover: true };
  const backup = { ...admin, id: 'backup', name: 'Backup Approver', canReplaceFinalApprover: false, isGroupAdmin: false };
  const stranger = { ...backup, id: 'stranger' };
  const primary = { ...backup, id: final.assignedUserId, name: final.assignedUserName };
  route.workflowConfig.stages[1].backupSignerIds = [backup.id];
  assert.equal(needsMyAction(route, backup.id), false);
  assert.equal(canReadPreciRoute(backup, route), false);
  assert.equal(proposeSignerReplacement(route, stranger, backup, final.stageId, 'Unavailable').success, false);
  assert.equal(proposeSignerReplacement(route, admin, stranger, final.stageId, 'Unavailable').success, false);
  const proposal = proposeSignerReplacement(route, admin, backup, final.stageId, 'Unavailable').updatedRequest!;
  assert.equal(approveRequestStage({ request: proposal, actingUser: backup, signatureDataUrl: 'mark' }).success, false);
  const accepted = acceptSignerReplacement(proposal, backup, true).updatedRequest!;
  assert.equal(needsMyAction(accepted, primary.id), true);
  assert.equal(needsMyAction(accepted, backup.id), true);
  assert.equal(canReadPreciRoute(backup, accepted), true);
  assert.equal(completePreciRoute({ request: accepted, actingUser: backup, reason: 'Urgent', signatureDataUrl: 'mark' }).success, false);
  for (const [winner, other] of [[primary, backup], [backup, primary]]) {
    const signed = approveRequestStage({ request: accepted, actingUser: winner, signatureDataUrl: 'mark' }).updatedRequest!;
    assert.equal(signed.pendingReplacement, undefined);
    assert.equal(signed.approvalSteps.at(-1)?.assignedUserId, winner.id);
    assert.equal(signed.approvalSteps.at(-1)?.signatureDataUrl, 'mark');
    assert.equal(canReadPreciRoute(other, signed), true);
    assert.equal(approveRequestStage({ request: signed, actingUser: other, signatureDataUrl: 'second' }).success, false);
  }
});

test('route management requires an explicit company grant or super admin access', async () => {
  const { canConfigureSigningRoutes } = await import('./workflowAdministration');
  const director = { ...INITIAL_USERS[0], role: 'Director' as const, isSuperAdmin: false, companyGrants: ['PEW', 'ICCL'] as const };
  const user = { ...director, companyGrants: [...director.companyGrants], routeRights: {} };
  assert.equal(canConfigureSigningRoutes(user, 'PEW'), false);
  const delegated = { ...user, routeRights: { PEW: { companyAdmin: true } } };
  assert.equal(canConfigureSigningRoutes(delegated, 'PEW'), true);
  assert.equal(canConfigureSigningRoutes(delegated, 'ICCL'), false);
  assert.equal(canConfigureSigningRoutes({ ...delegated, companyGrants: [] }, 'PEW'), false);
  assert.equal(canConfigureSigningRoutes({ ...user, isSuperAdmin: true }, 'FSG'), true);
});

test('processing authority follows the current task assignment', async () => {
  const { canRecordProcessing } = await import('./routeProcessing');
  const old = { ...INITIAL_USERS[0], id: 'old-processor', companyGrants: ['PEW' as const] };
  const replacement = { ...old, id: 'replacement-processor' };
  const request = structuredClone(INITIAL_REQUESTS.find(record => record.companyId === 'PEW')!);
  request.status = 'Approved';
  request.processing = undefined;
  request.formType = 'Administrative & Payment Request';
  request.formData.administrativePayment = {} as NonNullable<typeof request.formData.administrativePayment>;
  request.workflowConfig.processingUserIds = [old.id];
  request.processorHandoff = [{ taskId: 'admin', userIds: [replacement.id] }];
  assert.equal(canRecordProcessing(request, old, 'adminWork'), false);
  assert.equal(canRecordProcessing(request, replacement, 'adminWork'), true);
  request.revokedReaderIds = [replacement.id];
  assert.equal(canRecordProcessing(request, replacement, 'adminWork'), false);
});
