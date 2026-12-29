'use strict';

// Development only: sample states and a made-up blocked bank so the form can be tried end to end.
const SAMPLE = ['TX', 'FL', 'OH'];

module.exports = {
  async up(q) {
    if (process.env.NODE_ENV === 'production') throw new Error('Demo data must not be loaded in production.');
    await q.bulkUpdate('states', { served: true }, { code: SAMPLE });
    await q.sequelize.query(`INSERT INTO blocked_banks (name, routing_numbers) VALUES ('Demo Online Bank', ARRAY['123456780'])`);
  },
  async down(q) {
    await q.bulkUpdate('states', { served: false }, { code: SAMPLE });
    await q.bulkDelete('blocked_banks', { name: 'Demo Online Bank' });
  },
};
