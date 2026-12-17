# Implantação — FORVANT Atendimento

> **Status: PROPOSTA — aguardando aprovação.** Nenhuma implantação em produção será feita sem autorização expressa.

## 1. Topologia de produção (VPS Ubuntu 24.04)

```
Internet ──443──▶ nginx ──▶ web    (Next.js, :3000)
                        ├─▶ api    (NestJS HTTP + WebSocket, :4000)
                        └─▶ /webhooks → api
              rede interna Docker:
                api, worker ──▶ postgres :5432
                api, worker ──▶ redis    :6379
                api, worker ──▶ S3 (externo ou minio)
```

Requisitos mínimos sugeridos para até ~30 atendentes: 4 vCPU, 8 GB RAM, 80 GB SSD (mídias ficam no S3).

## 2. Preparação do servidor

1. Ubuntu 24.04 LTS atualizado; usuário de deploy sem senha, acesso SSH só por chave; `PermitRootLogin no`.
2. Firewall `ufw`: liberar 22 (restrito por IP, se possível), 80 e 443.
3. `unattended-upgrades` para atualizações de segurança; `fail2ban` para SSH.
4. Docker Engine + plugin Compose (repositório oficial da Docker).
5. Fuso do servidor em UTC (a aplicação usa o fuso da organização).

## 3. Variáveis e segredos

- Copiar `.env.example` para `.env` **no servidor** (permissão `600`), preencher com valores reais.
- Gerar segredos com `openssl rand -base64 32`.
- Nunca versionar `.env`; manter cópia cifrada dos segredos no cofre da Diretoria.

## 4. Primeira implantação

```bash
git clone <repositório> /opt/forvant && cd /opt/forvant
cp .env.example .env && chmod 600 .env   # preencher
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml run --rm api pnpm prisma migrate deploy
docker compose -f docker-compose.prod.yml run --rm api node dist/cli.js bootstrap \
  --org "FORVANT Contabilidade Estratégica" --admin-email <email-do-admin>
docker compose -f docker-compose.prod.yml up -d
```

O comando `bootstrap` cria a organização, os papéis padrão, os 9 departamentos iniciais e envia convite ao primeiro
administrador. **Não carrega dados de demonstração** (bloqueado em produção).

### 4.1. HTTPS

Certificado Let's Encrypt via `certbot` (contêiner) com renovação automática; Nginx com TLS 1.2/1.3, HSTS,
`client_max_body_size` adequado a uploads, `proxy_read_timeout` alto para WebSocket e rate limit por IP.

### 4.2. Configuração na Meta

1. App em developers.facebook.com com o produto WhatsApp; Business Manager verificado.
2. Usuário de sistema com token permanente (`whatsapp_business_messaging`, `whatsapp_business_management`).
3. Cadastrar o canal no sistema (Configurações › Canais) com Phone Number ID, WABA ID e token.
4. Webhook: `https://<domínio>/api/v1/webhooks/whatsapp/<channelKey>` com o verify token exibido pelo sistema;
   assinar os campos `messages`.
5. Conferir em Configurações › Canais › Saúde que eventos estão chegando.

## 5. Atualizações

```bash
cd /opt/forvant && git pull
docker compose -f docker-compose.prod.yml pull
docker compose -f docker-compose.prod.yml run --rm api pnpm prisma migrate deploy
docker compose -f docker-compose.prod.yml up -d
```

- Migrations sempre compatíveis com a versão anterior (expandir → migrar → contrair) para permitir rollback da aplicação.
- Backup imediatamente antes de cada atualização.
- Webhooks recebidos durante o reinício não se perdem: a Meta reenvia e o processamento é idempotente.

## 6. Backups e restauração

| Item | Frequência | Retenção | Destino |
|---|---|---|---|
| `pg_dump -Fc` do PostgreSQL, cifrado com `age` | diário (02:00) | 7 diários, 4 semanais, 12 mensais | bucket S3 **separado**, fora da VPS |
| WAL contínuo (opcional, `wal-g`) | contínuo | 7 dias | idem |
| Bucket de documentos | versionamento + replicação | 30 dias de versões | provedor S3 |
| `.env` e configuração | a cada alteração | — | cofre da Diretoria |

Metas propostas: **RPO** 24 h (ou 5 min com WAL) · **RTO** 4 h.

**Teste de restauração (mensal, obrigatório — critério de aceite 12):** script `infra/backup/restore-test.sh` sobe um
Postgres temporário, restaura o último backup, executa `migrate status` e compara contagens de tabelas-chave com a
produção; o resultado é registrado e notificado aos administradores.

## 7. Monitoramento

- `/health` e `/ready` monitorados externamente (ex.: Uptime Kuma), alerta por e-mail/WhatsApp interno.
- Logs JSON dos contêineres com rotação (`max-size`), retenção 30 dias.
- Painel de filas (Bull Board) e de saúde dos canais restritos a administradores.
- Alertas: fila `inbound` acumulando, taxa de falha de envio, webhook sem eventos há X minutos em horário comercial,
  disco > 80 %, backup não concluído.

## 8. Ambiente de desenvolvimento

```bash
pnpm install
docker compose up -d          # postgres, redis, minio, mailpit
pnpm db:migrate && pnpm db:seed   # seed de demonstração (somente NODE_ENV=development)
pnpm dev                      # web :3000, api :4000, worker
```
