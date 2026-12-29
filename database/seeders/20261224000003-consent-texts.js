"use strict";

const version = "draft-2026-12-24";

module.exports = {
  up: (q) =>
    q.bulkInsert("consent_texts", [
      {
        key: "application",
        version,
        body: "I agree that [Company legal name] may call and text me at the mobile number I gave about this loan application, including by automated technology or prerecorded message. Message and data rates may apply. Message frequency varies. I can reply STOP to end texts.",
      },
      {
        key: "marketing",
        version,
        body: "Optional: I agree that [Company legal name] may call and text me at the mobile number I gave with marketing offers, including by automated technology or prerecorded message. My consent is not a condition of getting a loan. Message and data rates may apply. I can reply STOP to end texts.",
      },
    ]),
  down: (q) => q.bulkDelete("consent_texts", { version }),
};
