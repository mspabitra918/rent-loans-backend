"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(q) {
    await q.sequelize.query(`
      UPDATE "settings"
      SET "value" = '500'::jsonb, "updated_at" = NOW()
      WHERE "key" = 'loanStep'
    `);
  },
  async down(q) {
    await q.sequelize.query(`
      UPDATE "settings"
      SET "value" = '100'::jsonb, "updated_at" = NOW()
      WHERE "key" = 'loanStep'
    `);
  },
};
