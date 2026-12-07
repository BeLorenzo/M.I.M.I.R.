#!/usr/bin/env bash
# Restore a M.I.M.I.R. PostgreSQL backup (.sql.gz) into the running db container.
# Usage: ./scripts/restore_db.sh /path/to/mimir_YYYYMMDD_HHMMSS.sql.gz [--yes]

set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <backup_file.sql.gz> [--yes]" >&2
  exit 1
fi

BACKUP_FILE="$1"
AUTO_CONFIRM="${2:-}"

if [[ ! -f "${BACKUP_FILE}" ]]; then
  echo "Backup file not found: ${BACKUP_FILE}" >&2
  exit 1
fi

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

gzip -t "${BACKUP_FILE}"

if [[ "${AUTO_CONFIRM}" != "--yes" ]]; then
  read -r -p "This will OVERWRITE database '${POSTGRES_DB}' from '${BACKUP_FILE}'. Type 'RESTORE' to continue: " ANSWER
  if [[ "${ANSWER}" != "RESTORE" ]]; then
    echo "Restore aborted."
    exit 1
  fi
fi

echo "[$(date -Iseconds)] Restoring ${BACKUP_FILE} into ${POSTGRES_DB}..."
gzip -dc "${BACKUP_FILE}" | docker compose -f "${REPO_ROOT}/docker-compose.yml" exec -T db \
  psql -v ON_ERROR_STOP=1 -U "${POSTGRES_USER}" -d "${POSTGRES_DB}"
echo "[$(date -Iseconds)] Restore completed."
