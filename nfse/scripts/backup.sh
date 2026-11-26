#!/bin/sh
# Backup diário do banco. Agende no crontab da VPS, por exemplo:
#   15 3 * * * cd /opt/nfse && ./scripts/backup.sh >> backups/backup.log 2>&1
# Copie a pasta backups/ para fora da VPS (outro servidor, S3, Google Drive...).
set -eu
mkdir -p backups
arquivo="backups/nfse-$(date +%Y%m%d-%H%M%S).sql.gz"
docker compose exec -T db pg_dump -U nfse -d nfse | gzip > "$arquivo"
find backups -name 'nfse-*.sql.gz' -mtime +30 -delete
echo "Backup gravado em $arquivo"
