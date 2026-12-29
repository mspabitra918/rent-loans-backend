"use strict";

const STATUSES = [
  "New",
  "Rejected",
  "Contacted",
  "Verifying",
  "Approved",
  "Declined",
  "Funded",
  "Repaid",
  "Defaulted",
];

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
      const lead = {
        type: S.UUID,
        allowNull: false,
        references: { model: "leads", key: "id" },
        onDelete: "CASCADE",
      };
      const user = {
        type: S.UUID,
        references: { model: "users", key: "id" },
        onDelete: "SET NULL",
      };

      // Columns ending in _enc hold AES-256-GCM ciphertext; _hash columns are keyed
      // hashes used for exact lookups without decrypting.
      await q.createTable(
        "leads",
        {
          id,
          reference: { type: S.STRING(12), allowNull: false, unique: true },
          submission_id: { type: S.UUID, allowNull: false, unique: true },
          event_id: { type: S.UUID, allowNull: false, unique: true },
          status: { type: S.ENUM(...STATUSES), allowNull: false },
          reject_reason: { type: S.STRING(40) },
          first_name: { type: S.STRING(80), allowNull: false },
          last_name: { type: S.STRING(80), allowNull: false },
          email_enc: { type: S.TEXT, allowNull: false },
          email_hash: { type: S.CHAR(64), allowNull: false },
          phone_enc: { type: S.TEXT, allowNull: false },
          phone_hash: { type: S.CHAR(64), allowNull: false },
          state: { type: S.CHAR(2), allowNull: false },
          timezone: { type: S.STRING(60), allowNull: false },
          loan_amount: { type: S.INTEGER, allowNull: false },
          monthly_income_enc: { type: S.TEXT, allowNull: false },
          employment: { type: S.STRING(30), allowNull: false },
          pay_frequency: { type: S.STRING(30), allowNull: false },
          account_type: { type: S.STRING(30), allowNull: false },
          routing_enc: { type: S.TEXT, allowNull: false },
          routing_last4: { type: S.CHAR(4), allowNull: false },
          angle: {
            type: S.STRING(30),
            allowNull: false,
            defaultValue: "default",
          },
          utm: { type: S.JSONB, allowNull: false, defaultValue: {} },
          fbp: { type: S.STRING(200) },
          fbc: { type: S.STRING(600) },
          tracking_opt_out: {
            type: S.BOOLEAN,
            allowNull: false,
            defaultValue: false,
          },
          verification_choice: {
            type: S.ENUM("call_now", "call_within_5", "scheduled"),
            allowNull: false,
          },
          callback_at: { type: S.DATE },
          page_version: { type: S.STRING(40), allowNull: false },
          ip: { type: S.STRING(64) },
          user_agent: { type: S.STRING(500) },
          contacted_at: { type: S.DATE },
          verified_at: { type: S.DATE },
          approved_at: { type: S.DATE },
          declined_at: { type: S.DATE },
          funded_at: { type: S.DATE },
          repaid_at: { type: S.DATE },
          created_at: now,
          updated_at: now,
        },
        { transaction },
      );
      for (const f of [
        ["phone_hash", "created_at"],
        ["email_hash", "created_at"],
        ["status", "created_at"],
        ["created_at"],
        ["angle"],
        ["callback_at"],
      ]) {
        await q.addIndex("leads", f, { transaction });
      }
      await q.createTable(
        "lead_consents",
        {
          id,
          lead_id: lead,
          type: { type: S.ENUM("application", "marketing"), allowNull: false },
          granted: { type: S.BOOLEAN, allowNull: false },
          version: { type: S.STRING(40), allowNull: false },
          wording: { type: S.TEXT, allowNull: false },
          ip: { type: S.STRING(64) },
          user_agent: { type: S.STRING(500) },
          page_version: { type: S.STRING(40), allowNull: false },
          created_at: now,
        },
        { transaction },
      );
      await q.createTable(
        "lead_notes",
        {
          id,
          lead_id: lead,
          user_id: user,
          body: { type: S.TEXT, allowNull: false },
          created_at: now,
        },
        { transaction },
      );
      await q.createTable(
        "lead_status_history",
        {
          id,
          lead_id: lead,
          user_id: user,
          from_status: { type: S.STRING(20) },
          to_status: { type: S.STRING(20), allowNull: false },
          reason: { type: S.STRING(500) },
          created_at: now,
        },
        { transaction },
      );
      await q.createTable(
        "call_logs",
        {
          id,
          lead_id: lead,
          user_id: user,
          external_id: { type: S.STRING(120), unique: true },
          source: { type: S.ENUM("manual", "webhook"), allowNull: false },
          direction: { type: S.ENUM("inbound", "outbound"), allowNull: false },
          outcome: { type: S.STRING(20), allowNull: false },
          duration_seconds: {
            type: S.INTEGER,
            allowNull: false,
            defaultValue: 0,
          },
          started_at: { type: S.DATE, allowNull: false },
          created_at: now,
        },
        { transaction },
      );
      for (const t of [
        "lead_consents",
        "lead_notes",
        "lead_status_history",
        "call_logs",
      ])
        await q.addIndex(t, ["lead_id"], { transaction });
    });
  },
  async down(q) {
    for (const t of [
      "call_logs",
      "lead_status_history",
      "lead_notes",
      "lead_consents",
      "leads",
    ])
      await q.dropTable(t);
    for (const e of [
      "enum_leads_status",
      "enum_leads_verification_choice",
      "enum_lead_consents_type",
      "enum_call_logs_source",
      "enum_call_logs_direction",
    ]) {
      await q.sequelize.query(`DROP TYPE IF EXISTS "${e}"`);
    }
  },
};
