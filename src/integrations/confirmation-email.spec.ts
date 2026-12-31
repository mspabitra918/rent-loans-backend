import { confirmationEmail } from './confirmation-email';

const lead = { firstName: 'Pabitra', reference: 'RL-ABCD2345', loanAmount: 10000 };

test('the confirmation email shows the application and contact details', () => {
  const { subject, text, html } = confirmationEmail(lead, 'https://loans.test/');
  expect(subject).toContain('RL-ABCD2345');
  for (const part of ['Hi Pabitra,', 'RL-ABCD2345', '$10,000.00', '(747) 202-5223', '126 E Jefferson St', 'https://loans.test']) {
    expect(text).toContain(part);
    expect(html).toContain(part);
  }
});

test('a name cannot add HTML to the email', () => {
  const { html } = confirmationEmail({ ...lead, firstName: '<a href="x">' }, 'https://loans.test');
  expect(html).not.toContain('<a href="x">');
});
