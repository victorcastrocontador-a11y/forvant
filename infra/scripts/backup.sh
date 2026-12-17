#!/usr/bin/env bash
# Backup do banco (pg_dump) e dos arquivos (MinIO). Agende no cron da VPS, ex.: 30 2 * * * /opt/forvant/infra/scripts/backup.sh
# Variáveis (.env): BACKUP_DIR (padrão ./backups), BACKUP_RETENTION_DAYS (padrão 14),
#                   BACKUP_AGE_RECIPIENT (opcional: chave pública "age" para cifrar os arquivos).
# IMPORTANTE: copie BACKUP_DIR para fora da VPS (rclone/rsync para outro provedor) — ver DEPLOYMENT.md.
set -euo pipefail
cd "$(dirname "$0")/../.."
set -a; . ./.env; set +a
COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env"
DIR="${BACKUP_DIR:-./backups}"; KEEP="${BACKUP_RETENTION_DAYS:-14}"
TS="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$DIR"; chmod 700 "$DIR"
umask 077

encrypt() { # stdin -> arquivo (cifrado com age se configurado)
  if [[ -n "${BACKUP_AGE_RECIPIENT:-}" ]]; then age -r "$BACKUP_AGE_RECIPIENT" > "$1.age"; else cat > "$1"; fi
}

echo "› Banco de dados…"
$COMPOSE exec -T postgres pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --no-owner | encrypt "$DIR/db-$TS.dump"

echo "› Arquivos (MinIO)…"
MINIO_ID="$($COMPOSE ps -q minio)"
docker run --rm --volumes-from "$MINIO_ID" alpine:3.20 tar -C /data -czf - . | encrypt "$DIR/files-$TS.tar.gz"

echo "› Removendo backups com mais de $KEEP dias…"
find "$DIR" -maxdepth 1 -type f \( -name 'db-*' -o -name 'files-*' \) -mtime +"$KEEP" -delete

ls -lh "$DIR" | tail -n 4
echo "✓ Backup concluído: $TS"
