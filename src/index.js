#!/usr/bin/env node
/**
 * pulsedesk-reporting — CLI, що генерує SLA-звіт підтримки.
 *
 * Порядок навмисно такий: спочатку валідація env, потім усе інше.
 * Якщо REPORT_TIMEZONE нема — процес помирає до того, як прочитає фікстури.
 *
 * Usage:
 *   node src/index.js                    # JSON у stdout
 *   node src/index.js --out dist/report.json
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { loadConfig } from '../config/schema.js';
import { computeMetrics } from './metrics.js';

/**
 * Розбирає argv. Свідомо без бібліотек — єдиний прапорець.
 *
 * @param {string[]} argv
 * @returns {{ outPath: string | null }}
 */
function parseArgs(argv) {
  const index = argv.indexOf('--out');

  if (index === -1) return { outPath: null };

  const value = argv[index + 1];
  if (value === undefined || value.startsWith('--')) {
    throw new Error('--out requires a file path, e.g. --out dist/report.json');
  }

  return { outPath: value };
}

/**
 * Форматує момент часу у сконфігурованій таймзоні.
 *
 * Це єдине місце, де REPORT_TIMEZONE реально впливає на вивід — і саме тому
 * змінна обов'язкова: без неї звіт мовчки залежав би від таймзони машини.
 *
 * @param {Date} date
 * @param {string} timeZone
 * @returns {string}
 */
function formatInTimeZone(date, timeZone) {
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);

  return `${parts.replace(' ', 'T')} ${timeZone}`;
}

function main() {
  // 1. Конфіг — перший. Падаємо тут, а не в середині підрахунку.
  const config = loadConfig();
  const { outPath } = parseArgs(process.argv.slice(2));

  // 2. Фікстури лежать поруч із кодом у пакеті, тому шлях — від файлу,
  //    а не від cwd: так само працює і з розпакованого .tgz у /tmp.
  const fixturePath = join(import.meta.dirname, '..', 'fixtures', 'tickets.json');
  const tickets = JSON.parse(readFileSync(fixturePath, 'utf8'));

  const report = {
    generatedAt: formatInTimeZone(new Date(), config.timezone),
    timezone: config.timezone,
    slaTargetMinutes: config.slaTargetMinutes,
    metrics: computeMetrics(tickets, config.slaTargetMinutes),
  };

  const serialized = `${JSON.stringify(report, null, 2)}\n`;

  if (outPath === null) {
    process.stdout.write(serialized);
    return;
  }

  const absolute = resolve(outPath);
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, serialized);
  process.stderr.write(`report written to ${absolute}\n`);
}

try {
  main();
} catch (error) {
  // Конфіг-помилки — очікуваний сценарій, не баг. Друкуємо повідомлення
  // без стектрейсу, щоб verify.log читався людиною і моделлю в diagnose.
  process.stderr.write(`\n[pulsedesk-reporting] ${error instanceof Error ? error.message : String(error)}\n\n`);
  process.exit(1);
}
