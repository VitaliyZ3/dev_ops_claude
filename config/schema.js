/**
 * Startup-валідація змінних середовища.
 *
 * Правило з лекції: конфіг перевіряється ОДИН раз при старті, до будь-яких
 * обчислень. Якщо чогось бракує — падаємо одразу з повідомленням, у якому є
 * назва змінної, причина і приклад значення. Не «TypeError: undefined» через
 * три модулі вниз по стеку.
 *
 * Без зовнішніх залежностей: голий JS + вбудований Intl.
 */

import { existsSync } from 'node:fs';

/**
 * Порожні рядки — це теж «нема». `REPORT_TIMEZONE=` у workflow YAML не має
 * рахуватись за задане значення.
 *
 * @param {string | undefined} value
 * @returns {value is string}
 */
function isPresent(value) {
  return typeof value === 'string' && value.trim() !== '';
}

/**
 * Перевіряє, що рядок — валідна IANA timezone.
 *
 * Замість списку зон покладаємось на сам Intl: невідома зона кидає RangeError.
 * Так ловляться і опечатки ("Europe/Kyev"), і зони, яких нема в цій збірці ICU.
 *
 * @param {string} timeZone
 * @returns {boolean}
 */
function isValidTimeZone(timeZone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Dev-зручність: підтягнути .env, якщо він є.
 *
 * Свідомо НЕ перетираємо вже задані змінні — реальне середовище (CI, docker,
 * export у шелі) завжди має пріоритет над файлом. Через це поведінка
 * однакова локально і в CI, і немає питання «а що переможе?».
 */
function loadDotEnvIfNeeded() {
  if (isPresent(process.env.REPORT_TIMEZONE)) return;
  if (!existsSync('.env')) return;
  process.loadEnvFile('.env'); // вбудоване в Node 20.12+/22, dotenv не потрібен
}

/**
 * @typedef {object} AppConfig
 * @property {string} timezone         IANA timezone для форматування звіту
 * @property {number} slaTargetMinutes Ціль першої відповіді у хвилинах
 */

/**
 * Читає і валідує env. Кидає Error з людським текстом при першій же проблемі.
 *
 * @returns {AppConfig}
 */
export function loadConfig() {
  loadDotEnvIfNeeded();

  const timezone = process.env.REPORT_TIMEZONE;

  if (!isPresent(timezone)) {
    throw new Error(
      'Missing required environment variable REPORT_TIMEZONE.\n' +
        '  Why: звіт форматує часові мітки у явній таймзоні, дефолт заборонений — ' +
        'інакше той самий вхід дає різний вивід на різних машинах.\n' +
        '  Fix (locally): додай REPORT_TIMEZONE=UTC у .env (див. .env.example).\n' +
        '  Fix (CI): додай REPORT_TIMEZONE у блок env: відповідного job.'
    );
  }

  if (!isValidTimeZone(timezone)) {
    throw new Error(
      `Invalid REPORT_TIMEZONE: ${JSON.stringify(timezone)} is not a known IANA time zone.\n` +
        '  Expected something like: UTC, Europe/Kyiv, America/New_York.'
    );
  }

  const rawSla = process.env.REPORT_SLA_MINUTES;
  const slaTargetMinutes = isPresent(rawSla) ? Number(rawSla) : 60;

  if (!Number.isFinite(slaTargetMinutes) || slaTargetMinutes <= 0) {
    throw new Error(
      `Invalid REPORT_SLA_MINUTES: ${JSON.stringify(rawSla)} is not a positive number.\n` +
        '  Expected a positive integer of minutes, e.g. 60. Leave it unset to use the default (60).'
    );
  }

  return { timezone, slaTargetMinutes };
}
