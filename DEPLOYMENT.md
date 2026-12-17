# Implantação — FORVANT Atendimento (VPS)

> **Status: pronto para implantação.** Nenhuma implantação em produção é feita sem autorização expressa do escritório.
> Arquivos: `docker-compose.prod.yml`, `apps/api/Dockerfile`, `apps/web/Dockerfile`,
> `infra/nginx/forvant.conf.template`, `infra/scripts/*.sh`, `.env.example`.

## 1. Topologia

```
Internet ──80/443──▶ nginx ──┬─▶ web     (Next.js, :3000)            tudo que não é /api nem /socket.io
                             ├─▶ api     (NestJS HTTP, :4000)        /api/*  (inclui /api/v1/webhooks/whatsapp/*)
                             └─▶ api     (WebSocket, :4000)          /socket.io/*
          rede interna Docker (sem portas publicadas):
             api, worker ──▶ postgres :5432   (volume pgdata)
             api, worker ──▶ redis    :6379   (volume redisdata, com senha e AOF)
             api, worker ──▶ minio    :9000   (volume miniodata — anexos e fotos)
             migrate      ──▶ executa `prisma migrate deploy` antes de api/worker subirem
             certbot      ──▶ renova o certificado a cada 12 h
```

Dimensionamento sugerido para até ~30 atendentes: **4 vCPU, 8 GB RAM, 80 GB SSD** (aumente o disco conforme o
volume de anexos; eles ficam no MinIO da própria VPS).

## 2. Preparação do servidor (Ubuntu 24.04 LTS)

1. Atualize o sistema; crie um usuário de deploy com acesso SSH **somente por chave**; `PermitRootLogin no`.
2. Firewall: `ufw allow OpenSSH && ufw allow 80,443/tcp && ufw enable` (restrinja o SSH por IP, se possível).
3. `apt install unattended-upgrades fail2ban age` (age é usado para cifrar backups).
4. Docker Engine + plugin Compose pelo repositório oficial da Docker.
5. DNS: registro **A** (e AAAA, se houver) do domínio (ex.: `atendimento.forvant.com.br`) apontando para a VPS.

## 3. Configuração

```bash
sudo mkdir -p /opt/forvant && sudo chown $USER /opt/forvant
git clone <repositório> /opt/forvant && cd /opt/forvant
cp .env.example .env && chmod 600 .env
nano .env
```

Preencha no `.env` (os demais valores têm padrão adequado):

| Variável | Como gerar / valor |
|---|---|
| `DOMAIN`, `LETSENCRYPT_EMAIL` | domínio público e e-mail para avisos do Let's Encrypt |
| `SESSION_SECRET` | `openssl rand -hex 32` |
| `APP_ENCRYPTION_KEY` | `openssl rand -base64 32` — **guarde no cofre**: sem ela, tokens dos números e 2FA não são lidos |
| `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `S3_SECRET_ACCESS_KEY` | `openssl rand -hex 24` (somente 0-9a-f, pois entram em URLs) |
| `SMTP_*`, `MAIL_FROM` | provedor de e-mail transacional (recuperação de senha) |

Não é preciso definir `DATABASE_URL`, `REDIS_URL`, `APP_URL` nem `S3_ENDPOINT`: o compose monta esses valores a
partir das variáveis acima. Em produção a API **recusa iniciar** com os segredos padrão de desenvolvimento, e o
simulador de WhatsApp e o seed de demonstração ficam bloqueados.

## 4. Primeira implantação

```bash
cd /opt/forvant
docker compose -f docker-compose.prod.yml build                 # imagens forvant-api e forvant-web
./infra/scripts/init-letsencrypt.sh                             # certificado (use --staging para um teste)
docker compose -f docker-compose.prod.yml up -d                 # migra o banco e sobe tudo
docker compose -f docker-compose.prod.yml ps                    # todos "running"/"healthy"; migrate "exited (0)"
curl -s https://$DOMAIN/api/v1/ready                            # {"ok":true,"checks":{"database":true,"redis":true,"storage":true}}

# organização, perfis padrão, 9 departamentos e o primeiro administrador:
docker compose -f docker-compose.prod.yml run --rm api node dist/cli.js bootstrap \
  --org "FORVANT Contabilidade Estratégica" --admin-email ti@forvant.com.br --admin-name "Nome do Administrador"
