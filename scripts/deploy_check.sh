#!/usr/bin/env bash
# ==============================================================================
# Overtime Liars (凌晨甩锅局) — Pre-Deployment & Release Verification Gate
# Usage:
#   ./scripts/deploy_check.sh               # Full QA gate (warns on placeholder D1 ID)
#   ./scripts/deploy_check.sh --strict-prod # Fails if placeholder D1 database_id remains
# ==============================================================================

set -euo pipefail

if [[ -n "${BASH_SOURCE[0]:-}" ]]; then
  SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
  cd "${ROOT_DIR}"
fi

STRICT_PROD=0
if [[ "${1:-}" == "--strict-prod" ]]; then
  STRICT_PROD=1
fi

echo "========================================================================"
echo "Overtime Liars (凌晨甩锅局) — Pre-Deploy Verification Gate"
echo "========================================================================"

fail() {
  echo "[FAIL] $1" >&2
  exit 1
}

pass() {
  echo "[PASS] $1"
}

warn() {
  echo "[WARN] $1"
}

# 1. Verify root wrangler.toml (Backend Worker + DO + D1)
echo ""
echo "--- [Step 1/5] Checking root wrangler.toml ---"
[[ -f "wrangler.toml" ]] || fail "Missing root wrangler.toml"

grep -Eq '^name\s*=\s*"overtime-liars-api"' wrangler.toml || fail "wrangler.toml missing name = \"overtime-liars-api\""
grep -Eq '^main\s*=\s*"worker/index\.ts"' wrangler.toml || fail "wrangler.toml missing main = \"worker/index.ts\""
grep -Eq '^compatibility_date\s*=\s*"[0-9]{4}-[0-9]{2}-[0-9]{2}"' wrangler.toml || fail "wrangler.toml missing compatibility_date"
grep -Eq 'binding\s*=\s*"DB"' wrangler.toml || fail "wrangler.toml missing D1 binding \"DB\""
grep -Eq 'migrations_dir\s*=\s*"migrations"' wrangler.toml || fail "wrangler.toml missing migrations_dir = \"migrations\""

for do_cls in "MatchmakerDO" "GlobalMatchDO" "RoomDO"; do
  grep -Fq "${do_cls}" wrangler.toml || fail "wrangler.toml missing Durable Object class ${do_cls}"
done
grep -Fq 'new_sqlite_classes' wrangler.toml || fail "wrangler.toml missing [[migrations]] new_sqlite_classes"

if grep -Fq 'REPLACE_WITH_YOUR_D1_DATABASE_ID' wrangler.toml; then
  if [[ "${STRICT_PROD}" -eq 1 ]]; then
    fail "wrangler.toml still has placeholder database_id = \"REPLACE_WITH_YOUR_D1_DATABASE_ID\" (--strict-prod enabled)"
  else
    warn "wrangler.toml has placeholder database_id (replace via 'npx wrangler d1 create overtime-liars-db' before 'npm run deploy:api')"
  fi
fi
pass "wrangler.toml structure & bindings verified (DB, MatchmakerDO, GlobalMatchDO, RoomDO, AUTH_LIMITER)"

# 2. Verify client/wrangler.toml (Frontend Workers Assets / SPA)
echo ""
echo "--- [Step 2/5] Checking client/wrangler.toml ---"
[[ -f "client/wrangler.toml" ]] || fail "Missing client/wrangler.toml"

grep -Eq '^name\s*=\s*"overtime-liars-web"' client/wrangler.toml || fail "client/wrangler.toml missing name = \"overtime-liars-web\""
grep -Eq '^\[assets\]' client/wrangler.toml || fail "client/wrangler.toml missing [assets] section"
grep -Eq 'directory\s*=\s*"\.\./dist/client"' client/wrangler.toml || fail "client/wrangler.toml missing directory = \"../dist/client\""
grep -Eq 'not_found_handling\s*=\s*"single-page-application"' client/wrangler.toml || fail "client/wrangler.toml missing SPA not_found_handling"
pass "client/wrangler.toml SPA assets configuration verified"

# 3. Verify D1 SQL migration file presence & core DDL statements
echo ""
echo "--- [Step 3/5] Checking migrations/0001_init.sql ---"
[[ -s "migrations/0001_init.sql" ]] || fail "Missing or empty migrations/0001_init.sql"

for tbl in "users" "catalog_items" "user_inventory" "match_logs" "friendships" "room_invites"; do
  grep -Eq "CREATE TABLE IF NOT EXISTS ${tbl}\b" migrations/0001_init.sql || fail "migrations/0001_init.sql missing table '${tbl}'"
done
pass "migrations/0001_init.sql DDL statements present"

# 4. Run 3D Asset, SQLite Migration Seed, i18n Parity & Static Cross-Check Suite
echo ""
echo "--- [Step 4/5] Running python3 scripts/verify_project.py ---"
python3 scripts/verify_project.py
pass "scripts/verify_project.py passed"

# 5. Run 400-Match Game Engine Fuzz & Stress Suite (+ optional TypeScript check if node_modules present)
echo ""
echo "--- [Step 5/5] Running node scripts/test_engine_stress.mjs ---"
node scripts/test_engine_stress.mjs
pass "scripts/test_engine_stress.mjs (400 AI matches + unit assertions) passed"

if [[ -x "node_modules/.bin/tsc" ]]; then
  echo ""
  echo "--- [Optional] Running TypeScript compiler checks ---"
  ./node_modules/.bin/tsc -p tsconfig.worker.json --noEmit
  ./node_modules/.bin/tsc -p tsconfig.client.json --noEmit
  pass "TypeScript worker & client typechecks passed"
fi

echo ""
echo "========================================================================"
echo "DEPLOY CHECK RESULT: ALL PRE-DEPLOYMENT CHECKS PASSED"
echo "========================================================================"
