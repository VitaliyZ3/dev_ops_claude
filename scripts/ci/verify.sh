#!/usr/bin/env bash
#
# CI-обгортка над локальним pipeline.
#
# Навмисно тонка: жодної логіки, якої немає в npm-скриптах. Розробник локально
# і runner у CI виконують ОДНЕ І ТЕ САМЕ — інакше «у мене працює» неминуче.
#
# Обов'язки саме цієї обгортки:
#   1. суворий bash (set -euo pipefail);
#   2. redaction секретів з виводу перед тим, як він потрапить у verify.log,
#      який потім вантажиться артефактом і читається моделлю в job `diagnose`;
#   3. людські маркери етапів у логах.
#
set -euo pipefail

# --- Redaction --------------------------------------------------------------
# Зараз у verify-джобі секретів НЕМА взагалі (це вимога: verify не отримує
# доступу до secrets). Фільтр стоїть тут як defense-in-depth: щойно хтось
# додасть змінну з токеном, вона не витече у публічний артефакт логів.
redact() {
  sed -E \
    -e 's/(sk-ant-[A-Za-z0-9_-]{4})[A-Za-z0-9_-]+/\1***REDACTED***/g' \
    -e 's/gh[pousr]_[A-Za-z0-9]{16,}/***REDACTED***/g' \
    -e 's/AKIA[0-9A-Z]{12,}/***REDACTED***/g' \
    -e 's/([Bb]earer )[A-Za-z0-9._~+\/-]{12,}=*/\1***REDACTED***/g' \
    -e 's/(([A-Za-z_]*(TOKEN|SECRET|PASSWORD|API_KEY))=)[^[:space:]]+/\1***REDACTED***/g'
}

step() {
  echo ""
  echo "=== $* ==="
}

{
  step "environment"
  echo "node: $(node --version)"
  echo "npm:  $(npm --version)"

  # verify: lint -> typecheck -> test -> build.
  # Порядок з лекції: дешеві перевірки раніше, щоб швидко валити очевидне.
  step "npm run verify"
  npm run verify

  # smoke окремим кроком: verify закінчується збіркою артефакту, smoke його
  # споживає. Саме тут застосунок реально стартує — тобто саме тут вилізе
  # відсутня REPORT_TIMEZONE.
  step "npm run smoke"
  npm run smoke

  step "done"
  echo "all checks passed"
} 2>&1 | redact
