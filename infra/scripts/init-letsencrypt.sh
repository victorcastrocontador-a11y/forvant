#!/usr/bin/env bash
# Emite o primeiro certificado Let's Encrypt para ${DOMAIN}.
# Uso (na VPS, na raiz do repositório, com .env preenchido):  ./infra/scripts/init-letsencrypt.sh [--staging]
set -euo pipefail
cd "$(dirname "$0")/../.."
set -a; . ./.env; set +a
: "${DOMAIN:?Defina DOMAIN no .env}"; : "${LETSENCRYPT_EMAIL:?Defina LETSENCRYPT_EMAIL no .env}"
COMPOSE="docker compose -f docker-compose.prod.yml --env-file .env"
STAGING=""; [[ "${1:-}" == "--staging" ]] && STAGING="--staging"
LIVE="infra/certbot/conf/live/$DOMAIN"

mkdir -p infra/certbot/conf infra/certbot/www
if [[ -d "$LIVE" && ! -f "$LIVE/.dummy" ]]; then
  echo "Já existe certificado para $DOMAIN. Nada a fazer (a renovação é automática)."; exit 0
fi

echo "› Certificado provisório para iniciar o Nginx…"
$COMPOSE run --rm --entrypoint sh certbot -c "mkdir -p /etc/letsencrypt/live/$DOMAIN && \
  openssl req -x509 -nodes -newkey rsa:2048 -days 1 -subj /CN=localhost \
  -keyout /etc/letsencrypt/live/$DOMAIN/privkey.pem -out /etc/letsencrypt/live/$DOMAIN/fullchain.pem && \
  touch /etc/letsencrypt/live/$DOMAIN/.dummy"

echo "› Subindo o Nginx…"
$COMPOSE up -d nginx

echo "› Removendo o certificado provisório…"
$COMPOSE run --rm --entrypoint sh certbot -c "rm -rf /etc/letsencrypt/live/$DOMAIN /etc/letsencrypt/archive/$DOMAIN /etc/letsencrypt/renewal/$DOMAIN.conf"

echo "› Solicitando certificado ao Let's Encrypt…"
$COMPOSE run --rm --entrypoint certbot certbot certonly --webroot -w /var/www/certbot $STAGING \
  -d "$DOMAIN" --email "$LETSENCRYPT_EMAIL" --agree-tos --no-eff-email --rsa-key-size 4096 --non-interactive

$COMPOSE exec nginx nginx -s reload
echo "✓ HTTPS ativo em https://$DOMAIN"
