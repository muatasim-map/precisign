import type { CompanyId } from './index';

export interface OrganizationSettings {
  departments: { id: string; companyId: CompanyId; name: string; headId: string | null }[];
  companyManagers: { companyId: CompanyId; managerId: string }[];
  reporting: { employeeId: string; managerId: string }[];
  memberships: { departmentId: string; employeeId: string }[];
}
export type OrganizationChange =
  | { kind: 'department'; value: OrganizationSettings['departments'][number] }
  | { kind: 'company-manager'; value: { companyId: CompanyId; managerId: string | null } }
  | { kind: 'reporting'; value: { employeeId: string; managerId: string | null } }
  | { kind: 'membership'; value: OrganizationSettings['memberships'][number] & { assigned: boolean } };
