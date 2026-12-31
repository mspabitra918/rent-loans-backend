/** Shown in the applicant's email. Keep in step with frontend/src/config/site.ts. */
const COMPANY = {
  name: 'Tilton Loans',
  phone: { display: '(747) 202-5223', e164: '+17472025223' },
  address: '126 E Jefferson St, Tipton, IN 46072',
};

const NEXT_STEPS =
  'Our team will contact you shortly to verify your details. Pre-approval is not a final approval: your loan is subject to verification and review.';

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Sent when an application is submitted and passes initial screening. */
export function confirmationEmail(
  lead: { firstName: string; reference: string; loanAmount: number },
  siteUrl: string,
): { subject: string; text: string; html: string } {
  const amount = lead.loanAmount.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
  const url = siteUrl.replace(/\/$/, '');
  const website = url.replace(/^https?:\/\//, '');
  const intro = 'Your loan application has been received and pre-approved.';

  const text = [
    'Application received',
    `Hi ${lead.firstName},`,
    intro,
    `Application ID: ${lead.reference}\nLoan Amount: ${amount}`,
    NEXT_STEPS,
    `${COMPANY.name} Support\n${COMPANY.phone.display}\n${COMPANY.address}\n${url}`,
  ].join('\n\n');

  // Email apps ignore stylesheets and modern layout, so this uses tables and inline styles.
  const row = (label: string, value: string, border = '') => `
            <tr>
              <td style="padding:14px 16px;color:#4d6058;${border}">${label}</td>
              <td align="right" style="padding:14px 16px;font-weight:bold;${border}">${escapeHtml(value)}</td>
            </tr>`;
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Application received</title>
</head>
<body style="margin:0;padding:0;background:#f5f8f6;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f8f6;">
    <tr>
      <td align="center" style="padding:24px 12px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #d9e3de;font-family:Helvetica,Arial,sans-serif;font-size:16px;line-height:1.5;color:#10241e;">
          <tr><td style="padding:20px 28px;background:#0f6a4e;color:#ffffff;font-size:20px;font-weight:bold;">${COMPANY.name}</td></tr>
          <tr><td style="padding:28px;">
            <h1 style="margin:0 0 20px;font-size:24px;line-height:1.2;">Application received</h1>
            <p style="margin:0 0 16px;">Hi ${escapeHtml(lead.firstName)},</p>
            <p style="margin:0 0 20px;">${intro}</p>
            <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #d9e3de;background:#eff5f2;font-size:16px;">${row('Application ID', lead.reference, 'border-bottom:1px solid #d9e3de;')}${row('Loan Amount', amount)}
            </table>
            <p style="margin:20px 0 0;">${NEXT_STEPS}</p>
          </td></tr>
          <tr><td style="padding:20px 28px;border-top:1px solid #d9e3de;font-size:14px;color:#4d6058;">
            <strong style="color:#10241e;">${COMPANY.name} Support</strong><br>
            <a href="tel:${COMPANY.phone.e164}" style="color:#0f6a4e;">${COMPANY.phone.display}</a><br>
            ${COMPANY.address}<br>
            <a href="${escapeHtml(url)}" style="color:#0f6a4e;">${escapeHtml(website)}</a>
          </td></tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject: `Application received – ${lead.reference}`, text, html };
}
