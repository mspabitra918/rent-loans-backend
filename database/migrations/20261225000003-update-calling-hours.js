"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(q) {
    await q.sequelize.query(`
      UPDATE "settings"
      SET "value" = jsonb_set(
        jsonb_set(
          jsonb_set("value", '{days}', '[1,2,3,4,5]'::jsonb),
          '{start}', '"09:00"'::jsonb
        ),
        '{end}', '"21:00"'::jsonb
      ),
      "updated_at" = NOW()
      WHERE "key" = 'callingHours'
    `);
  },
  async down(q) {
    await q.sequelize.query(`
      UPDATE "settings"
      SET "value" = jsonb_set(
        jsonb_set(
          jsonb_set("value", '{days}', '[1,2,3,4,5]'::jsonb),
          '{start}', '"09:00"'::jsonb
        ),
        '{end}', '"18:00"'::jsonb
      ),
      "updated_at" = NOW()
      WHERE "key" = 'callingHours'
    `);
  },
};
