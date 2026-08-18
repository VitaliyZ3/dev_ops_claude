/**
 * build: пакує застосунок у dist/pulsedesk-reporting.tgz.
 *
 * Ключова вимога з лекції — build-once-artifact: артефакт створюється рівно
 * один раз за run, з ФІКСОВАНОЮ назвою (без версії у імені), щоб наступні
 * кроки (smoke, deploy) споживали саме той файл, а не перезбирали свій.
 *
 * `npm pack` дає pulsedesk-reporting-1.0.0.tgz — перейменовуємо в стабільне ім'я.
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';

const DIST_DIR = 'dist';
const ARTIFACT = join(DIST_DIR, 'pulsedesk-reporting.tgz');

// Чиста директорія: інакше можна непомітно лишити артефакт з попередньої збірки.
rmSync(DIST_DIR, { recursive: true, force: true });
mkdirSync(DIST_DIR, { recursive: true });

const output = execFileSync(
  'npm',
  ['pack', '--pack-destination', DIST_DIR, '--json', '--loglevel', 'error'],
  { encoding: 'utf8' }
);

/** @type {Array<{ filename: string }>} */
const packed = JSON.parse(output);

if (packed.length !== 1) {
  throw new Error(`Expected npm pack to produce exactly one tarball, got ${packed.length}.`);
}

renameSync(join(DIST_DIR, packed[0].filename), ARTIFACT);

const { size } = statSync(ARTIFACT);
console.log(`built ${ARTIFACT} (${size} bytes)`);
