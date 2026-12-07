#!/usr/bin/env bash
# Nightly M.I.M.I.R. PostgreSQL backup to local HDD (compressed .sql.gz + retention rotation).
#
# Suggested crontab entry on Raspberry Pi 4 (crontab -e):
# 30 3 * * * /path/to/mimir/scripts/backup_db.sh >> /var/log/mimir-backup.log 2>&1

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
ENV_FILE="${REPO_ROOT}/.env"

if [[ -f "${ENV_FILE}" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "${ENV_FILE}"
  set +a
fi

POSTGRES_DB="${POSTGRES_DB:-mimir}"
POSTGRES_USER="${POSTGRES_USER:-mimir}"
BACKUP_STORAGE_PATH="${BACKUP_STORAGE_PATH:-${REPO_ROOT}/data/backups}"
BACKUP_RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"

if [[ "${BACKUP_STORAGE_PATH}" != /* ]]; then
  BACKUP_DIR="${REPO_ROOT}/${BACKUP_STORAGE_PATH#./}"
else
  BACKUP_DIR="${BACKUP_STORAGE_PATH}"
fi

mkdir -p "${BACKUP_DIR}"

TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
TMP_FILE="${BACKUP_DIR}/.mimir_${TIMESTAMP}.sql.gz.tmp"
FINAL_FILE="${BACKUP_DIR}/mimir_${TIMESTAMP}.sql.gz"

trap 'rm -f "${TMP_FILE}"' EXIT

echo "[$(date -Iseconds)] Starting M.I.M.I.R. DB backup to ${FINAL_FILE}"
docker compose -f "${REPO_ROOT}/docker-compose.yml" exec -T db \
  pg_dump -U "${POSTGRES_USER}" -d "${POSTGRES_DB}" --clean --if-exists --no-owner --no-privileges \
  | gzip -9 > "${TMP_FILE}"

gzip -t "${TMP_FILE}"
mv "${TMP_FILE}" "${FINAL_FILE}"

# Prune backups older than retention window
find "${BACKUP_DIR}" -maxdepth 1 -type f -name 'mimir_*.sql.gz' -mtime +"${BACKUP_RETENTION_DAYS}" -delete

SIZE_HUMAN="$(du -h "${FINAL_FILE}" | cut -f1)"
echo "[$(date -Iseconds)] Backup completed (${SIZE_HUMAN}), retention=${BACKUP_RETENTION_DAYS}d"
