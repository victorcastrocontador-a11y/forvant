# Arquitetura — FORVANT Atendimento

> **Status: IMPLEMENTADO (v1.0).** Arquitetura aprovada e construída; este documento descreve o sistema como está no código.
> Atende aos itens 1 a 3 e 8 da seção 26 da especificação.
> Versão do documento: 1.0 · 17/12/2026

Documentos relacionados: [SOFTWARE_DESIGN.md](SOFTWARE_DESIGN.md) (fluxos e regras) ·
[DATABASE.md](DATABASE.md) (modelo ER) · [API.md](API.md) (endpoints) · [SECURITY.md](SECURITY.md) ·
[ROADMAP.md](ROADMAP.md) (backlog) · [DEPLOYMENT.md](DEPLOYMENT.md).

---

## 1. Análise do repositório original

> Registro histórico da análise feita antes da implementação. O ZapGestão foi movido para `legacy/zapgestao/`
> e há um importador de dados (`pnpm --filter @forvant/api cli import-zapgestao <arquivo.sqlite>`).

O repositório continha o **ZapGestão** (commit `8a74640`), um protótipo funcional de atendimento via WhatsApp.

| Aspecto | Situação atual | Avaliação frente à especificação |
|---|---|---|
| Runtime | Node.js ≥ 20, ES Modules | ✅ compatível |
| Backend | Express 5, ~400 linhas em `src/server.js`, sem camadas | ❌ spec pede NestJS modular, OpenAPI |
| Banco | SQLite (`better-sqlite3`), esquema criado em código (`CREATE TABLE IF NOT EXISTS`) | ❌ spec pede PostgreSQL + Prisma + migrations versionadas |
| WhatsApp | **Baileys** (sessão WhatsApp Web via QR Code) | ❌ **vedado como solução principal** (seção 18); viola os termos do WhatsApp e expõe o número a banimento |
| Tempo real | Socket.IO num único processo, `EventEmitter` em memória | ⚠️ não escala para mais de uma instância; sem Redis adapter |
| Filas / assíncrono | Promise encadeada em memória (`bot.js`), `setInterval` (campanhas) | ❌ perde trabalho em reinício; spec pede BullMQ |
| Autenticação | JWT em cookie, bcrypt, papéis `admin`/`agent` | ⚠️ sem 2FA, sem revogação de sessão, sem RBAC granular |
| Modelo de dados | Uma conversa por contato, sem protocolo/ticket, `queue` é texto livre | ❌ não separa conversa × protocolo × mensagem (seção 20) |
| Multiempresa | Inexistente | ❌ spec exige isolamento por organização |
| Mídias | Disco local (`data/media`), servidas pela própria API | ❌ spec pede armazenamento privado S3 com URLs temporárias |
| Frontend | JavaScript puro, SPA de ~900 linhas | ❌ spec pede Next.js + TypeScript + Tailwind + shadcn/ui |
| Testes | 1 arquivo (`test/bot.test.js`, `node:test`) | ⚠️ cobertura mínima |
| Funcionalidade fora da spec | **Campanhas** (disparo em massa com variações aleatórias para evitar bloqueio) | ⚠️ incompatível com a API oficial nesse formato — ver §9 |

**Aproveitável do ZapGestão:** regras de negócio já validadas na prática (menu numerado do chatbot, limite de tentativas,
mensagem de ausência com intervalo mínimo, respostas rápidas por `/atalho`, importação CSV de contatos), textos padrão
e os dados existentes (contatos, etiquetas, respostas rápidas, histórico), que podem ser migrados.

**Conclusão:** a distância entre o código atual e a especificação é estrutural (banco, framework, provedor de WhatsApp,
modelo de dados, frontend). Adaptar incrementalmente custaria mais que construir sobre uma base nova. A recomendação é
**construir o FORVANT Atendimento como um novo projeto no mesmo repositório**, manter o ZapGestão congelado em
`legacy/zapgestao/` enquanto estiver em uso e escrever um script de migração dos dados.

### 1.1. Kit visual recebido (`forvant-ui-kit.zip`)

- CSS + JS puros com prefixo `fv-`, 53 ícones em estilo Lucide, logos (verde, branco, ícone "F", favicon) e três
  modelos de página: **escritório** (trilho de ícones lateral recolhível), **portal** do cliente e **login**.
