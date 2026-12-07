# RBAC v2 handoff

This document describes the local work in progress on `RBAC-v2`. It is a review aid, not evidence of deployment or production readiness. Inspect the current branch and working tree before relying on it. Preserve existing uncommitted and untracked work.

## Agreed product direction

- The super admin manages accounts, organization, access, signing configuration and email settings. Company route management can be delegated per company.
- A person can work in multiple companies and hold different signing or processing responsibilities. Company departments have one primary HOD. One person can lead multiple departments. Each employee has one primary reporting manager.
- Only the super admin has blanket request visibility. Other users need company access and request involvement or an explicit grant. The super admin can revoke individual request access. Former participants retain access by default, including future versions and attachments.
- A requester cannot approve their own request. A final approver is required. A configurable grant can include an employee in final approver choices for every form in a company.
- A proposed final approver replacement must accept. After acceptance, the original or replacement can sign first. The other option closes when a signature is saved.
- Existing users and explicit grants must survive migration. Organization assignments may be left unassigned until confirmed. Use synthetic data and isolated services for verification.

## Current local entry points

- Organization settings use `OrganizationPanel`, `backend/src/accountAdmin.ts` and the `organization_*` tables in `backend/src/db.ts`.
- Request visibility uses `shared/utils/routeAccess.ts`. Request-level grants and revocations use `backend/src/requestRoutes.ts` and the review screen.
- Signer eligibility and replacement use `shared/utils/signingSelection.ts` and `shared/utils/routeReplacement.ts`. Processing reassignment uses `backend/src/processorHandoffRoutes.ts`.
- Notification switches and delivery counts use `EmailNotificationsPanel`, `shared/types/emailNotifications.ts`, and the email outbox processor.

## Verification and open work

Prior local runs reported passing TypeScript, a temporary-output build, the required baseline, and focused organization, access, workflow and replacement tests. Those results describe the code at their respective run times, not a current verification of every change. Re-run checks required by `AGENTS.md` against the current tree. Inspect each integration test's isolation first and clear any remote test database settings.

Connected browser review remains open for organization management, request access, signing and processing replacements, and notification controls. Check the agreed behavior for disabled accounts and reassignment, historical records and attachments, company-scoped administration, and concurrent actions. Verify notification delivery with a mock transport and review the distinction between queued and direct recovery emails.

The full PRD remains incomplete until each agreed flow and migration is verified end to end. The current repository also contains earlier local onboarding and notification edits. Do not assume that every dirty file belongs to RBAC v2 or that any local implementation is deployed.
