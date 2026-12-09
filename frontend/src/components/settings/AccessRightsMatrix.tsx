import { useId, useState } from 'react';
import { SUBMITTABLE_FORMS } from '../../../../shared/types/apiTypes';
import { processorTaskLabels } from '../../../../shared/utils/processorHandoff';
import type { CompanyId, RouteAccessRights, UserProfile, WorkflowConfig } from '../../types';

const companies = ['PEW', 'ICCL', 'FSG'] as const;
const roleOptions = {
  employee: 'Employee',
  routeAdmin: 'Route Admin',
  intermediate: 'Intermediate Signer',
  final: 'Final Approver',
  processor: 'Processor',
};
export type AccessRole = keyof typeof roleOptions;

const checkClass = 'flex min-h-10 items-center gap-2 text-sm';
const panelClass = 'rounded-xl border border-slate-200 bg-white';
const toggle = (items: string[], id: string, enabled: boolean) =>
  enabled ? [...new Set([...items, id])] : items.filter(item => item !== id);

export function AccessRightsMatrix({ grants, rights, permissions, workflows, startable, onCompany, onApplyRoles, onSubmit, onRights }: {
  grants: CompanyId[];
  rights: NonNullable<UserProfile['routeRights']>;
  permissions?: UserProfile['companyPermissions'];
  workflows: WorkflowConfig[];
  startable: (id: CompanyId) => string[];
  onCompany: (id: CompanyId, enabled: boolean) => void;
  onApplyRoles: (ids: readonly CompanyId[], roles: AccessRole[]) => void;
  onSubmit: (id: CompanyId, form: string, enabled: boolean) => void;
  onRights: (id: CompanyId, rights: RouteAccessRights) => void;
}) {
  const fieldId = useId();
  const [scope, setScope] = useState<CompanyId | 'PEG'>('PEG');
  const [roles, setRoles] = useState<AccessRole[]>([]);
  const [showSetup, setShowSetup] = useState(false);
  const [confirmClear, setConfirmClear] = useState<CompanyId>();
  const roleIds = Object.keys(roleOptions) as AccessRole[];

  function applyRoles() {
    onApplyRoles(scope === 'PEG' ? companies : [scope], roles);
    setShowSetup(true);
  }

  return <fieldset className="space-y-3">
    <legend className="access-legend">Company access</legend>
    <div className="space-y-3 rounded-xl border border-teal-200 bg-teal-50/40 p-3 sm:p-4">
      <div className="preci-field">
        <label htmlFor={fieldId}>Company</label>
        <select id={fieldId} className="workspace-control min-h-11 w-full px-3 text-sm" value={scope}
          onChange={event => { setScope(event.target.value as typeof scope); setShowSetup(false); }}>
          <option value="PEG">PEG · All companies</option>
          {companies.map(id => <option key={id} value={id}>{id}</option>)}
        </select>
      </div>
      <fieldset>
        <legend className="mb-1 text-sm font-semibold text-slate-900">Roles to add</legend>
        <div className="grid gap-1 sm:grid-cols-2">
          {roleIds.map(role => <label key={role} className={checkClass + ' rounded-md border border-slate-200 bg-white px-3'}>
            <input type="checkbox" checked={roles.includes(role)} onChange={event => {
              const enabled = event.target.checked;
              setRoles(current => enabled ? [...current, role] : current.filter(value => value !== role));
              setShowSetup(false);
            }} />
            {roleOptions[role]}
          </label>)}
        </div>
      </fieldset>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-workspace-muted">Adds to the draft. Existing exceptions stay in place.</p>
        <button type="button" className="workspace-control preci-press min-h-10 px-3 text-sm font-semibold" disabled={!roles.length}
          onClick={applyRoles}>Apply to {scope === 'PEG' ? 'all companies' : scope}</button>
      </div>
      {showSetup && <p role="status" className="text-sm text-workspace-teal">
        {roles.includes('intermediate') || roles.includes('processor')
          ? 'Review the draft below. Choose signer steps and processor tasks in each company’s form settings.'
          : 'Draft updated. Review the company access below, then save.'}
      </p>}
    </div>

    {companies.map(id => {
      const grant = rights[id] ?? {};
      const hasAccess = grants.includes(id);
      const starts = startable(id);
      const maySign = permissions?.[id]?.includes('approver') ?? true;
      const inheritedRouteAdmin = permissions?.[id]?.includes('manage-routes') === true;
      const signerForms = Object.values(grant.signerSteps ?? {}).filter(steps => steps.length > 0).length;
      const processorForms = Object.values(grant.processorTasks ?? {}).filter(tasks => tasks.length > 0).length;
      const companySummary = [
        starts.length ? 'Starts ' + starts.length + (starts.length === 1 ? ' form' : ' forms') : 'Can’t start forms',
        grant.companyAdmin || inheritedRouteAdmin ? 'Route admin' : null,
        maySign && grant.allFormsFinalApprover ? 'Final approver' : null,
        maySign && signerForms ? 'Signer steps on ' + signerForms + (signerForms === 1 ? ' form' : ' forms') : null,
        processorForms ? 'Processor tasks on ' + processorForms + (processorForms === 1 ? ' form' : ' forms') : null,
      ].filter(Boolean).join(' · ');

      return <div key={id} className={panelClass + ' relative'}>
        <label className="absolute start-3 top-1 flex h-10 w-9 items-center justify-center">
          <input type="checkbox" checked={hasAccess} onChange={event => onCompany(id, event.target.checked)} />
          <span className="sr-only">Grant {id} company access</span>
        </label>
        <details className="handoff-disclosure">
          <summary className="min-h-12 cursor-pointer py-3 pe-3 ps-14">
            <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
              <strong className="text-sm text-slate-900">{id}</strong>
              <span className="text-xs text-workspace-muted">{hasAccess ? companySummary : 'No access'}</span>
            </span>
          </summary>
          {hasAccess ? <div className="space-y-4 border-t border-slate-200 p-3 sm:p-4">
            <fieldset className="grid gap-x-4 sm:grid-cols-2">
              <legend className="text-sm font-semibold text-slate-900">Company-wide permissions</legend>
              <label className={checkClass}>
                <input type="checkbox" checked={grant.companyAdmin === true || inheritedRouteAdmin} disabled={inheritedRouteAdmin}
                  onChange={event => onRights(id, { ...grant, companyAdmin: event.target.checked })} />
                Manage signing routes{inheritedRouteAdmin && ' (existing company grant)'}
              </label>
              <label className={checkClass}>
                <input type="checkbox" checked={grant.allFormsFinalApprover === true} disabled={!maySign}
                  onChange={event => onRights(id, { ...grant, allFormsFinalApprover: event.target.checked })} />
                Include in final approver lists
              </label>
            </fieldset>

            <fieldset>
              <legend className="text-sm font-semibold text-slate-900">Start forms</legend>
              <div className="mt-1 grid gap-x-4 sm:grid-cols-2">
                {SUBMITTABLE_FORMS.map(form => {
                  const enabled = starts.includes(form);
                  const source = grant.submission === false || grant.submission?.excludedForms.includes(form)
                    ? 'Blocked for this person' : grant.submission ? 'Included by all-forms access' : enabled ? 'Existing form grant' : null;
                  return <label key={form} className={checkClass + ' py-1'}>
                    <input type="checkbox" checked={enabled} onChange={event => onSubmit(id, form, event.target.checked)} />
                    <span>{form}{source && <span className="block text-xs text-workspace-muted">{source}</span>}</span>
                  </label>;
                })}
              </div>
              {starts.length < SUBMITTABLE_FORMS.length &&
                <button type="button" className="preci-link min-h-10 text-sm" onClick={() => onRights(id, { ...grant, submission: { excludedForms: [] } })}>Enable all forms</button>}
            </fieldset>

            <section className="space-y-2 border-t border-slate-200 pt-3" aria-label={id + ' signing and processing'}>
              <h3 className="text-sm font-semibold text-slate-900">Signing & processing by form</h3>
              {SUBMITTABLE_FORMS.map(form => {
                const workflow = workflows.find(item => item.companyId === id && item.formType === form);
                const steps = workflow?.stages ?? [];
                const signerIds = grant.signerSteps?.[form];
                const taskIds = grant.processorTasks?.[form] ?? [];
                const reasonBased = Boolean(workflow?.adminReasonRoutes);
                const labels = processorTaskLabels(form, reasonBased);
                const offeredTasks = Object.entries(labels).filter(([task]) =>
                  reasonBased || taskIds.includes(task) || workflow?.processorTasks?.some(item => item.id === task));
                const setSignerIds = (values?: string[]) => {
                  const signerSteps = { ...grant.signerSteps };
                  if (values) signerSteps[form] = values;
                  else delete signerSteps[form];
                  onRights(id, { ...grant, signerSteps });
                };
                return <details key={form} className="handoff-disclosure rounded-lg bg-slate-50 px-3">
                  <summary className="min-h-10 cursor-pointer py-2 text-sm">{form}</summary>
                  <div className="grid gap-3 pb-3 sm:grid-cols-2">
                    <fieldset>
                      <legend className="text-sm font-medium text-slate-900">Signing</legend>
                      <p className="text-xs text-workspace-muted">{maySign ? signerIds === undefined ? 'Follows signing route rules' : signerIds.length ? 'Selected steps only' : 'No steps selected' : 'Restricted by existing company grant'}</p>
                      {grant.allFormsFinalApprover && maySign && !reasonBased && <label className={checkClass}>
                        <input type="checkbox" checked={!grant.finalApproverExcludedForms?.includes(form)} onChange={event => onRights(id, {
                          ...grant, finalApproverExcludedForms: toggle(grant.finalApproverExcludedForms ?? [], form, !event.target.checked),
                        })} />
                        <span>Include through Final Approver role{grant.finalApproverExcludedForms?.includes(form) &&
                          <span className="block text-xs text-workspace-muted">Blocked for this person’s role</span>}</span>
                      </label>}
                      <label className={checkClass}><input type="checkbox" checked={signerIds !== undefined} disabled={!maySign}
                        onChange={event => setSignerIds(event.target.checked ? [] : undefined)} /> Choose specific steps</label>
                      {signerIds !== undefined && (!steps.length ? <p className="text-xs text-workspace-muted">Configure a signing route to choose steps.</p>
                        : steps.map(step => <label key={step.id} className={checkClass}>
                          <input type="checkbox" checked={signerIds.includes(step.id)} disabled={!maySign}
                            onChange={event => setSignerIds(toggle(signerIds, step.id, event.target.checked))} />{step.name}
                        </label>))}
                    </fieldset>
                    <fieldset>
                      <legend className="text-sm font-medium text-slate-900">Processing</legend>
                      {reasonBased && <p className="text-xs text-workspace-muted">The named processor lists for each reason are managed in Signing routes.</p>}
                      {!offeredTasks.length && <p className="text-xs text-workspace-muted">No processor tasks configured.</p>}
                      {offeredTasks.map(([task, label]) => <label key={task} className={checkClass}>
                        <input type="checkbox" checked={taskIds.includes(task)} onChange={event => onRights(id, {
                          ...grant, processorTasks: { ...grant.processorTasks, [form]: toggle(taskIds, task, event.target.checked) },
                        })} />{label}
                      </label>)}
                    </fieldset>
                  </div>
                </details>;
              })}
              {confirmClear === id ? <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
                <p>Remove form signing steps and company-wide final approver access for {id}? Existing assignments stay in place.</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="workspace-control min-h-10 px-3" onClick={() => {
                    onRights(id, { ...grant, allFormsFinalApprover: false, signerSteps: Object.fromEntries(SUBMITTABLE_FORMS.map(form => [form, []])) });
                    setConfirmClear(undefined);
                  }}>Remove signer access</button>
                  <button type="button" className="preci-link min-h-10 px-2" onClick={() => setConfirmClear(undefined)}>Keep</button>
                </div>
              </div> : <button type="button" className="preci-link min-h-10 text-sm" disabled={!maySign} onClick={() => setConfirmClear(id)}>Remove from signer pickers…</button>}
            </section>
          </div> : <p className="border-t border-slate-200 p-3 text-sm text-workspace-muted">Grant {id} access to edit its permissions.</p>}
        </details>
      </div>;
    })}
  </fieldset>;
}
