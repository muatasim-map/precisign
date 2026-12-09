import { useId, useState } from 'react';
import type { DepartmentAssignment, EmployeeOrganization, OrganizationSettings } from '../../../../shared/types/organization';
import { INITIAL_COMPANIES } from '../../data/seedData';
import type { AccountDirectoryEntry } from '../../services/repository';
import type { CompanyId } from '../../types';

const control = 'workspace-control min-h-10 w-full px-3 text-sm';

export function EmployeeOrganizationFields({ account, accounts, settings, value, onChange, disabled }: {
  account: AccountDirectoryEntry;
  accounts: AccountDirectoryEntry[];
  settings: OrganizationSettings;
  value: EmployeeOrganization;
  onChange: (next: EmployeeOrganization) => void;
  disabled: boolean;
}) {
  const [company, setCompany] = useState<CompanyId>(account.companyGrants?.[0] ?? account.companyId ?? 'PEW');
  const [adding, setAdding] = useState(false);
  const fieldId = useId();
  const departments = settings.departments.filter(item => item.companyId === company);
  const assignments = value.departments.filter(item => departments.some(dept => dept.id === item.departmentId));
  const isGM = settings.companyManagers.some(item => item.companyId === company && item.managerId === account.id);
  const available = departments.filter(item => !assignments.some(assignment => assignment.departmentId === item.id));

  function changeAssignment(previous: string | undefined, next?: DepartmentAssignment) {
    const departments = previous === undefined ? [...value.departments, ...(next ? [next] : [])]
      : value.departments.flatMap(item => item.departmentId === previous ? (next ? [next] : []) : [item]);
    onChange({ ...value, departments });
    setAdding(false);
  }

  return <fieldset disabled={disabled} className="space-y-3 rounded-lg border border-workspace-line p-3">
    <legend className="px-1 text-sm font-semibold">Department & position</legend>
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="preci-field"><label htmlFor={fieldId + '-company'}>Department company</label>
        <select id={fieldId + '-company'} className={control} value={company} onChange={event => { setCompany(event.target.value as CompanyId); setAdding(false); }}>
          {INITIAL_COMPANIES.map(item => <option key={item.id} value={item.id}>{item.code} · {item.name}</option>)}
        </select>
      </div>
      <div className="preci-field"><label htmlFor={fieldId + '-manager'}>Reports to</label>
        <select id={fieldId + '-manager'} className={control} value={value.managerId ?? ''} onChange={event => onChange({ ...value, managerId: event.target.value || null })}>
          <option value="">Unassigned</option>
          {accounts.filter(person => person.id !== account.id && (!person.isDisabled || person.id === value.managerId)).map(person =>
            <option key={person.id} value={person.id} disabled={person.isDisabled}>{person.name} · {person.email}</option>)}
        </select>
      </div>
    </div>
    {isGM && <p className="text-sm text-workspace-muted">General Manager for {company} · assigned in Department Master</p>}
    {!departments.length && <p className="text-sm text-workspace-muted">Add a {company} department in Department Master to assign it here.</p>}
    {(adding || !assignments.length ? [...assignments, undefined] : assignments).map((assignment, index) => {
      const department = departments.find(item => item.id === assignment?.departmentId);
      const isHead = department?.headId === account.id;
      const position = assignment?.position ?? 'employee';
      const labelSuffix = assignments.length > 1 || adding ? ` ${index + 1}` : '';
      return <div key={assignment?.departmentId ?? 'new'} className="grid gap-3 sm:grid-cols-2">
        <div className="preci-field"><label htmlFor={fieldId + '-department-' + index}>Department{labelSuffix}</label>
          <select id={fieldId + '-department-' + index} className={control} value={assignment?.departmentId ?? ''} onChange={event => {
            const departmentId = event.target.value;
            changeAssignment(assignment?.departmentId, departmentId ? { departmentId, position: 'employee' } : undefined);
          }}>
            <option value="">Unassigned</option>
            {departments.filter(item => item.id === assignment?.departmentId || available.includes(item)).map(item =>
              <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </div>
        <div className="preci-field"><label htmlFor={fieldId + '-position-' + index}>Position{labelSuffix}</label>
          <select id={fieldId + '-position-' + index} className={control} value={isHead ? 'head' : isGM ? 'gm' : assignment ? position : ''} disabled={!assignment || isHead || isGM}
            onChange={event => {
              if (assignment) changeAssignment(assignment.departmentId, { ...assignment, position: event.target.value === 'manager' ? 'manager' : 'employee' });
            }}>
            {!assignment && <option value="">Unassigned</option>}
            {isGM && <option value="gm">General Manager</option>}
            {isHead && <option value="head">Department Head</option>}
            <option value="employee">Employee</option>
            <option value="manager">Manager</option>
          </select>
        </div>
      </div>;
    })}
    {assignments.length > 0 && available.length > 0 && !adding && <button type="button" className="preci-link min-h-9 text-sm" onClick={() => setAdding(true)}>Add another department</button>}
    {assignments.length === 0 && account.department && <p className="text-sm text-workspace-muted">Current profile department: {account.department}</p>}
  </fieldset>;
}