- Tokens: verde `#0E8A5C` (principal), `#0A6F49`, `#072A20` (trilho), `#E4F6EC`; fundo `#F3F6F4`; coral `#F2704A`
  (contadores/vencido); cores de situação ok/alerta/erro/info; raios 10/14/18 px; fontes **Inter** (texto) e **Manrope** (títulos).
- **Não possuía modo escuro** — a paleta escura foi definida em `apps/web/app/styles/app.css` (`[data-tema="escuro"]`).
- **Uso implementado:** o CSS do kit (`apps/web/app/styles/forvant-ui.css`) é usado diretamente, com as classes `fv-*`,
  e complementado por `app.css` (classes `at-*`) para a Central de Atendimento. Ícones: sprite do kit
  (`public/forvant-ui/icones.svg`) + `public/icones-extra.svg` no mesmo traço. A pele **escritório** é a base da
  interface; a pele **portal** fica reservada para a futura consulta de protocolos pelo cliente.

---

## 2. Visão geral da solução

```mermaid
flowchart LR
  subgraph Cliente
    WA[WhatsApp do cliente]
  end
  subgraph Meta
    CAPI[WhatsApp Cloud API]
  end
  subgraph VPS["VPS Ubuntu 24.04 · Docker Compose"]
    NGX[Nginx · HTTPS · rate limit]
    WEB[web · Next.js]
    API[api · NestJS<br/>REST + WebSocket]
    WRK[worker · NestJS<br/>processadores BullMQ]
    PG[(PostgreSQL)]
    RD[(Redis<br/>filas · pub/sub · cache)]
  end
  S3[(Armazenamento S3<br/>privado)]
  BK[(Backups<br/>fora da VPS)]
  EQ[Equipe Forvant<br/>navegador]

  WA <--> CAPI
  CAPI -- webhook assinado --> NGX
  NGX --> API
  NGX --> WEB
  EQ -- HTTPS / WSS --> NGX
  API --> PG
  API --> RD
  WRK --> PG
  WRK --> RD
  WRK -- envio / mídia --> CAPI
  API -- URLs assinadas --> S3
  WRK --> S3
  PG -. pg_dump / WAL .-> BK
```

### 2.1. Princípios

1. **Monólito modular** (seção 19): um único código de backend, dividido em módulos com fronteiras claras, implantado
   como dois processos — `api` (HTTP + WebSocket) e `worker` (filas). Mesmo código, entrypoints diferentes.
2. **O webhook nunca faz trabalho pesado**: valida assinatura, grava o evento bruto (idempotente), enfileira e responde 200.
3. **PostgreSQL é a fonte da verdade.** Redis guarda filas, pub/sub do tempo real, locks e cache — nunca dados exclusivos.
4. **Idempotência em todas as bordas**: webhooks, envio de mensagens, criação de protocolo e jobs.
5. **Isolamento por organização desde o primeiro dia** (`organization_id` em toda tabela de negócio), preparando o SaaS.
6. **Provedor de canal abstrato**: o domínio não conhece a Meta; conhece `ChannelProvider`.
7. **Permissão verificada no servidor** em toda leitura e escrita — o frontend apenas esconde o que o usuário não pode usar.

---

## 3. Stack

