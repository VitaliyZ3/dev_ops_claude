/**
 * Unit-тести на підрахунок метрик.
 *
 * Runner — вбудований `node --test` (Node 20+), нуль залежностей.
 * Тести НЕ читають env: computeMetrics — чиста функція. Це навмисно, і саме
 * тому `npm run test` зелений навіть у CI без REPORT_TIMEZONE.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import { computeMetrics } from '../src/metrics.js';

/**
 * @param {Partial<import('../src/metrics.js').Ticket>} overrides
 * @returns {import('../src/metrics.js').Ticket}
 */
function ticket(overrides) {
  return {
    id: 'PD-0000',
    priority: 'normal',
    createdAt: '2026-08-17T10:00:00Z',
    firstResponseAt: '2026-08-17T10:30:00Z',
    resolvedAt: '2026-08-17T12:00:00Z',
    ...overrides,
  };
}

describe('computeMetrics', () => {
  it('рахує середній час першої відповіді', () => {
    const metrics = computeMetrics(
      [
        ticket({ id: 'A', firstResponseAt: '2026-08-17T10:10:00Z' }), // 10 хв
        ticket({ id: 'B', firstResponseAt: '2026-08-17T10:30:00Z' }), // 30 хв
        ticket({ id: 'C', firstResponseAt: '2026-08-17T10:50:00Z' }), // 50 хв
      ],
      60
    );

    assert.equal(metrics.totalTickets, 3);
    assert.equal(metrics.respondedTickets, 3);
    assert.equal(metrics.avgFirstResponseMinutes, 30);
  });

  it('округлює середнє до одного знака після коми', () => {
    const metrics = computeMetrics(
      [
        ticket({ id: 'A', firstResponseAt: '2026-08-17T10:10:00Z' }), // 10
        ticket({ id: 'B', firstResponseAt: '2026-08-17T10:11:00Z' }), // 11
      ],
      60
    );

    assert.equal(metrics.avgFirstResponseMinutes, 10.5);
  });

  it('відносить до порушників усе, що вийшло за ціль SLA', () => {
    const metrics = computeMetrics(
      [
        ticket({ id: 'FAST', firstResponseAt: '2026-08-17T10:15:00Z' }), // 15 хв
        ticket({ id: 'SLOW', firstResponseAt: '2026-08-17T12:00:00Z' }), // 120 хв
      ],
      60
    );

    assert.equal(metrics.withinSlaCount, 1);
    assert.equal(metrics.withinSlaPercent, 50);
    assert.deepEqual(metrics.breachedTicketIds, ['SLOW']);
  });

  it('вважає рівно-на-межі відповідь такою, що вклалась у SLA', () => {
    const metrics = computeMetrics([ticket({ id: 'EDGE', firstResponseAt: '2026-08-17T11:00:00Z' })], 60);

    assert.equal(metrics.withinSlaCount, 1);
    assert.deepEqual(metrics.breachedTicketIds, []);
  });

  it('вважає тікет без відповіді порушенням, але не псує середнє', () => {
    const metrics = computeMetrics(
      [
        ticket({ id: 'ANSWERED', firstResponseAt: '2026-08-17T10:20:00Z' }), // 20 хв
        ticket({ id: 'SILENT', firstResponseAt: null, resolvedAt: null }),
      ],
      60
    );

    assert.equal(metrics.respondedTickets, 1);
    assert.equal(metrics.avgFirstResponseMinutes, 20, 'середнє рахується тільки по відповіданих');
    assert.deepEqual(metrics.breachedTicketIds, ['SILENT']);
    assert.equal(metrics.withinSlaPercent, 50);
  });

  it('групує за пріоритетом', () => {
    const metrics = computeMetrics(
      [
        ticket({ id: 'U1', priority: 'urgent', firstResponseAt: '2026-08-17T10:05:00Z' }),
        ticket({ id: 'U2', priority: 'urgent', firstResponseAt: '2026-08-17T14:00:00Z' }),
        ticket({ id: 'L1', priority: 'low', firstResponseAt: '2026-08-17T10:30:00Z' }),
      ],
      60
    );

    assert.deepEqual(metrics.byPriority, {
      urgent: { total: 2, withinSla: 1 },
      low: { total: 1, withinSla: 1 },
    });
  });

  it('не ділить на нуль на порожньому вході', () => {
    const metrics = computeMetrics([], 60);

    assert.deepEqual(metrics, {
      totalTickets: 0,
      respondedTickets: 0,
      avgFirstResponseMinutes: 0,
      withinSlaCount: 0,
      withinSlaPercent: 0,
      resolvedTickets: 0,
      avgResolutionMinutes: 0,
      medianResolutionMinutes: 0,
      unresolvedTicketIds: [],
      breachedTicketIds: [],
      byPriority: {},
    });
  });

  it('рахує час до закриття тільки по закритих тікетах', () => {
    const metrics = computeMetrics(
      [
        ticket({ id: 'A', resolvedAt: '2026-08-17T11:00:00Z' }), // 60 хв
        ticket({ id: 'B', resolvedAt: '2026-08-17T13:00:00Z' }), // 180 хв
        ticket({ id: 'OPEN', resolvedAt: null }),
      ],
      60
    );

    assert.equal(metrics.resolvedTickets, 2);
    assert.equal(metrics.avgResolutionMinutes, 120, 'відкритий тікет не бере участі в середньому');
    assert.deepEqual(metrics.unresolvedTicketIds, ['OPEN']);
  });

  it('дає медіану, стійку до одного довгого тікета', () => {
    const metrics = computeMetrics(
      [
        ticket({ id: 'A', resolvedAt: '2026-08-17T10:30:00Z' }), // 30 хв
        ticket({ id: 'B', resolvedAt: '2026-08-17T11:00:00Z' }), // 60 хв
        ticket({ id: 'LONG', resolvedAt: '2026-08-18T10:00:00Z' }), // 1440 хв
      ],
      60
    );

    assert.equal(metrics.medianResolutionMinutes, 60);
    assert.equal(metrics.avgResolutionMinutes, 510, 'середнє свідомо зміщене викидом — саме тому потрібна медіана');
  });

  it('відхиляє некоректний slaTargetMinutes', () => {
    assert.throws(() => computeMetrics([], 0), TypeError);
    assert.throws(() => computeMetrics([], Number.NaN), TypeError);
  });

  it('працює на реальних фікстурах проєкту', () => {
    const fixturePath = join(import.meta.dirname, '..', 'fixtures', 'tickets.json');
    const tickets = JSON.parse(readFileSync(fixturePath, 'utf8'));
    const metrics = computeMetrics(tickets, 60);

    assert.equal(metrics.totalTickets, 8);
    assert.equal(metrics.respondedTickets, 7);
    // Порушники: PD-1002 (90 хв), PD-1004 (90 хв), PD-1007 (без відповіді).
    assert.deepEqual(metrics.breachedTicketIds, ['PD-1002', 'PD-1004', 'PD-1007']);
    assert.equal(metrics.withinSlaCount, 5);
    assert.equal(metrics.withinSlaPercent, 62.5);
    // Закриті: 6 із 8 (PD-1004 і PD-1007 ще відкриті).
    assert.equal(metrics.resolvedTickets, 6);
    assert.deepEqual(metrics.unresolvedTicketIds, ['PD-1004', 'PD-1007']);
    assert.equal(metrics.avgResolutionMinutes, 198.3);
    assert.equal(metrics.medianResolutionMinutes, 195);
  });
});
