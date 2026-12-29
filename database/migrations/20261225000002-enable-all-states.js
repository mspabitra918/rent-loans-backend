"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(q) {
    await q.sequelize.query('UPDATE "states" SET "served" = TRUE');
  },
  async down(q) {
    await q.sequelize.query('UPDATE "states" SET "served" = FALSE');
  },
};