| Camada | Tecnologia | Observação |
|---|---|---|
| Linguagem | TypeScript (strict) em todo o projeto | Node.js 22 |
| Monorepo | pnpm workspaces (`apps/api`, `apps/web`) | sem pacotes compartilhados na v1: os tipos do front ficam em `apps/web/lib/types.ts` |
| Frontend | Next.js 15 (App Router, `output: standalone`), React 19, TanStack Query 5, socket.io-client, `next/font` (Inter e Manrope auto-hospedadas) | CSS do kit Forvant UI + `app.css`; sem Tailwind/shadcn (decisão ADR-007) |
| Backend | NestJS 11, `@nestjs/swagger` (somente fora de produção, em `/api/docs`), Socket.IO + `@socket.io/redis-adapter` / `redis-emitter`, `zod` | dois processos: `api` e `worker` |
| ORM | Prisma 6 + migrations versionadas; SQL bruto para sequência de protocolos, advisory locks e relatórios | `apps/api/prisma` |
| Banco | PostgreSQL 16 (`pg_trgm` para busca por nome, CNPJ, telefone e protocolo) | |
| Filas | BullMQ sobre Redis 7 | `inbound`, `outbound`, `media`, `maintenance` |
| Arquivos | S3 compatível (MinIO na VPS) ou disco local em desenvolvimento (`STORAGE_DRIVER`) | download sempre pela API, por link assinado de 5 min (ver SECURITY.md) |
| Autenticação | Sessões opacas em cookie `httpOnly` (`__Host-` em produção) + Argon2id + TOTP (RFC 6238) + códigos de recuperação | revogação imediata |
| Relatórios | CSV em stream, `exceljs` (XLSX), `pdfkit` (PDF) | |
| Testes | Vitest + Supertest contra PostgreSQL e Redis reais (banco `forvant_ci`), Playwright para verificação visual/E2E | `apps/api/test` |
| Observabilidade | logs JSON do Nest em produção, `/api/v1/health` e `/api/v1/ready`, painel de integração (eventos com falha, filas) | |
| Infra | Docker, Docker Compose, Nginx, Let's Encrypt (certbot), Ubuntu 24.04 | ver DEPLOYMENT.md |

---

## 4. Estrutura do repositório

```
forvant/
├── apps/
│   ├── api/                    NestJS — dois entrypoints: src/main.ts (api) e src/worker.ts (worker)
│   │   ├── Dockerfile
│   │   ├── prisma/             schema.prisma, migrations/
│   │   ├── src/common/         autenticação/guard, permissões, calendário útil, criptografia, templates, erros
│   │   ├── src/infra/          prisma, redis, filas, storage (S3/local), mailer, auditoria encadeada, realtime
│   │   ├── src/modules/        um diretório por módulo (tabela abaixo)
│   │   ├── src/cli.ts          bootstrap da organização, seed de desenvolvimento, importação do ZapGestão
│   │   └── test/               unidade, fluxo e segurança (integração)
│   └── web/                    Next.js — Central de Atendimento, clientes, painel, configurações
│       ├── Dockerfile
│       ├── app/(auth)/         entrar, 2FA, primeiro acesso, recuperação de senha
│       ├── app/(app)/          atendimentos, clientes, painel, configuracoes/[secao], perfil
│       ├── components/         central/ (lista, chat, composer, dados do cliente), config/, UI comum
│       └── lib/                cliente HTTP, sessão, tempo real, formatação, tipos
├── infra/
│   ├── nginx/forvant.conf.template   proxy reverso (TLS, WebSocket, limites)
│   └── scripts/                init-letsencrypt.sh, backup.sh, restore.sh
├── legacy/zapgestao/           código anterior, congelado
├── docker-compose.yml          serviços de apoio para desenvolvimento
├── docker-compose.prod.yml     produção (nginx, web, api, worker, postgres, redis, minio, certbot)
└── *.md                        documentação
```

### 4.1. Módulos do backend

| Módulo (`src/modules`) | Responsabilidade | Tabelas principais |
|---|---|---|
| `auth` | login, sessões, 2FA, recuperação e troca de senha | users (hash do token de recuperação), sessions |
| `users` | colaboradores, perfis (RBAC), permissões individuais, status, foto, escala | users, roles, department_users |
| `departments` | departamentos (filas), membros, supervisores, especialidades, modo de distribuição | departments, department_users, routing_state |
| `org` | organização, configurações, mensagens automáticas, bootstrap | organizations, auto_messages |
| `settings` | expediente, feriados, SLA, etiquetas, respostas rápidas | business_hours, holidays, sla_policies, tags, quick_replies |
| `contacts` | pessoas físicas e jurídicas, vínculos contato↔empresa, carteira, importação CSV, anonimização | contacts, contact_phones, companies, contact_companies, company_owners |
| `channels` | números, credenciais cifradas, provedores (`WhatsAppCloudProvider`, `SandboxProvider`), chatbot, templates, monitoramento | channels, message_templates, webhook_events |
| `webhooks` | recepção do webhook da Meta (verificação + assinatura HMAC) | webhook_events |
| `tickets` | protocolo, estados, entrada (inbound), envio, distribuição, transferência, notas, SLA, controle de acesso | conversations, tickets, messages, ticket_status_history, ticket_assignments, ticket_transfers, ticket_favorites, internal_notes, protocol_sequences |
| `attachments` | upload, armazenamento e links assinados | attachments |
| `notifications` | notificações internas | notifications |
| `reports` | dashboard, exportações, pesquisas de satisfação, auditoria | satisfaction_surveys, audit_logs |
| `realtime` | gateway WebSocket (autenticação pelo cookie, verificação de origem, salas) | — |
| `jobs` | processadores das filas e manutenção (SLA, agendados, retenção LGPD, limpeza) | — |

