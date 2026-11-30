const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const test = require('node:test');
require('reflect-metadata');
const { PrismaClient } = require('@prisma/client');
const { GlucoseService } = require('../dist/glucose/glucose.service.js');

test('concurrent retries persist exactly one glucose reading in PostgreSQL', async () => {
  assert.equal(process.env.DIABETA_POSTGRES_TEST, '1');
  const prisma = new PrismaClient();
  const service = new GlucoseService(prisma);
  try {
    const user = await prisma.user.create({
      data: { email: `${randomUUID()}@example.invalid`, passwordHash: 'fixture' },
    });
    const reading = {
      clientRequestId: randomUUID(),
      value: 123,
      recordedAt: '2026-01-01T12:00:00.000Z',
    };
    const results = await Promise.all(
      Array.from({ length: 8 }, () => service.create(user.id, reading)),
    );
    for (const result of results) assert.deepEqual(result, results[0]);
    const stored = await prisma.glucoseReading.findMany({ where: { userId: user.id } });
    assert.equal(stored.length, 1);
    assert.equal(stored[0].clientRequestId, reading.clientRequestId);
    assert.equal(stored[0].id, results[0].id);
  } finally {
    await prisma.$disconnect();
  }
});
