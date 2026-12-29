"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(q, S) {
    await q.sequelize.transaction(async (transaction) => {
      const now = { type: S.DATE, allowNull: false, defaultValue: S.fn("now") };
      const id = {
        type: S.UUID,
        primaryKey: true,
        defaultValue: S.literal("gen_random_uuid()"),
      };
      await q.createTable(
        "otp_codes",
        {
          id,
          phone_hash: { type: S.CHAR(64), allowNull: false },
          code_hash: { type: S.CHAR(64), allowNull: false },
          attempts: { type: S.INTEGER, allowNull: false, defaultValue: 0 },
          expires_at: { type: S.DATE, allowNull: false },
          verified_at: { type: S.DATE },
          used_at: { type: S.DATE },
          created_at: now,
        },
        { transaction },
      );
      await q.addIndex("otp_codes", ["phone_hash", "created_at"], {
        transaction,
      });
      // Do-not-call and SMS opt-outs. Kept when leads are purged.
      await q.createTable(
        "suppressions",
        {
          id,
          phone_hash: { type: S.CHAR(64), allowNull: false, unique: true },
          phone_last4: { type: S.CHAR(4), allowNull: false },
          do_not_call: {
            type: S.BOOLEAN,
            allowNull: false,
            defaultValue: false,
          },
          sms_opt_out: {
            type: S.BOOLEAN,
            allowNull: false,
            defaultValue: false,
          },
          reason: { type: S.STRING(300) },
          created_at: now,
          updated_at: now,
        },
        { transaction },
      );
      // Outbox: written in the same transaction as the lead, then delivered with retries.
      await q.createTable(
        "jobs",
        {
          id,
          lead_id: {
            type: S.UUID,
            references: { model: "leads", key: "id" },
            onDelete: "CASCADE",
          },
          type: { type: S.STRING(40), allowNull: false },
          dedupe_key: { type: S.STRING(160), unique: true },
          payload: { type: S.JSONB, allowNull: false, defaultValue: {} },
          status: {
            type: S.ENUM("pending", "sent", "failed", "skipped"),
            allowNull: false,
            defaultValue: "pending",
          },
          attempts: { type: S.INTEGER, allowNull: false, defaultValue: 0 },
          next_attempt_at: now,
          last_error: { type: S.STRING(500) },
          created_at: now,
          updated_at: now,
        },
        { transaction },
      );
      await q.addIndex("jobs", ["status", "next_attempt_at"], { transaction });
      await q.addIndex("jobs", ["lead_id"], { transaction });
    });
  },
  async down(q) {
    for (const t of ["jobs", "suppressions", "otp_codes"]) await q.dropTable(t);
    await q.sequelize.query('DROP TYPE IF EXISTS "enum_jobs_status"');
  },
};
