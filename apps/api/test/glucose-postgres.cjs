const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const test = require('node:test');
require('reflect-metadata');
const { PrismaClient } = require('@prisma/client');
const { GlucoseService } = require('../dist/glucose/glucose.service.js');

test('concurrent retries deduplicate equivalent readings and reject conflicts in PostgreSQL', async () => {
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
    const conflictingId = randomUUID();
    const conflictingReads = [124, 125].map(value => ({
      ...reading, value, clientRequestId: conflictingId,
    }));
    const conflictResults = await Promise.allSettled(
      conflictingReads.map(input => service.create(user.id, input)),
    );
    const accepted = conflictResults.filter(result => result.status === 'fulfilled');
    const rejected = conflictResults.filter(result => result.status === 'rejected');
    assert.equal(accepted.length, 1);
    assert.equal(rejected.length, 1);
    assert.equal(rejected[0].reason.getStatus(), 409);
    const conflictingStored = await prisma.glucoseReading.findMany({
      where: { userId: user.id, clientRequestId: conflictingId },
    });
    assert.equal(conflictingStored.length, 1);
    assert.equal(conflictingStored[0].id, accepted[0].value.id);
    assert.equal(conflictingStored[0].value, accepted[0].value.value);

    const stored = await prisma.glucoseReading.findMany({ where: { userId: user.id, clientRequestId: reading.clientRequestId } });
    assert.equal(stored.length, 1);
    assert.equal(stored[0].clientRequestId, reading.clientRequestId);
    assert.equal(stored[0].id, results[0].id);
  } finally {
    await prisma.$disconnect();
  }
});
