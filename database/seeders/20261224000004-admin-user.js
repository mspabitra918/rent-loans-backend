"use strict";

const { randomBytes, scryptSync } = require("crypto");

module.exports = {
  async up(q) {
    const email = (process.env.SEED_ADMIN_EMAIL || "").trim().toLowerCase();
    const password = process.env.SEED_ADMIN_PASSWORD || "";
    if (!email || password.length < 12)
      throw new Error(
        "Set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD (12+ characters) before seeding.",
      );
    const salt = randomBytes(16);
    const hash = scryptSync(password, salt, 64, {
      N: 32768,
      r: 8,
      p: 1,
      maxmem: 64 * 1024 * 1024,
    });
    await q.bulkInsert("users", [
      {
        email,
        name: "Admin",
        role: "admin",
        password_hash: `${salt.toString("hex")}:${hash.toString("hex")}`,
      },
    ]);
  },
  down: (q) =>
    q.bulkDelete("users", {
      email: (process.env.SEED_ADMIN_EMAIL || "").trim().toLowerCase(),
    }),
};
