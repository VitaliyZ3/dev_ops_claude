# pulsedesk-reporting

Навчальний полігон до лекції **«DevOps із Claude Code: середовище, CI/CD і build automation»**.

Це не продукт. Це найменший робочий проєкт, на якому можна руками відтворити чотири сценарії з лекції:

| # | Сценарій | Де дивитись |
|---|----------|-------------|
| 1 | Зелений локальний `verify` | `npm run verify` |
| 2 | «Локально зелено, CI червоне» через відсутню env-змінну | `.github/workflows/pr-verification.yml`, job `verify` |
| 3 | Split `verify` / `diagnose` jobs | той самий workflow, job `diagnose` |
| 4 | Build-once-artifact | `scripts/build.mjs` + `scripts/smoke.sh` |

Застосунок навмисно тривіальний: читає 8 фейкових тікетів із `fixtures/tickets.json`, рахує SLA-метрики й друкує JSON-звіт.

---

## Швидкий старт

```bash
nvm use              # бере версію з .nvmrc (22)
npm ci
cp .env.example .env # без цього застосунок не стартує — так і задумано
npm run verify       # lint → typecheck → test → build
npm run smoke        # перевіряє щойно зібраний артефакт
```

Запустити застосунок напряму:

```bash
node src/index.js                          # JSON у stdout
node src/index.js --out dist/report.json   # у файл
```

## Скрипти

