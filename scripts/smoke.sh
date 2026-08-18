#!/usr/bin/env bash
#
# smoke: перевіряє САМЕ ТОЙ артефакт, який уже зібрано.
#
# Свідомо НЕ викликає `npm run build`. Якщо артефакту немає — це помилка
# порядку кроків у pipeline, і вона має бути гучною. Мовчазна перезбірка тут
# зламала б гарантію build-once: тестували б не те, що поїде в прод.
#
set -euo pipefail

ARTIFACT="dist/pulsedesk-reporting.tgz"

if [[ ! -f "$ARTIFACT" ]]; then
  echo "smoke: artifact not found: $ARTIFACT" >&2
  echo "smoke: run 'npm run build' first — smoke never builds it itself (build-once)." >&2
  exit 1
fi

echo "smoke: testing artifact $ARTIFACT ($(stat -c%s "$ARTIFACT") bytes)"

WORKDIR="$(mktemp -d)"
trap 'rm -rf "$WORKDIR"' EXIT

tar -xzf "$ARTIFACT" -C "$WORKDIR"

ENTRY="$WORKDIR/package/src/index.js"
if [[ ! -f "$ENTRY" ]]; then
  echo "smoke: extracted artifact has no entrypoint at package/src/index.js" >&2
  exit 1
fi

# Запускаємо розпакований застосунок, але з cwd = корінь репозиторію.
# Наслідок навмисний: локально підхопиться ./.env і smoke буде зеленим,
# у CI файлу .env немає — тож змінні мають прийти з env: у workflow.
OUTPUT_FILE="$WORKDIR/report.json"
node "$ENTRY" > "$OUTPUT_FILE"

# Перевіряємо, що вивід — валідний JSON з осмисленим наповненням.
node --input-type=module -e '
  import { readFileSync } from "node:fs";

  const report = JSON.parse(readFileSync(process.argv[1], "utf8"));

  if (typeof report.timezone !== "string" || report.timezone === "") {
    throw new Error("smoke: report.timezone is missing");
  }
  if (!report.metrics || typeof report.metrics.totalTickets !== "number") {
    throw new Error("smoke: report.metrics.totalTickets is missing");
  }
  if (report.metrics.totalTickets < 1) {
    throw new Error("smoke: report contains no tickets");
  }

  console.log(
    `smoke: OK — ${report.metrics.totalTickets} tickets, ` +
    `${report.metrics.withinSlaPercent}% within SLA, tz=${report.timezone}`
  );
' "$OUTPUT_FILE"
