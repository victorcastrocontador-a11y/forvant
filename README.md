# FORVANT Atendimento

Central de Atendimento e Gestão de Conversas via WhatsApp da **FORVANT Contabilidade Estratégica**:
atendimento multiusuário e multidepartamental com protocolos, filas, transferências, SLA, anotações internas,
dashboard gerencial e integração com a **API oficial do WhatsApp (Cloud API / Meta)**.

> **Situação: v1.0 implementada** (fases 1 a 5 do ROADMAP), testada em ambiente de desenvolvimento.
> Implantação em produção somente com autorização do escritório — roteiro em [DEPLOYMENT.md](DEPLOYMENT.md).

## O que o sistema faz

- **Central de atendimento** em 3 colunas: filas (meus, aguardando, todos, aguardando cliente/interno, agendados,
  não lidos, favoritos, encerrados), conversa e dados do cliente; tempo real por WebSocket.
- **Protocolos** `FVT-AAAAMMDD-000001` com sequência diária sem duplicidade, histórico completo e reabertura.
- **Chatbot de triagem** por número, mensagens automáticas editáveis (abertura, apresentação, transferência,
  encerramento, fora do horário, feriado), **identificação do atendente** em cada resposta.
- **Distribuição** manual, por fila, rodízio, menor carga, disponibilidade, carteira do cliente ou especialidade;
  limite de atendimentos simultâneos; **transferência** com motivo; intervenção de supervisores.
- **Anotações internas** (nunca enviadas ao cliente), pedidos de apoio e orientação técnica, menções com `@`.
- **Respostas rápidas** com variáveis (`/atalho`), anexos, respostas citadas, envio de modelo fora da janela de 24 h.
- **SLA** em horas úteis (expediente, feriados, pausas), alertas e vencimentos.
- **Clientes** PF e PJ, vínculos contato ↔ empresa com verificação, carteira por departamento, importação CSV,
  anonimização (LGPD).
- **Painel** com indicadores, gráficos, mapa de calor, desempenho por atendente, pesquisa de satisfação e
  exportação CSV/XLSX/PDF.
- **Segurança**: RBAC por perfil e departamento, 2FA (TOTP), sessões revogáveis, trilha de auditoria encadeada
  por hash, credenciais cifradas (AES-256-GCM), cabeçalho anti-CSRF.
- Identidade visual do kit **Forvant UI**, tema claro e escuro, layout responsivo.

## Documentação

| Documento | Conteúdo |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | arquitetura, stack, estrutura do repositório, módulos, filas, riscos, decisões |
| [SOFTWARE_DESIGN.md](SOFTWARE_DESIGN.md) | conceitos, fluxos de atendimento, regras de negócio, interface, critérios de aceite, ADRs |
| [DATABASE.md](DATABASE.md) | modelo de dados, integridade, protocolo, índices, retenção |
| [API.md](API.md) | endpoints REST e eventos WebSocket |
| [SECURITY.md](SECURITY.md) | autenticação, RBAC, LGPD, auditoria, checklist de produção |
| [DEPLOYMENT.md](DEPLOYMENT.md) | **implantação na VPS**, HTTPS, configuração na Meta, backups e restauração |
| [ROADMAP.md](ROADMAP.md) | fases e evolução |
| [CHANGELOG.md](CHANGELOG.md) | histórico de versões |
| [.env.example](.env.example) | variáveis de ambiente de produção |

## Stack

TypeScript · Next.js 15 · React 19 · TanStack Query · NestJS 11 · Prisma 6 · PostgreSQL 16 · Redis 7 · BullMQ ·
Socket.IO · MinIO (S3) · Docker Compose · Nginx · Let's Encrypt.

```
apps/api     API REST + WebSocket (processo api) e filas (processo worker)
apps/web     interface web (Next.js)
infra/       Nginx e scripts (certificado, backup, restauração)
legacy/      ZapGestão (sistema anterior, congelado)
```

## Desenvolvimento local

Requisitos: Node.js 22, pnpm 10 (`corepack enable`), Docker.

```bash
docker compose up -d                      # PostgreSQL, Redis, MinIO e Mailpit (somente 127.0.0.1)
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env.local
pnpm install
pnpm db:migrate                           # aplica as migrations
pnpm db:seed                              # dados de DEMONSTRAÇÃO (bloqueado em produção)
pnpm dev                                  # api :4000, worker e web :3000
```

- Acesse http://localhost:3000. Os usuários de demonstração são criados pelo seed
  (ex.: `admin@forvant.dev`; a senha é exibida/definida em `apps/api/src/cli.ts` e vale **somente** em desenvolvimento).
- Mensagens de clientes são simuladas em **Configurações › WhatsApp e integrações › Simular mensagem do cliente**
  (canal *Simulador*, desativado automaticamente em produção).
- E-mails (recuperação de senha) aparecem no Mailpit: http://localhost:8025.
- Documentação interativa da API (somente fora de produção): http://localhost:4000/api/docs.

### Testes

```bash
createdb forvant_ci                       # banco dedicado aos testes (uma vez)
pnpm --filter @forvant/api test           # unidade + fluxo + segurança contra Postgres/Redis reais
pnpm typecheck
```

Os testes usam o banco `forvant_ci` (ou `DATABASE_URL_TEST`) e o Redis db 15, e aplicam as migrations
automaticamente (`apps/api/test/setup-env.ts`).

## Produção (VPS)

Resumo — o passo a passo completo está em [DEPLOYMENT.md](DEPLOYMENT.md):

```bash
git clone … /opt/forvant && cd /opt/forvant
cp .env.example .env && nano .env         # domínio, segredos, senhas (openssl rand)
docker compose -f docker-compose.prod.yml build
./infra/scripts/init-letsencrypt.sh       # certificado HTTPS
docker compose -f docker-compose.prod.yml up -d
docker compose -f docker-compose.prod.yml run --rm api node dist/cli.js bootstrap --admin-email ti@seudominio.com.br
```

Depois, entre como administrador, troque a senha temporária, ative o 2FA e cadastre o número em
**Configurações › WhatsApp e integrações** com os dados da Meta.

## Sistema anterior (ZapGestão)

O protótipo anterior (Express + SQLite + Baileys) está congelado em [`legacy/zapgestao/`](legacy/zapgestao/).
Ele conectava o WhatsApp por QR Code (WhatsApp Web), modelo **vedado** como solução de produção. Os dados podem
ser importados para o FORVANT Atendimento com `pnpm --filter @forvant/api cli import-zapgestao <arquivo.sqlite>`.
