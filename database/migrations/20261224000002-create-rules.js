"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(q, S) {
    await q.sequelize.transaction(async (transaction) => {
      const now = { type: S.DATE, allowNull: false, defaultValue: S.fn("now") };
      await q.createTable(
        "settings",
        {
          key: { type: S.STRING(60), primaryKey: true },
          value: { type: S.JSONB, allowNull: true },
          updated_at: now,
        },
        { transaction },
      );
      await q.createTable(
        "states",
        {
          code: { type: S.CHAR(2), primaryKey: true },
          name: { type: S.STRING(40), allowNull: false },
          timezone: { type: S.STRING(60), allowNull: false },
          served: { type: S.BOOLEAN, allowNull: false, defaultValue: false },
        },
        { transaction },
      );
      await q.createTable(
        "blocked_banks",
        {
          id: {
            type: S.UUID,
            primaryKey: true,
            defaultValue: S.literal("gen_random_uuid()"),
          },
          name: { type: S.STRING(120), allowNull: false },
          routing_numbers: {
            type: S.ARRAY(S.STRING(9)),
            allowNull: false,
            defaultValue: [],
          },
          active: { type: S.BOOLEAN, allowNull: false, defaultValue: true },
          created_at: now,
          updated_at: now,
        },
        { transaction },
      );
      await q.createTable(
        "consent_texts",
        {
          id: {
            type: S.UUID,
            primaryKey: true,
            defaultValue: S.literal("gen_random_uuid()"),
          },
          key: { type: S.ENUM("application", "marketing"), allowNull: false },
          version: { type: S.STRING(40), allowNull: false },
          body: { type: S.TEXT, allowNull: false },
          created_at: now,
        },
        { transaction },
      );
      await q.addConstraint("consent_texts", {
        type: "unique",
        fields: ["key", "version"],
        name: "consent_texts_key_version",
        transaction,
      });
    });
  },
  async down(q) {
    for (const t of ["consent_texts", "blocked_banks", "states", "settings"])
      await q.dropTable(t);
    await q.sequelize.query('DROP TYPE IF EXISTS "enum_consent_texts_key"');
  },
};