```

O `bootstrap` imprime uma **senha temporária** (troca obrigatória no primeiro acesso) e não cria dados de
demonstração. Em seguida, pela interface:

1. Entre como administrador, troque a senha e ative a verificação em duas etapas (obrigatória para administradores).
2. **Configurações › Organização**: confira nome, prefixo do protocolo, identificação do atendente e retenção.
3. **Expediente e feriados**, **Departamentos** (equipes e supervisores), **Usuários**, **Mensagens automáticas**,
   **Respostas rápidas**, **Prazos (SLA)**.
4. **WhatsApp e integrações**: cadastre o número (ver §5).

### 4.1. Renovação do certificado

O contêiner `certbot` tenta renovar a cada 12 h. Para o Nginx carregar o certificado novo, agende no cron da VPS:

```cron
15 4 * * * cd /opt/forvant && docker compose -f docker-compose.prod.yml exec -T nginx nginx -s reload >/dev/null 2>&1
```

## 5. Configuração na Meta (WhatsApp Cloud API — oficial)

1. Em developers.facebook.com, crie um app do tipo *Business* com o produto **WhatsApp**; o Business Manager deve
   estar verificado e o número aprovado (nome de exibição).
2. Crie um **usuário do sistema** no Business Manager com token permanente e as permissões
   `whatsapp_business_messaging` e `whatsapp_business_management`.
3. No FORVANT Atendimento, **Configurações › WhatsApp e integrações › Novo número**: tipo *WhatsApp Cloud API*,
   *Phone number ID*, *WABA ID*, token de acesso e **App Secret** do app (guardados cifrados).
4. Em **Detalhes** do número, copie a **URL de callback** e o **token de verificação** e informe-os no painel do
   app (WhatsApp › Configuração › Webhook). Assine o campo **messages**.
5. Clique em **Sincronizar modelos** para trazer os modelos aprovados (usados fora da janela de 24 h).
6. Envie uma mensagem de teste para o número e confira os contadores em **Detalhes** e o protocolo criado na Central.

Se houver suspeita de vazamento do endereço do webhook, use **Gerar novo endereço de webhook** e atualize a Meta.

## 6. Atualizações

```bash
cd /opt/forvant
./infra/scripts/backup.sh                                       # sempre antes de atualizar
git pull
docker compose -f docker-compose.prod.yml build
docker compose -f docker-compose.prod.yml up -d                 # o serviço migrate aplica as migrations novas
```

- Migrations são escritas de forma compatível com a versão anterior (expandir → migrar → contrair).
- Webhooks recebidos durante o reinício não se perdem: a Meta reenvia e o processamento é idempotente.
- Para fixar versões, use `APP_VERSION=1.0.0` no `.env` (tag das imagens) e mantenha a tag anterior para rollback.

## 7. Backups e restauração

`infra/scripts/backup.sh` gera, em `BACKUP_DIR` (padrão `./backups`, permissão 700):

- `db-<data>.dump` — `pg_dump` em formato custom;
- `files-<data>.tar.gz` — conteúdo do MinIO (anexos e fotos);
- cifrados com **age** quando `BACKUP_AGE_RECIPIENT` está definido (recomendado); remove arquivos com mais de
  `BACKUP_RETENTION_DAYS` dias.

```cron
30 2 * * * /opt/forvant/infra/scripts/backup.sh >> /var/log/forvant-backup.log 2>&1
```

**Cópia fora da VPS é obrigatória** (a VPS é ponto único de falha): sincronize `BACKUP_DIR` para outro provedor, por
exemplo `rclone sync /opt/forvant/backups remoto:forvant-backups` logo após o backup. Guarde o `.env` e a chave
privada do age no cofre da Diretoria — sem `APP_ENCRYPTION_KEY` os dados cifrados não podem ser lidos.

Metas: **RPO** 24 h · **RTO** 4 h.

**Restauração** (pede confirmação digitando `RESTAURAR`; para API e worker, restaura, aplica migrations e religa):

```bash
BACKUP_AGE_IDENTITY=~/.config/age/forvant.key ./infra/scripts/restore.sh backups/db-AAAAMMDDTHHMMSSZ.dump.age backups/files-AAAAMMDDTHHMMSSZ.tar.gz.age
```

**Teste de restauração mensal (critério de aceite 12):** restaure o último backup numa VPS ou máquina de teste com o
mesmo `.env`, confira `/api/v1/ready`, alguns protocolos e anexos, e rode **Configurações › Auditoria › Verificar
integridade**. Registre a data e o resultado.

## 8. Monitoramento e operação

- Monitore externamente `https://<domínio>/api/v1/ready` (ex.: Uptime Kuma) com alerta por e-mail.
- **Configurações › WhatsApp e integrações**: saúde do número (último evento, enviadas/recebidas 24 h, falhas),
  eventos com falha (com reprocessamento), mensagens não enviadas e filas.
- Logs: `docker compose -f docker-compose.prod.yml logs -f api worker` (JSON em produção). Configure rotação no
  `/etc/docker/daemon.json`: `{"log-driver":"json-file","log-opts":{"max-size":"20m","max-file":"5"}}`.
- Alerte-se para: fila `inbound` acumulando, falhas de envio, ausência de webhooks em horário comercial,
  disco > 80 %, backup não concluído.

## 9. Desenvolvimento

Ver [README.md](README.md#desenvolvimento-local). O `docker-compose.yml` da raiz sobe apenas os serviços de apoio
(PostgreSQL, Redis, MinIO, Mailpit) e não deve ser usado em produção.
