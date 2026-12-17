#!/usr/bin/env bash
# Restaura um backup gerado por backup.sh.  ATENÇÃO: substitui os dados atuais.
# Uso: ./infra/scripts/restore.sh backups/db-AAAAMMDDTHHMMSSZ.dump [backups/files-AAAAMMDDTHHMMSSZ.tar.gz]
#      (arquivos .age são decifrados com a chave em BACKUP_AGE_IDENTITY, ex.: ~/.config/age/forvant.key)
set -euo pipefail
cd "$(dirname "$0")/../.."
set -a; . ./.env; set +a
COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env"
DB="${1:?Informe o arquivo db-*.dump}"; FILES="${2:-}"

read_file() { if [[ "$1" == *.age ]]; then age -d -i "${BACKUP_AGE_IDENTITY:?Defina BACKUP_AGE_IDENTITY}" "$1"; else cat "$1"; fi; }

echo "Isto vai SUBSTITUIR o banco ${POSTGRES_DB}${FILES:+ e os arquivos do MinIO}."
read -r -p "Digite RESTAURAR para continuar: " ok
[[ "$ok" == "RESTAURAR" ]] || { echo "Cancelado."; exit 1; }

echo "› Parando API e worker…"
$COMPOSE stop api worker

echo "› Restaurando banco…"
read_file "$DB" | $COMPOSE exec -T postgres pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner --single-transaction

if [[ -n "$FILES" ]]; then
  echo "› Restaurando arquivos…"
  MINIO_ID="$($COMPOSE ps -aq minio)"
  $COMPOSE stop minio
  read_file "$FILES" | docker run --rm -i --volumes-from "$MINIO_ID" alpine:3.20 sh -c 'find /data -mindepth 1 -delete && tar -C /data -xzf -'
  $COMPOSE start minio
fi

echo "› Aplicando migrações pendentes e reiniciando…"
$COMPOSE run --rm migrate
$COMPOSE up -d api worker
echo "✓ Restauração concluída. Confira /api/v1/ready e a trilha de auditoria (Configurações › Auditoria › Verificar integridade)."
