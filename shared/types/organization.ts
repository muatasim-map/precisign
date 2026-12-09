import type { CompanyId } from './index';

export type DepartmentPosition = 'employee' | 'manager';
export type DepartmentAssignment = { departmentId: string; position: DepartmentPosition };
export interface EmployeeOrganization {
  departments: DepartmentAssignment[];
  managerId: string | null;
}
export interface EmployeeOrganizationUpdate {
  previous: EmployeeOrganization;
  next: EmployeeOrganization;
}

export interface OrganizationSettings {
  departments: { id: string; companyId: CompanyId; name: string; headId: string | null }[];
  companyManagers: { companyId: CompanyId; managerId: string }[];
  reporting: { employeeId: string; managerId: string }[];
  memberships: (DepartmentAssignment & { employeeId: string })[];
}
export type OrganizationChange =
  | { kind: 'department'; value: OrganizationSettings['departments'][number] }
  | { kind: 'company-manager'; value: { companyId: CompanyId; managerId: string | null } }
  | { kind: 'reporting'; value: { employeeId: string; managerId: string | null } }
  | { kind: 'membership'; value: { departmentId: string; employeeId: string; assigned: boolean } };
