# Arquitetura — FORVANT Atendimento

> **Status: PROPOSTA — aguardando aprovação.** Nenhuma alteração estrutural foi feita no código.
> Este documento atende aos itens 1 a 3 e 8 da seção 26 da especificação.
> Versão do documento: 0.1 · 17/12/2026

Documentos relacionados: [SOFTWARE_DESIGN.md](SOFTWARE_DESIGN.md) (fluxos e regras) ·
[DATABASE.md](DATABASE.md) (modelo ER) · [API.md](API.md) (endpoints) · [SECURITY.md](SECURITY.md) ·
[ROADMAP.md](ROADMAP.md) (backlog) · [DEPLOYMENT.md](DEPLOYMENT.md).

---

## 1. Análise do repositório existente

O repositório contém hoje o **ZapGestão** (commit `8a74640`), um protótipo funcional de atendimento via WhatsApp.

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
- **Não possui modo escuro** — será necessário definir a paleta escura (proposta em [SOFTWARE_DESIGN.md §11](SOFTWARE_DESIGN.md#11-interface-e-identidade-visual)).
- Uso proposto: os tokens viram variáveis CSS consumidas pelo tema do Tailwind e pelo shadcn/ui (`--primary` = verde
  Forvant etc.), preservando a identidade sem duplicar componentes. A pele **escritório** é a base da Central de
  Atendimento; a pele **portal** fica reservada para a futura consulta de protocolos pelo cliente.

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

| Camada | Tecnologia | Motivo |
|---|---|---|
| Linguagem | TypeScript (strict) em todo o projeto | tipos compartilhados entre front e back |
| Monorepo | pnpm workspaces + Turborepo | builds e testes incrementais |
| Frontend | Next.js 15 (App Router), React 19, Tailwind CSS 4, shadcn/ui, TanStack Query, socket.io-client, `next/font` (fontes auto-hospedadas) | spec §19 |
| Backend | NestJS 11, `@nestjs/swagger`, `@nestjs/websockets` (Socket.IO + `@socket.io/redis-adapter`), `zod` para validação | spec §19 |
| ORM | Prisma 6 + migrations versionadas; SQL bruto (`$queryRaw`) apenas para sequência de protocolos, locks e relatórios | spec §19 |
| Banco | PostgreSQL 16 (`pg_trgm`, `unaccent`, `citext`) | busca por nome/CNPJ/telefone/protocolo |
| Filas | BullMQ sobre Redis 7 | retentativas, backoff, jobs agendados (SLA) |
| Arquivos | S3 compatível (MinIO em desenvolvimento) com URLs pré-assinadas | spec §19, §21 |
| Autenticação | Sessões opacas em cookie `httpOnly` + Argon2id + TOTP (RFC 6238) | revogação imediata (ver SECURITY.md) |
| Relatórios | `exceljs` (XLSX), CSV em stream, PDF via `@react-pdf/renderer` ou Playwright | spec §16 |
| Testes | Vitest (unidade), Supertest + Testcontainers (integração com Postgres/Redis reais), Playwright (E2E) | spec §23 fase 6 |
| Observabilidade | `pino` (logs JSON), `/health` e `/ready`, Bull Board (somente admin), métricas Prometheus opcionais | spec §18 "monitoramento" |
| Infra | Docker, Docker Compose, Nginx, Let's Encrypt, Ubuntu 24.04 | spec §19 |

> Versões exatas serão fixadas no `pnpm-lock.yaml` na Fase 1.

---

## 4. Estrutura do repositório proposta

```
forvant/
├── apps/
│   ├── web/                    Next.js — Central de Atendimento, administração, dashboard
│   │   └── src/{app,components,features,lib,styles}
│   └── api/                    NestJS — dois entrypoints: main.ts (api) e worker.ts (worker)
│       ├── prisma/             schema.prisma, migrations/, seed (somente desenvolvimento)
│       └── src/
│           ├── common/         guards, interceptors, filtros, contexto de tenant, auditoria
│           ├── infra/          prisma, redis, filas, storage (S3), mailer, relógio
│           └── modules/        um diretório por módulo (tabela abaixo)
├── packages/
│   ├── shared/                 schemas zod, enums, tipos de DTO e eventos WebSocket
│   ├── ui/                     tokens Forvant + componentes shadcn customizados
│   └── config/                 eslint, tsconfig, prettier
├── infra/
│   ├── docker/                 Dockerfiles
│   ├── nginx/                  configuração de produção
│   └── backup/                 scripts de backup e teste de restauração
├── legacy/zapgestao/           código atual, congelado (após aprovação)
├── docker-compose.yml          desenvolvimento
├── docker-compose.prod.yml     produção
└── *.md                        documentação
```

### 4.1. Módulos do backend

| Módulo | Responsabilidade | Tabelas principais |
|---|---|---|
| `organizations` | tenants, configurações, marca (logo/cores) | organizations |
| `auth` | login, sessões, 2FA, recuperação de senha | users, sessions |
| `iam` | papéis, permissões, escopo por departamento (RBAC) | roles, permissions, role_permissions, user_permissions |
| `users` | colaboradores, status de disponibilidade, assinatura, limite simultâneo | users, user_status_history |
| `departments` | departamentos, filas, membros, supervisores, regras de distribuição | departments, department_users, queues |
| `calendar` | horário comercial, feriados, recessos, cálculo de tempo útil | business_hours, holidays |
| `contacts` | pessoas físicas e jurídicas, vínculos contato↔empresa, carteira | contacts, companies, contact_companies, contact_phones |
| `channels` | números conectados, credenciais, abstração de provedor | channels |
| `whatsapp` | adaptador da Cloud API: webhook, envio, mídia, templates, janela 24 h | webhook_events, message_templates |
| `conversations` | relacionamento contato × canal, janela de atendimento | conversations |
| `tickets` | protocolo, status, prioridade, linha do tempo, abertura/encerramento | tickets, protocol_sequences, ticket_status_history |
| `messages` | mensagens, anexos, identificação do atendente, status de entrega | messages, attachments |
| `routing` | distribuição (manual, round-robin, menor carga, disponibilidade, carteira, especialidade) | ticket_assignments, routing_state |
| `transfers` | transferências com motivo, travas de resposta | ticket_transfers |
| `bot` | menu automático e fluxos de triagem | bot_flows |
| `automations` | mensagens automáticas configuráveis (abertura, identificação, transferência, encerramento, ausência) | auto_message_templates |
| `quick-replies` | biblioteca com variáveis | quick_replies |
| `notes` | anotações internas, menções, pedidos de apoio | internal_notes, note_mentions |
| `sla` | políticas, cálculo de prazos, alertas | sla_policies, ticket_sla |
| `notifications` | notificações internas em tempo real | notifications |
| `surveys` | pesquisa de satisfação | satisfaction_surveys |
| `reports` | dashboard, indicadores, exportações | views materializadas, export_jobs |
| `audit` | trilha de auditoria imutável | audit_logs |
| `realtime` | gateway WebSocket, salas, autorização de inscrição | — |

Regra de dependência: módulos se comunicam por **serviços públicos** ou por **eventos de domínio** (`@nestjs/event-emitter`
dentro do processo; BullMQ entre processos). Nenhum módulo acessa diretamente as tabelas de outro.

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
| `inbound` | webhook | worker | 1 job por `webhook_events.id` (`jobId` = id → deduplicação); ordenação por conversa via lock |
| `outbound` | API (envio do atendente, automações) | worker | retentativa exponencial (5 tentativas, 2 s → 2 min); erros 4xx não retentáveis vão direto para falha |
| `media` | worker (inbound) / API (upload) | worker | baixa da Meta → S3; calcula hash e tipo MIME real |
| `sla` | job repetitivo a cada minuto | worker | marca vencidos e próximos do vencimento, notifica |
| `notifications` | vários | worker | e-mail opcional, notificações internas |
| `reports` | API | worker | exportações grandes (XLSX/PDF) com link temporário |
| `maintenance` | agendado | worker | retenção LGPD, limpeza de sessões e eventos antigos |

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
- Eventos (tipados em `packages/shared`): `message.created`, `message.status`, `ticket.created`, `ticket.updated`,
  `ticket.assigned`, `ticket.transferred`, `note.created`, `presence.changed`, `sla.warning`, `notification.created`.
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

## 10. Decisões pendentes de aprovação

1. **Reescrita em novo projeto** (com ZapGestão movido para `legacy/`) em vez de evolução incremental do código atual.
2. **Monorepo pnpm + Turborepo** com `apps/web`, `apps/api` (api + worker) e `packages/*`.
3. **Sessões opacas** em vez de JWT (revogação imediata exigida pela seção 21).
4. **Remover campanhas** do escopo v1 (R4).
5. **Número de WhatsApp**: migrar o atual ou contratar um novo (R2).
6. **Provedor S3** de produção (ex.: MinIO na própria VPS, Cloudflare R2, AWS S3 em `sa-east-1`, Backblaze B2).
7. **Paleta do modo escuro** (SOFTWARE_DESIGN.md §11).
8. **Isolamento por organização**: filtro obrigatório na aplicação desde a Fase 1 + Row Level Security no PostgreSQL na Fase 6.

Ver registros de decisão em [SOFTWARE_DESIGN.md §13](SOFTWARE_DESIGN.md#13-registro-de-decisões-adr).