Regra de dependência: controladores finos; regras nos serviços; acesso a protocolos sempre por `AccessService`
(departamento, atribuição e permissão), que também é usado pelo gateway WebSocket.

---

## 5. Abstração de provedores de canal

```ts
interface ChannelProvider {
  readonly kind: 'whatsapp_cloud' | 'instagram' | 'email' | 'webchat' | 'sandbox';
  verifyWebhook(req: RawRequest, channel: Channel): boolean;          // assinatura
  parseWebhook(payload: unknown): InboundEvent[];                      // mensagens + status, normalizados
  sendMessage(channel: Channel, msg: OutboundMessage): Promise<{ externalId: string }>;
  sendTemplate(channel: Channel, tpl: TemplateMessage): Promise<{ externalId: string }>;
  downloadMedia(channel: Channel, mediaRef: string): Promise<Readable>;
  uploadMedia?(channel: Channel, file: StoredFile): Promise<string>;
  canSendFreeForm(conversation: Conversation, now: Date): boolean;     // janela de 24 h
}
```

- **`WhatsAppCloudProvider`** — produção (Graph API da Meta).
- **`SandboxProvider`** — desenvolvimento e testes automatizados: simula entrada/saída e status sem tocar na Meta.
  Atende à regra de "dados de demonstração apenas em desenvolvimento": é desabilitado quando `NODE_ENV=production`.
- Instagram, e-mail e chat do site (seção 25) entram como novos provedores sem alterar `tickets`, `messages` ou `routing`.

---

## 6. Processamento assíncrono

| Fila | Produtor | Consumidor | Observações |
|---|---|---|---|
| `inbound` | webhook / simulador | worker | 1 job por `webhook_events.id` (`jobId` = id → deduplicação); ordenação por conversa via lock |
| `outbound` | API (envio do atendente, automações) | worker | retentativa exponencial; erros não retentáveis vão direto para falha (botão “reenviar” na conversa) |
| `media` | worker (inbound) | worker | baixa a mídia da Meta → storage; anexo passa de `pending` a `ready`/`failed` |
| `maintenance` | agendador a cada minuto + diário | worker | alertas e vencimento de SLA, protocolos agendados, pesquisas expiradas, retenção LGPD, limpeza de sessões e eventos |

**Ordem por conversa:** o processamento de um evento de entrada adquire `pg_advisory_xact_lock(hash(channel_id, wa_id))`
dentro da transação. Isso serializa mensagens do mesmo cliente (evitando dois protocolos para uma rajada de mensagens)
sem limitar o paralelismo entre clientes diferentes.

**Falhas definitivas** permanecem em `failed` no BullMQ, são registradas em `webhook_events.error`/`messages.error`,
aparecem no painel de monitoramento e geram notificação para administradores.

---

## 7. Tempo real

- Socket.IO no processo `api`, com **Redis adapter** para permitir mais de uma instância e para o `worker` emitir eventos.
- Autenticação do socket pelo mesmo cookie de sessão. **Toda inscrição em sala passa pelo mesmo verificador de permissão
  da API REST.**
- Salas: `org:{id}`, `dept:{id}`, `user:{id}`, `ticket:{id}`.
- O handshake só é aceito se a origem for a de `APP_URL` (ou listada em `WS_EXTRA_ORIGINS`) — proteção contra
  sequestro de WebSocket entre sites.
- Eventos levam **somente identificadores** (nunca conteúdo de mensagem): `ticket.created`, `ticket.updated`,
  `ticket.assigned`, `ticket.transferred`, `ticket.read`, `message.created`, `message.status`, `message.updated`,
  `note.created`, `sla.warning`, `sla.breached`, `presence.changed`, `notification.created`, `session.revoked`.
- O cliente usa os eventos para **invalidar/atualizar o cache** do TanStack Query; ao reconectar, refaz as consultas
  (sem depender de entrega garantida pelo socket).

