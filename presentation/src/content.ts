import { FileCheck2, FilePlus2, Layers3, Wrench } from 'lucide-react';

export const roles = [
  { name: 'Submitter', verb: 'Starts the request', text: 'Fills in the form, adds supporting files and submits it. If it comes back, corrects it and sends a new version.', icon: FilePlus2 },
  { name: 'Department signer', verb: 'Reviews the request', text: 'Checks the request for their department and signs it or sends it back with a reason. Other forms may include more intermediate signers.', icon: Layers3 },
  { name: 'Final approver', verb: 'Authorizes the request', text: 'Gives final authorization. Signing completes once the route’s required conditions are met.', icon: FileCheck2 },
  { name: 'Process', verb: 'Carries out the approved work', text: 'The assigned processor records the work that follows approval. The form and reason determine which processing steps are needed.', icon: Wrench },
];

export const example = {
  id: 'DEMO-AP-014',
  company: 'PEW',
  reason: 'Iqama Renewal',
  form: 'Administrative & Payment Request',
  attachment: 'Renewal supporting document',
};

export const journey = [
  { owner: 'Submitter', status: 'Draft', title: 'Prepare the request', detail: 'Select Iqama Renewal, add the supporting document, and choose from the signers and processors configured for this reason.', email: 'Email notifications begin when the request is submitted.' },
  { owner: 'Department signer', status: 'Pending department approval', title: 'Submit for department approval', detail: 'The request gets a reference. The department signer opens the request to review the form and supporting document.', email: 'The submitter gets a confirmation. The department signer gets an action email, and the final approver gets an advance notice.' },
  { owner: 'Final approver', status: 'Pending final approval', title: 'Review and give final approval', detail: 'The department signer signs. The final approver reviews and signs the same request.', email: 'The final approver gets an action email when the request reaches them.' },
  { owner: 'Process · Payment', status: 'Signing complete · Payment pending', title: 'Record the payment', detail: 'Signing is complete. The payment processor can mark the request as paid and add a payment reference.', email: 'The submitter gets a signing-complete email. The assigned payment processor gets a handoff email.' },
  { owner: 'Process · GRO', status: 'Payment recorded · GRO pending', title: 'Complete the GRO work', detail: 'Recording payment unlocks the Government Relations (GRO) step. The assigned processor marks the work as processed.', email: 'The assigned GRO processor gets a handoff email.' },
  { owner: 'Completed record', status: 'Processing complete', title: 'Return to the completed record', detail: 'Authorized users can revisit the signed document, signatures, supporting files and route history.', email: 'The submitter gets a processing-complete email.' },
];

export const management = [
  { label: 'Access rights', image: 'access', title: 'Give each employee the access they need', text: 'Choose their companies and the forms they can start. Configure signing and processing rights separately.', alt: 'PreciSign User Directory with the Access Rights dialog open' },
  { label: 'Signing routes', image: 'routes', title: 'Set who can act on each form', text: 'Configure the people eligible to sign or process requests. Administrative & Payment Request can use a different route for each reason.', alt: 'PreciSign Signing routes settings' },
  { label: 'Group View', image: 'workspace', title: 'See work across the group', text: 'Open a company view or use Group View to see the requests you can access across Precision Engineering Group.', alt: 'PreciSign dashboard with Group View and the request queue' },
  { label: 'Archive & Register', image: 'archive', title: 'Find the record when you need it', text: 'Look up a request in the register, then open it to review decisions, versions, and supporting files.', alt: 'PreciSign Document Archive and Register with search and filters' },
];
