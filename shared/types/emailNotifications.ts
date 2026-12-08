export const emailNotificationGroups = {
  Accounts: {
    PASSWORD_RESET_REQUESTED: 'Employee requested a password reset',
    SUPER_ADMIN_PASSWORD_RESET: 'Super admin password reset link',
    ACCOUNT_CREATED: 'New account created',
    ACCOUNT_ACCESS_READY: 'First company access granted',
  },
  Requests: {
    REQUEST_SUBMITTED: 'Request submitted',
    ROUTE_COMPLETED: 'Signing completed',
  },
  'Signing and processing': {
    ACTION_REQUIRED: 'Signature required',
    UPCOMING_FINAL_APPROVER_NOTICE: 'Upcoming final approval',
    UPCOMING_SIGNER_NOTICE: 'Upcoming signature',
    PROCESSOR_HANDOFF: 'Ready for processing',
    PROCESSING_COMPLETED: 'Processing completed',
    REPLACEMENT_PROPOSED: 'Final approver replacement proposed',
    REPLACEMENT_DECLINED: 'Final approver replacement declined',
    REPLACEMENT_RESOLVED: 'Final approval signed after replacement proposal',
  },
} as const;

export interface EmailNotificationSettings {
  disabled: string[];
  delivery: { event: string; status: string; count: number }[];
}
