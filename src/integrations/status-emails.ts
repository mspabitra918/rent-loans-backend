import type { LeadStatus } from "../common/constants";

type Email = {
  subject: string;
  body: string;
};

/** Sent when an application is submitted and successfully passes initial screening. */
export const CONFIRMATION_EMAIL: Email = {
  subject: "Loan Application Received – {{reference}}",
  body: `Dear Applicant,

Thank you for choosing us for your financial needs.

We are pleased to confirm that we have successfully received your loan application for {{amount}}.

Our team will review your application and contact you shortly to discuss the next steps. Please keep your phone available, as we may need to speak with you to complete the verification process.

Please note that receiving this confirmation does not guarantee loan approval. All applications are subject to further review and verification.

Thank you for your interest and trust.

Best regards,
Customer Support Team`,
};

/** Sent when the applicant's loan application status changes. */
export const STATUS_EMAILS: Record<LeadStatus, Email> = {
  // Only reached when staff reopen a rejected application.
  New: {
    subject: "Loan Application Reopened – {{reference}}",
    body: `Dear Applicant,

Your loan application has been successfully reopened.

Our team will review your application and contact you regarding the next steps.

Thank you for your continued interest.

Best regards,
Customer Support Team`,
  },

  Rejected: {
    subject: "Update Regarding Your Loan Application – {{reference}}",
    body: `Dear Applicant,

Thank you for your interest in our loan services.

Unfortunately, we are unable to proceed with your application at this time.

{{reason}}

If you have any questions or require further clarification, please contact our support team.

Best regards,
Customer Support Team`,
  },

  Contacted: {
    subject: "Follow-Up on Your Loan Application – {{reference}}",
    body: `Dear Applicant,

Thank you for taking the time to speak with our team regarding your loan application.

We appreciate your cooperation. Our team will review the information discussed and keep you informed about the next steps.

Should we require any additional information, we will contact you.

Best regards,
Customer Support Team`,
  },

  Verifying: {
    subject: "Loan Application Under Verification – {{reference}}",
    body: `Dear Applicant,

Your loan application is currently undergoing verification.

Our team is carefully reviewing the information and documents provided. If any additional details or documentation are required, we will contact you.

We appreciate your patience and cooperation throughout this process.

Best regards,
Customer Support Team`,
  },

  Approved: {
    subject:
      "Congratulations! Your Loan Application Has Been Approved – {{reference}}",
    body: `Dear Applicant,

We are pleased to inform you that your loan application has been approved.

Our team will contact you shortly to guide you through the remaining formalities and explain the next steps before the funds are disbursed.

Please note that approval does not mean the funds have already been transferred.

Thank you for choosing us.

Best regards,
Customer Support Team`,
  },

  Declined: {
    subject: "Important Update on Your Loan Application – {{reference}}",
    body: `Dear Applicant,

Thank you for considering us for your financial needs.

After carefully reviewing your loan application, we regret to inform you that we are unable to approve your application at this time.

We appreciate your understanding and the opportunity to consider your application.

If you have any questions, please contact our support team.

Best regards,
Customer Support Team`,
  },

  Funded: {
    subject: "Loan Disbursement Completed – {{reference}}",
    body: `Dear Applicant,

We are pleased to confirm that your loan has been successfully funded.

The funds have been sent to your registered bank account. Depending on your bank's processing time, it may take some time for the amount to appear in your account.

If the funds are not reflected within the expected processing period, please contact our support team.

Thank you for choosing us.

Best regards,
Customer Support Team`,
  },

  Repaid: {
    subject: "Loan Fully Repaid – {{reference}}",
    body: `Dear Applicant,

We are pleased to confirm that your loan has been marked as fully repaid.

Thank you for fulfilling your repayment obligations and for choosing our services.

We appreciate your trust and look forward to serving you again in the future.

Best regards,
Customer Support Team`,
  },

  Defaulted: {
    subject:
      "Action Required: Important Update Regarding Your Loan – {{reference}}",
    body: `Dear Applicant,

We would like to inform you that the status of your loan account has been updated and requires your attention.

Please contact our support team as soon as possible to discuss your account status and the available next steps.

We encourage you to address this matter promptly.

Best regards,
Customer Support Team`,
  },
};