| Скрипт | Що робить |
|--------|-----------|
| `lint` | `eslint .` — flat config, тільки рекомендований набір правил |
| `typecheck` | `tsc -p tsconfig.json` — перевірка типів по JSDoc, `--noEmit`, без жодного `.ts`-файлу |
| `test` | `node --test` — вбудований раннер, 9 unit-тестів на `computeMetrics` |
| `build` | пакує в `dist/pulsedesk-reporting.tgz` (фіксоване ім'я, без версії) |
| `smoke` | розпаковує **вже зібраний** артефакт у tmp, запускає, валідує JSON |
| `verify` | `lint && typecheck && test && build` — рівно в цьому порядку |

**Чому саме такий порядок у `verify`:** дешеві перевірки раніше. `lint` падає за секунду, `build` — за кілька. Немає сенсу пакувати артефакт із коду, який не проходить лінтер.

**Чому `smoke` не входить у `verify`:** `verify` закінчується створенням артефакту, `smoke` його споживає. Якщо запхати smoke всередину verify, зникає межа між «зібрали» і «перевірили зібране».

## Змінні середовища

Джерело правди — `config/schema.js`. Документація — `.env.example`.

| Змінна | Обов'язкова | Дефолт |
|--------|-------------|--------|
| `REPORT_TIMEZONE` | **так** | **немає, свідомо** |
| `REPORT_SLA_MINUTES` | ні | `60` |

Валідація відбувається **на старті**, першою дією `main()`, до читання фікстур:

```
[pulsedesk-reporting] Missing required environment variable REPORT_TIMEZONE.
  Why: звіт форматує часові мітки у явній таймзоні, дефолт заборонений — ...
  Fix (locally): додай REPORT_TIMEZONE=UTC у .env (див. .env.example).
  Fix (CI): додай REPORT_TIMEZONE у блок env: відповідного job.
```

Порядок пріоритету: **реальні env-змінні завжди перемагають `.env`**. Файл підхоплюється (`process.loadEnvFile`, вбудоване в Node 22 — `dotenv` не потрібен) тільки якщо змінна ще не задана. Тому поведінка локально й у CI однакова.

Реальний `.env` — у `.gitignore`. Комітиться лише `.env.example`.

---

## Як навмисно зламати CI (сценарій №2)

Головний трюк лекції — **розбіжність середовищ рівно в одній змінній**. Зараз фікс уже застосований (`REPORT_TIMEZONE: UTC` у job `verify`), тож CI зелений. Щоб показати падіння, трюк треба увімкнути назад.

1. Закоментуй один рядок у `.github/workflows/pr-verification.yml`:

```yaml
    env:
      CI: "true"
    # REPORT_TIMEZONE: UTC   # ← закоментуй, щоб отримати червоний run
```

2. Відкрий PR — job `verify` впаде.
3. Впаде саме крок `npm run smoke`, а `lint`, `typecheck`, `test`, `build` будуть зелені. Це не випадковість: `computeMetrics` — чиста функція, вона не читає env, тому тести проходять і без змінної. Env потрібна тільки коли застосунок реально стартує.
4. Розкоментуй назад, пушни — runner зеленіє.

Це і є суть демонстрації: **локальний green нічого не гарантує, якщо середовища розходяться**. Різниця була рівно в одному файлі, якого немає в репозиторії.

Відтворити те саме локально, без GitHub:

```bash
sed -i 's/^REPORT_TIMEZONE=/#REPORT_TIMEZONE=/' .env
npm run verify   # exit 0 — зелений
npm run smoke    # exit 1 — червоний
sed -i 's/^#REPORT_TIMEZONE=/REPORT_TIMEZONE=/' .env
```

---

## Build-once-artifact (сценарій №4)

`npm run build` створює `dist/pulsedesk-reporting.tgz` рівно один раз. `scripts/smoke.sh` **ніколи не збирає сам** — якщо файлу немає, він голосно падає:

```bash
$ rm -rf dist && npm run smoke
smoke: artifact not found: dist/pulsedesk-reporting.tgz
smoke: run 'npm run build' first — smoke never builds it itself (build-once).
```

Мовчазна перезбірка була б гіршою за фейл: тоді smoke тестував би не той бінарник, який поїде далі по pipeline.

Ім'я артефакту фіксоване (без номера версії) — щоб наступні кроки посилались на стабільний шлях і не парсили `ls`.

---

## Split verify / diagnose (сценарій №3)

### Що гарантує job `verify`

* `permissions: contents: read` — тільки читання;
* **жодного `${{ secrets.* }}`** у всьому job. Перевірити можна ґрепом:

```bash
sed -n '/^  verify:/,/^  diagnose:/p' .github/workflows/pr-verification.yml | grep -c 'secrets\.'
# → 0
```

* `timeout-minutes: 10` і `concurrency` з `cancel-in-progress: true`;
* лог пишеться через `tee artifacts/verify.log` під `shell: bash` — це важливо, бо дає `pipefail`; без нього exit code застосунку з'їдається пайпом і CI лишається зеленим при фейлі;
* `upload-artifact` тільки під `if: failure()`.

### Що гарантує job `diagnose`

* **немає кроку `actions/checkout`** — модель не бачить сорсів, `.env`, історії. Її єдиний вхід — текст `verify.log`;
* `permissions: {}` — `GITHUB_TOKEN` без жодного скоупу;
* запускається тільки якщо `verify` справді `failure`, тільки для PR з цього ж репозиторію (не з форку), і не для dependabot;
* `--tools ""` — модель не виконує код і не ходить у мережу;
* `--max-turns 3`, `--no-session-persistence`, `--output-format json`, `--json-schema` — жорсткі межі й машиночитний вивід.

### Очікуваний вигляд `verify.log`

Зелений run:

```
=== environment ===
node: v22.23.2
npm:  10.9.8

=== npm run verify ===
> eslint .
> tsc -p tsconfig.json
> node --test "test/**/*.test.js"
# tests 9
# pass 9
# fail 0
> node scripts/build.mjs
built dist/pulsedesk-reporting.tgz (9526 bytes)

=== npm run smoke ===
smoke: testing artifact dist/pulsedesk-reporting.tgz (9526 bytes)
smoke: OK — 8 tickets, 62.5% within SLA, tz=UTC

=== done ===
all checks passed
```

Червоний run у CI (без `REPORT_TIMEZONE`) обривається так:

```
=== npm run smoke ===
smoke: testing artifact dist/pulsedesk-reporting.tgz (9526 bytes)

[pulsedesk-reporting] Missing required environment variable REPORT_TIMEZONE.
  Why: звіт форматує часові мітки у явній таймзоні, дефолт заборонений — ...
  Fix (CI): додай REPORT_TIMEZONE у блок env: відповідного job.
```

### Очікуваний вигляд `diagnosis.json`

```json
{
  "failure_type": "config",
  "evidence": "[pulsedesk-reporting] Missing required environment variable REPORT_TIMEZONE.",
  "next_check": "Додати REPORT_TIMEZONE: UTC у блок env: job verify у .github/workflows/pr-verification.yml"
}
```

### Redaction

`scripts/ci/verify.sh` проганяє весь вивід через `sed`-фільтр, що маскує `sk-ant-*`, `ghp_*`/`gho_*`, `AKIA*`, `Bearer <token>` і будь-які `*_TOKEN=`/`*_SECRET=`/`*_API_KEY=`. Зараз у `verify` секретів немає взагалі — фільтр стоїть як defense-in-depth: щойно хтось додасть змінну з токеном, вона не витече в публічний артефакт логів, який до того ж читає модель.

---

## Відомі застереження

1. **`download-artifact@v4` у job з `permissions: {}`** — перевірено на реальному run, крок проходить. Завантаження артефакту з того самого run іде через runtime-токен Actions, а не через `GITHUB_TOKEN`, тому порожні permissions не заважають. Якщо GitHub це змінить і крок почне падати з 403 — додай у job `diagnose`:
   ```yaml
   permissions:
     actions: read
   ```
2. **`diagnose` не запуститься без secret `ANTHROPIC_API_KEY`** у налаштуваннях репозиторію (Settings → Secrets and variables → Actions). Без нього job доходить до кроку `Diagnose failure` і падає з exit 1 при порожньому `ANTHROPIC_API_KEY` — перевірено. Це нормально: цей job і задуманий як єдине місце у всьому workflow, де секрет узагалі присутній.
3. **Версії actions запінені тегами (`@v4`), не SHA.** Для навчального репо цього досить; у проді теги треба замінити на повні commit SHA — тег рухомий, і сторонній код може змінитись під вами.
4. `node --test test/` (з директорією) на цій збірці Node 22 не резолвиться — тому в `package.json` використано явний glob `node --test "test/**/*.test.js"`.

## Структура

```
.nvmrc                              версія Node — одне джерело правди для локалі й CI
.env.example                        усі змінні, які реально читає застосунок
config/schema.js                    startup-валідація env, без бібліотек
src/index.js                        CLI: спочатку конфіг, потім усе інше
src/metrics.js                      чисті функції — без env, без I/O, без Date.now()
fixtures/tickets.json               8 фейкових тікетів
test/metrics.test.js                node --test, 9 кейсів
scripts/build.mjs                   npm pack → фіксоване ім'я артефакту
scripts/smoke.sh                    розпаковка + запуск + валідація JSON
scripts/ci/verify.sh                суворий bash + redaction, спільний вхід для CI
.github/workflows/pr-verification.yml
```
