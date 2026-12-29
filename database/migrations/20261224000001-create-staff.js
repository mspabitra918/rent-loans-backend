"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(q, S) {
    await q.sequelize.transaction(async (transaction) => {
      const now = { type: S.DATE, allowNull: false, defaultValue: S.fn("now") };
      await q.createTable(
        "users",
        {
          id: {
            type: S.UUID,
            primaryKey: true,
            defaultValue: S.literal("gen_random_uuid()"),
          },
          email: { type: S.STRING(254), allowNull: false, unique: true },
          name: { type: S.STRING(120), allowNull: false },
          role: {
            type: S.ENUM("admin", "caller", "underwriter"),
            allowNull: false,
          },
          password_hash: { type: S.STRING(255), allowNull: false },
          totp_secret_enc: { type: S.TEXT },
          totp_enabled: {
            type: S.BOOLEAN,
            allowNull: false,
            defaultValue: false,
          },
          totp_last_step: { type: S.BIGINT },
          active: { type: S.BOOLEAN, allowNull: false, defaultValue: true },
          failed_attempts: {
            type: S.INTEGER,
            allowNull: false,
            defaultValue: 0,
          },
          locked_until: { type: S.DATE },
          session_version: {
            type: S.INTEGER,
            allowNull: false,
            defaultValue: 1,
          },
          last_login_at: { type: S.DATE },
          created_at: now,
          updated_at: now,
        },
        { transaction },
      );
      await q.createTable(
        "audit_logs",
        {
          id: { type: S.BIGINT, primaryKey: true, autoIncrement: true },
          user_id: {
            type: S.UUID,
            references: { model: "users", key: "id" },
            onDelete: "SET NULL",
          },
          action: { type: S.STRING(80), allowNull: false },
          target: { type: S.STRING(120) },
          details: { type: S.JSONB },
          ip: { type: S.STRING(64) },
          created_at: now,
        },
        { transaction },
      );
      await q.addIndex("audit_logs", ["created_at"], { transaction });
    });
  },
  async down(q) {
    await q.dropTable("audit_logs");
    await q.dropTable("users");
    await q.sequelize.query('DROP TYPE IF EXISTS "enum_users_role"');
    // All seeded tables are gone by now. Clear the seed history too, or db:seed would silently skip every file.
    await q.sequelize.query('DROP TABLE IF EXISTS "SequelizeData"');
  },
};
