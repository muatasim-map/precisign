import { useState, type FormEvent } from 'react';
import { INITIAL_COMPANIES } from '../../data/seedData';
import type { CompanyId } from '../../types';
import type { AccountDirectoryEntry, IAccountAdministrationRepository } from '../../services/repository';
import type { OrganizationChange, OrganizationSettings } from '../../../../shared/types/organization';

const control = 'workspace-control min-h-10 px-2 text-sm';
const row = 'flex flex-wrap items-end gap-3 py-2';

export function OrganizationPanel({ accounts, repository }: { accounts: AccountDirectoryEntry[]; repository: IAccountAdministrationRepository }) {
  const [data, setData] = useState<OrganizationSettings>();
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [employee, selectEmployee] = useState('');

  async function save(change?: OrganizationChange) {
    setBusy(true);
    setFeedback('');
    try {
      if (change) await repository.saveOrganization?.(change);
      setData(await repository.getOrganization?.());
      if (change) setFeedback('Saved.');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not update organization settings.');
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>, change: (values: FormData) => OrganizationChange) {
    event.preventDefault();
    void save(change(new FormData(event.currentTarget)));
  }

  const personOptions = accounts.map(account =>
    <option key={account.id} value={account.id} disabled={account.isDisabled}>{account.name} · {account.email}</option>);

  return <details className="rounded-xl border border-slate-200 bg-white p-4"
    onToggle={event => { if (event.currentTarget.open && !data && !busy) void save(); }}>
    <summary className="cursor-pointer font-semibold">Companies &amp; departments</summary>
    <p role="status" className="mt-2 text-sm">{busy ? 'Updating…' : feedback}</p>
    {!data && !busy && <button type="button" className={control} onClick={() => void save()}>Load organization</button>}
    {data && <fieldset disabled={busy} className="space-y-4">
      {INITIAL_COMPANIES.filter(company => company.id !== ('PEG' as CompanyId)).map(company => <section key={company.id}>
        <h3 className="font-semibold">{company.name}</h3>
        <form className={row} onSubmit={event => submit(event, values => ({
          kind: 'company-manager', value: { companyId: company.id, managerId: String(values.get('manager')) || null },
        }))}>
          <label className="grid text-sm">General manager
            <select name="manager" className={control} defaultValue={data.companyManagers.find(item => item.companyId === company.id)?.managerId ?? ''}>
              <option value="">Unassigned</option>{personOptions}
            </select>
          </label>
          <button className={control}>Save manager</button>
        </form>
        {[...data.departments.filter(department => department.companyId === company.id), null].map(department =>
          <form key={department?.id ?? 'new'} className={row} onSubmit={event => submit(event, values => ({
            kind: 'department', value: { id: department?.id ?? crypto.randomUUID(), companyId: company.id,
              name: String(values.get('name')), headId: String(values.get('head')) || null },
          }))}>
            <label className="grid text-sm">Department <input name="name" required maxLength={100} className={control} defaultValue={department?.name} /></label>
            <label className="grid text-sm">Primary HOD
              <select name="head" className={control} defaultValue={department?.headId ?? ''}>
                <option value="">Unassigned</option>{personOptions}
              </select>
            </label>
            <button className={control}>{department ? 'Save department' : 'Add department'}</button>
          </form>
        )}
      </section>)}
      <section>
        <h3 className="font-semibold">Employee assignments</h3>
        <label className="mt-2 grid w-fit text-sm">Employee
          <select className={control} value={employee} onChange={event => selectEmployee(event.target.value)}>
            <option value="">Choose an employee</option>{personOptions}
          </select>
        </label>
        {employee && <>
          <form key={employee} className={row} onSubmit={event => submit(event, values => ({
            kind: 'reporting', value: { employeeId: employee, managerId: String(values.get('manager')) || null },
          }))}>
            <label className="grid text-sm">Primary reporting manager
              <select name="manager" className={control} defaultValue={data.reporting.find(item => item.employeeId === employee)?.managerId ?? ''}>
                <option value="">Unassigned</option>{personOptions.filter(option => option.key !== employee)}
              </select>
            </label>
            <button className={control}>Save reporting manager</button>
          </form>
          {data.departments.map(department => <label key={department.id} className="flex min-h-9 items-center gap-2 text-sm">
            <input type="checkbox" checked={data.memberships.some(item => item.employeeId === employee && item.departmentId === department.id)}
              onChange={event => void save({ kind: 'membership', value: {
                employeeId: employee, departmentId: department.id, assigned: event.target.checked,
              } })} />
            {department.companyId} · {department.name}
          </label>)}
        </>}
      </section>
    </fieldset>}
  </details>;
}
