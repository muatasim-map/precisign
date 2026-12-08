import { useState } from 'react';
import { Clock, CheckCircle2, Info } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { RequestRecord } from '../../types';
import { canRecordProcessing, isFinanceHeld, pendingProcessing, processingLabels, processingRequiresSignature, type ProcessingAction } from '../../utils/routeProcessing';
import { SignatureModal } from '../modals/SignatureModal';

const waitingLabels: Record<ProcessingAction, string> = {
  itWork: 'IT work pending',
  payment: 'Payment pending',
  adminWork: 'Admin work pending',
  expenseSettlement: 'Expense settlement pending',
  cashPayout: 'Cash payout pending',
  cashReceipt: 'Awaiting receiver acknowledgment',
  cashReceiptWaiver: 'Awaiting receiver acknowledgment',
};
const noteLabels: Record<ProcessingAction, string> = {
  itWork: 'IT Remarks',
  payment: 'Payment reference',
  adminWork: 'Completion note',
  expenseSettlement: 'Settlement reference',
  cashPayout: 'Payout reference or note',
  cashReceipt: 'Acknowledgment note',
  cashReceiptWaiver: 'Reason for waiving acknowledgment',
};

function getEligibilityExplanation(action: ProcessingAction, request: RequestRecord): string {
  switch (action) {
    case 'cashPayout':
      return 'Open to authorized Cashiers / Admin team. Any eligible team member may record payout.';
    case 'cashReceipt':
    case 'cashReceiptWaiver':
      return request.formData.cashVoucher?.payee
        ? `Awaiting receipt acknowledgment by ${request.formData.cashVoucher.payee}.`
        : 'Awaiting receipt acknowledgment by the cash recipient.';
    case 'expenseSettlement':
      return 'Open to authorized Finance team members. Any eligible team member may record settlement.';
    case 'payment':
      return 'Open to authorized Finance team members. Any eligible team member may record payment.';
    case 'itWork':
      return 'Open to authorized IT team members. Any eligible team member may complete IT fulfillment.';
    case 'adminWork':
      return 'Open to authorized Admin team members. Any eligible team member may record fulfillment.';
    default:
      return 'Action pending by the operational fulfillment team.';
  }
}

export function RouteProcessingPanel({ request }: { request: RequestRecord }) {
  const { currentUser, recordRouteProcessing } = useApp();
  const reasonFlow = Boolean(request.formData.administrativePayment?.reason);
  const actionLabel = (step: ProcessingAction) => reasonFlow && step === 'payment' ? 'Mark as paid'
    : reasonFlow && step === 'adminWork' ? 'Mark as processed' : processingLabels[step];
  const [note, setNote] = useState('');
  const [waiverReason, setWaiverReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [signing, setSigning] = useState<ProcessingAction>();
  const action = pendingProcessing(request);
  const isEligible = action ? canRecordProcessing(request, currentUser, action) : false;
  const canWaive = canRecordProcessing(request, currentUser, 'cashReceiptWaiver');
  const completed = (Object.keys(processingLabels) as ProcessingAction[]).filter(key => request.processing?.[key]);
  if (!action && !completed.length) return null;

  async function save(step: ProcessingAction, signature?: string) {
    setBusy(true);
    setError('');
    try {
      const result = await recordRouteProcessing(request.id, step, step === 'cashReceiptWaiver' ? waiverReason : note, signature);
      if (result.success) { setNote(''); setWaiverReason(''); }
      else setError(result.error ?? 'Could not save this update.');
      return result;
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 border-t border-workspace-line pt-3 text-sm" aria-label="Processing">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-xs font-semibold text-slate-800">Processing</h4>
        {action && <p className="inline-flex items-center gap-1.5 rounded-md bg-workspace-tint px-2 py-1 text-xs font-medium text-workspace-ink">
          <Clock aria-hidden="true" className="size-3.5 shrink-0 text-workspace-teal" />
          {isFinanceHeld(request) ? 'Processing on hold' : reasonFlow && action === 'adminWork' ? 'GRO processing pending' : waitingLabels[action]}
        </p>}
      </div>

      {action && (
        <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-2.5 text-xs text-slate-600 flex items-start gap-2">
          <Info aria-hidden="true" className="size-4 shrink-0 text-slate-500 mt-0.5" />
          <p>{reasonFlow ? 'The assigned processor can complete this step.' : getEligibilityExplanation(action, request)}</p>
        </div>
      )}

      {completed.map(key => {
        const entry = request.processing![key]!;
        return <div key={key} className="space-y-1 border-b border-workspace-line pb-2">
          <p className="font-semibold text-xs text-slate-900">{reasonFlow && key === 'adminWork' ? 'GRO processing complete' : processingLabels[key]}</p>
          <p className="text-[11px] text-slate-500">{entry.byName} · {new Date(entry.at).toLocaleString()}</p>
          <p className="whitespace-pre-wrap break-words text-xs text-slate-700">{entry.note}</p>
        </div>;
      })}

      {action && isEligible && (
        <div className="rounded-lg border border-teal-200 bg-teal-50/60 p-3 space-y-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 aria-hidden="true" className="size-4 text-teal-700 shrink-0" />
            <p className="font-bold text-teal-950 text-xs">Action available to you: {processingLabels[action]}</p>
          </div>
          <form onSubmit={event => {
            event.preventDefault();
            if (processingRequiresSignature(action, reasonFlow)) setSigning(action);
            else void save(action);
          }} className="space-y-2">
            <label className="block text-xs font-semibold text-slate-800">
              {reasonFlow && action === 'payment' ? 'Payment reference (optional)' : reasonFlow && action === 'adminWork' ? 'Processing note (optional)' : noteLabels[action]}
              <textarea className="mt-1 block w-full rounded-md border border-slate-300 p-2 text-xs font-normal focus:border-teal-600 focus:ring-1 focus:ring-teal-600" maxLength={2000} required={!reasonFlow} value={note} onChange={event => setNote(event.target.value)} />
            </label>
            <button type="submit" className="min-h-10 rounded-md bg-[#192B3C] px-3 py-2 text-xs font-semibold text-white transition-colors enabled:hover:bg-[#2A4A62] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#365C78] disabled:opacity-60" disabled={busy || (!reasonFlow && !note.trim())}>
              {busy ? 'Saving…' : actionLabel(action)}
            </button>
          </form>
        </div>
      )}
      {canWaive && <form onSubmit={event => { event.preventDefault(); setSigning('cashReceiptWaiver'); }} className="space-y-2">
        <label className="block text-xs font-semibold text-slate-800">Reason for waiving acknowledgment
          <textarea className="mt-1 block w-full rounded-md border border-slate-300 p-2 text-xs font-normal focus:border-teal-600 focus:ring-1 focus:ring-teal-600" maxLength={2000} required value={waiverReason} onChange={event => setWaiverReason(event.target.value)} />
        </label>
        <button type="submit" className="rounded border px-3 py-2 text-xs font-semibold" disabled={busy || !waiverReason.trim()}>Waive acknowledgment</button>
      </form>}
      {signing && <SignatureModal isOpen onClose={() => setSigning(undefined)} title={processingLabels[signing]} user={currentUser} confirmLabel="Sign & record" onConfirm={signature => save(signing, signature)} />}
      {error && <p role="alert" className="text-xs text-rose-700 font-semibold">{error}</p>}
    </section>
  );
}
