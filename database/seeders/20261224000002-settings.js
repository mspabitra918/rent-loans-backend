"use strict";

// Working defaults. Loan limits, hours and messages must be confirmed by the lending team and legal.
const SETTINGS = {
  duplicateWindowDays: 60,
  loanMin: 2000,
  loanMax: 50000,
  loanStep: 500,
  callingHours: {
    timezone: "America/Chicago",
    days: [1, 2, 3, 4, 5],
    start: "09:00",
    end: "21:00",
  },
  retentionDays: null,
  declineNotice: {
    enabled: false,
    subject: "[Decline notice subject]",
    body: "[Decline notice wording from the lending team]",
  },
  rejectionMessages: {
    bank: "We cannot lend to accounts at this bank, so we cannot take this application further.",
    prepaid:
      "We cannot lend to prepaid cards, so we cannot take this application further.",
    duplicate:
      "We received an application with this phone number or email in the last {{days}} days. If you would like to apply, please contact customer service.",
  },
};

module.exports = {
  up: (q) =>
    q.bulkInsert(
      "settings",
      Object.entries(SETTINGS).map(([key, value]) => ({
        key,
        value: JSON.stringify(value),
      })),
    ),
  down: (q) => q.bulkDelete("settings", {}),
};
