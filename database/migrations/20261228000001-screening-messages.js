"use strict";

const OLD_DUPLICATE =
  "We already have a recent application with this phone number or email. There is no need to apply again.";
const NEW_DUPLICATE =
  "We received an application with this phone number or email in the last {{days}} days. If you would like to apply, please contact customer service.";
const PREPAID =
  "We cannot lend to prepaid cards, so we cannot take this application further.";

const setDuplicate = (q, from, to) =>
  q.sequelize.query(
    `UPDATE "settings" SET "value" = jsonb_set("value", '{duplicate}', to_jsonb(CAST(:to AS text))), "updated_at" = NOW()
     WHERE "key" = 'rejectionMessages' AND "value"->>'duplicate' = :from`,
    { replacements: { from, to } },
  );
const setWindow = (q, from, to) =>
  q.sequelize.query(
    `UPDATE "settings" SET "value" = to_jsonb(CAST(:to AS int)), "updated_at" = NOW()
     WHERE "key" = 'duplicateWindowDays' AND "value" = to_jsonb(CAST(:from AS int))`,
    { replacements: { from, to } },
  );

// Values already changed in the admin panel are kept.
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(q) {
    await setWindow(q, 30, 60);
    await setDuplicate(q, OLD_DUPLICATE, NEW_DUPLICATE);
    await q.sequelize.query(
      `UPDATE "settings" SET "value" = jsonb_build_object('prepaid', CAST(:prepaid AS text)) || "value", "updated_at" = NOW()
       WHERE "key" = 'rejectionMessages'`,
      { replacements: { prepaid: PREPAID } },
    );
  },
  async down(q) {
    await setWindow(q, 60, 30);
    await setDuplicate(q, NEW_DUPLICATE, OLD_DUPLICATE);
    await q.sequelize.query(
      `UPDATE "settings" SET "value" = "value" - 'prepaid', "updated_at" = NOW() WHERE "key" = 'rejectionMessages'`,
    );
  },
};
