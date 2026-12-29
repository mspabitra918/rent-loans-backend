export type Role = 'admin' | 'caller' | 'underwriter';
export type ConsentKey = 'application' | 'marketing';
export type JobStatus = 'pending' | 'sent' | 'failed' | 'skipped';
export type VerificationChoice = 'call_now' | 'call_within_5' | 'scheduled';
export type CallOutcome = 'answered' | 'no_answer' | 'voicemail' | 'wrong_number';

export const ROLES: Role[] = ['admin', 'caller', 'underwriter'];
export const STATUSES = ['New', 'Rejected', 'Contacted', 'Verifying', 'Approved', 'Declined', 'Funded', 'Repaid', 'Defaulted'] as const;
export type LeadStatus = (typeof STATUSES)[number];

export const ANGLES = ['payday', 'deposit', 'newplace', 'check', 'steps'];
export const VERIFICATION_CHOICES: VerificationChoice[] = ['call_now', 'call_within_5', 'scheduled'];
export const CALL_OUTCOMES: CallOutcome[] = ['answered', 'no_answer', 'voicemail', 'wrong_number'];

export const EMPLOYMENT_TYPES = [
  { value: 'full_time', label: 'Full-time' },
  { value: 'part_time', label: 'Part-time' },
  { value: 'self_employed', label: 'Self-employed or gig work' },
  { value: 'benefits', label: 'Benefits or retirement income' },
  { value: 'not_employed', label: 'Not employed' },
];
export const PAY_FREQUENCIES = [
  { value: 'weekly', label: 'Every week' },
  { value: 'biweekly', label: 'Every 2 weeks' },
  { value: 'semimonthly', label: 'Twice a month' },
  { value: 'monthly', label: 'Once a month' },
];
export const ACCOUNT_TYPES = [
  { value: 'checking', label: 'Checking account' },
  { value: 'savings', label: 'Savings account' },
  { value: 'online_bank', label: 'Online bank or banking app' },
  { value: 'prepaid', label: 'Prepaid card' },
];

/** Who may move a lead from one status to the next. Admins may make any listed move. */
const TRANSITIONS: Record<LeadStatus, Partial<Record<LeadStatus, Role[]>>> = {
  New: { Contacted: ['caller', 'underwriter'], Declined: ['underwriter'] },
  Rejected: { New: [] },
  Contacted: { Verifying: ['caller', 'underwriter'], Declined: ['underwriter'] },
  Verifying: { Approved: ['underwriter'], Declined: ['underwriter'] },
  Approved: { Funded: ['underwriter'], Declined: ['underwriter'] },
  Declined: { Verifying: [] },
  Funded: { Repaid: ['underwriter'], Defaulted: ['underwriter'] },
  Repaid: {},
  Defaulted: { Repaid: ['underwriter'] },
};

export function allowedStatuses(from: LeadStatus, role: Role, verified: boolean): LeadStatus[] {
  return (Object.entries(TRANSITIONS[from]) as [LeadStatus, Role[]][])
    .filter(([to, roles]) => (role === 'admin' || roles.includes(role)) && (to !== 'Approved' || verified))
    .map(([to]) => to);
}
