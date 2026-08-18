/**
 * Підрахунок SLA-метрик.
 *
 * Свідомо чистий модуль: не читає env, не чіпає файли, не викликає Date.now().
 * Завдяки цьому unit-тести детерміновані, а `npm run test` не потребує
 * REPORT_TIMEZONE — саме тому в CI падає лише крок, який РЕАЛЬНО запускає
 * застосунок (smoke), а не тести.
 */

/**
 * @typedef {object} Ticket
 * @property {string} id
 * @property {'urgent' | 'high' | 'normal' | 'low'} priority
 * @property {string} createdAt              ISO-8601
 * @property {string | null} firstResponseAt ISO-8601, null = відповіді ще не було
 * @property {string | null} resolvedAt      ISO-8601, null = ще не закритий
 */

/**
 * @typedef {object} PriorityBreakdown
 * @property {number} total
 * @property {number} withinSla
 */

/**
 * @typedef {object} Metrics
 * @property {number} totalTickets
 * @property {number} respondedTickets       скільки тікетів узагалі мають першу відповідь
 * @property {number} avgFirstResponseMinutes середнє по відповіданих, 1 знак після коми
 * @property {number} withinSlaCount
 * @property {number} withinSlaPercent        відсоток від ВСІХ тікетів, 1 знак після коми
 * @property {string[]} breachedTicketIds     порушники SLA + ті, що досі без відповіді
 * @property {Record<string, PriorityBreakdown>} byPriority
 */

/**
 * Округлення до одного знака після коми.
 *
 * @param {number} value
 * @returns {number}
 */
function round1(value) {
  return Math.round(value * 10) / 10;
}

/**
 * Різниця між двома ISO-мітками у хвилинах.
 *
 * @param {string} fromIso
 * @param {string} toIso
 * @returns {number}
 */
function minutesBetween(fromIso, toIso) {
  const from = Date.parse(fromIso);
  const to = Date.parse(toIso);

  if (Number.isNaN(from) || Number.isNaN(to)) {
    throw new Error(`Cannot compute duration between ${fromIso} and ${toIso}: unparsable timestamp.`);
  }

  return (to - from) / 60_000;
}

/**
 * Рахує SLA-метрики по масиву тікетів.
 *
 * Тікет без першої відповіді вважається порушенням SLA — це навмисно
 * песимістична політика: «ще не відповіли» не має виглядати краще за
 * «відповіли із запізненням».
 *
 * @param {Ticket[]} tickets
 * @param {number} slaTargetMinutes
 * @returns {Metrics}
 */
export function computeMetrics(tickets, slaTargetMinutes) {
  if (!Array.isArray(tickets)) {
    throw new TypeError('computeMetrics: tickets must be an array.');
  }

  if (!Number.isFinite(slaTargetMinutes) || slaTargetMinutes <= 0) {
    throw new TypeError('computeMetrics: slaTargetMinutes must be a positive number.');
  }

  /** @type {number[]} */
  const responseTimes = [];
  /** @type {string[]} */
  const breachedTicketIds = [];
  /** @type {Record<string, PriorityBreakdown>} */
  const byPriority = {};

  for (const ticket of tickets) {
    const bucket = byPriority[ticket.priority] ?? { total: 0, withinSla: 0 };
    bucket.total += 1;

    const withinSla =
      ticket.firstResponseAt !== null &&
      minutesBetween(ticket.createdAt, ticket.firstResponseAt) <= slaTargetMinutes;

    if (ticket.firstResponseAt !== null) {
      responseTimes.push(minutesBetween(ticket.createdAt, ticket.firstResponseAt));
    }

    if (withinSla) {
      bucket.withinSla += 1;
    } else {
      breachedTicketIds.push(ticket.id);
    }

    byPriority[ticket.priority] = bucket;
  }

  const totalTickets = tickets.length;
  const withinSlaCount = totalTickets - breachedTicketIds.length;
  const sumResponse = responseTimes.reduce((acc, value) => acc + value, 0);

  return {
    totalTickets,
    respondedTickets: responseTimes.length,
    avgFirstResponseMinutes: responseTimes.length === 0 ? 0 : round1(sumResponse / responseTimes.length),
    withinSlaCount,
    withinSlaPercent: totalTickets === 0 ? 0 : round1((withinSlaCount / totalTickets) * 100),
    breachedTicketIds,
    byPriority,
  };
}