---

## 8. Ambientes

| Ambiente | Provedor de canal | Dados | Observações |
|---|---|---|---|
| desenvolvimento | Sandbox (padrão) ou número de teste da Meta | seed de demonstração | Docker Compose com MinIO, Mailpit |
| homologação | número de teste da Meta | dados anonimizados ou fictícios | mesma imagem da produção |
| produção | WhatsApp Cloud API, número oficial | reais | seed de demonstração **bloqueado** |

---

## 9. Riscos técnicos e dependências externas

| # | Risco / dependência | Impacto | Mitigação |
|---|---|---|---|
| R1 | **Aprovação da Meta**: Business Manager verificado, número dedicado, nome de exibição aprovado, método de pagamento | bloqueia Fase 3 | iniciar o processo já na Fase 1; usar número de teste da Meta enquanto isso |
| R2 | O número atual está conectado via Baileys/WhatsApp Business App | migração do número | migrar o número para a Cloud API (perde o uso no app do celular, salvo coexistência suportada pela Meta) ou usar um número novo; decidir com o escritório |
| R3 | Janela de 24 h: fora dela só templates aprovados (pagos por conversa/mensagem) | custo e UX | indicar no chat quando a janela fechou; botão para enviar template; relatório de custo |
| R4 | Campanhas do ZapGestão (disparo em massa) não são permitidas fora de templates de marketing com opt-in | funcionalidade existente deixaria de existir | fora do escopo v1; avaliar como módulo futuro com templates e consentimento (seção 18) |
| R5 | Webhooks duplicados, fora de ordem, ou status antes da mensagem | duplicidade, status errado | idempotência por `external_id`, status só avança (`sent < delivered < read`), status órfão guardado e reaplicado |
| R6 | Concorrência: dois atendentes assumindo/respondendo o mesmo protocolo; rajada de mensagens criando 2 protocolos | critério de aceite | `UPDATE … WHERE assignee_id IS NULL`, coluna `version`, advisory lock por conversa, índices únicos |
| R7 | Cálculo de SLA com horário comercial, feriados e suspensões | complexidade e bugs | biblioteca de calendário própria com testes extensivos baseados em propriedade; fuso `America/Sao_Paulo` |
| R8 | Mídias grandes (vídeo até 16 MB, documentos até 100 MB na Cloud API) | memória, tempo | streaming direto para S3, sem buffer em memória; antivírus opcional (ClamAV) |
| R9 | VPS única = ponto único de falha | indisponibilidade | backups fora da VPS, restauração testada mensalmente, RTO/RPO documentados (DEPLOYMENT.md) |
| R10 | LGPD: dados fiscais/trabalhistas sensíveis | jurídico | RBAC por departamento, auditoria, retenção, criptografia, DPA com provedores |
| R11 | Tamanho do escopo (25 seções) | prazo | entrega por fases com critérios de aceite por fase (ROADMAP.md) |
| R12 | Kit visual sem modo escuro | identidade | paleta escura proposta para validação da diretoria |

Dependências externas: Meta (Cloud API, Graph API, Business Manager), provedor de VPS, provedor S3, provedor de e-mail
transacional (recuperação de senha, notificações), domínio e DNS, Let's Encrypt.

---

## 10. Decisões tomadas

1. **Novo projeto** no mesmo repositório, com o ZapGestão congelado em `legacy/zapgestao/` e importador de dados.
2. **Monorepo pnpm** com `apps/web` e `apps/api` (api + worker), sem Turborepo nem pacotes compartilhados na v1.
3. **Sessões opacas** em cookie em vez de JWT (revogação imediata).
4. **Campanhas fora do escopo v1** (R4).
5. **Número de WhatsApp**: decisão do escritório na implantação (R2); o sistema suporta vários números.
6. **Armazenamento**: MinIO na própria VPS, com backup junto do banco (`infra/scripts/backup.sh`).
7. **Modo escuro** implementado com a paleta de `app.css`.
8. **Isolamento por organização** por filtro obrigatório na aplicação (`organizationId` em toda consulta).
   Row Level Security no PostgreSQL permanece como evolução (ROADMAP.md).

Ver registros de decisão em [SOFTWARE_DESIGN.md §13](SOFTWARE_DESIGN.md#13-registro-de-decisões-adr).
