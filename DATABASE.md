# Banco de dados — FORVANT Atendimento

> **Status: IMPLEMENTADO (v1.0).** Atende ao item 4 da seção 26 e à seção 20 da especificação.
> PostgreSQL 16 · Prisma ORM · migrations versionadas em `apps/api/prisma/migrations`.
> **Fonte da verdade:** `apps/api/prisma/schema.prisma`. Este documento explica o modelo e as regras; nomes de
> colunas podem variar ligeiramente — em caso de divergência, vale o schema. A seção 8 lista as diferenças
> deliberadas em relação ao desenho inicial.

## 1. Convenções

- Tabelas e colunas em `snake_case` no banco; modelos Prisma em `PascalCase` com `@@map`/`@map`.
- Chave primária `id uuid` gerada pelo Prisma (`@default(uuid())`); `audit_logs` usa `bigint` sequencial.
- Toda tabela de negócio tem `organization_id uuid not null` (isolamento multiempresa), `created_at timestamptz`,
  `updated_at timestamptz`. Tabelas de histórico são **somente inserção** (sem `updated_at`).
- Exclusão lógica (`deleted_at`) em cadastros (usuários, contatos, empresas, departamentos). Histórico nunca é apagado
  fora da política de retenção.
- Chaves estrangeiras sempre declaradas; `ON DELETE RESTRICT` por padrão, `CASCADE` só em tabelas de junção.
- Datas em UTC (`timestamptz`); o fuso da organização (`America/Sao_Paulo`) é aplicado na apresentação e no cálculo de SLA/protocolo.
- Enumerações como `enum` do PostgreSQL via Prisma.
- Extensão `pg_trgm` (busca aproximada por nome, CNPJ, telefone e protocolo). E-mails são normalizados em minúsculas pela aplicação.

## 2. Modelo entidade-relacionamento

### 2.1. Identidade, acesso e estrutura

```mermaid
erDiagram
  organizations ||--o{ users : possui
  organizations ||--o{ departments : possui
  organizations ||--o{ roles : define
  roles ||--o{ role_permissions : concede
  permissions ||--o{ role_permissions : ""
  users }o--|| roles : "papel"
  users ||--o{ user_permissions : "exceções"
  permissions ||--o{ user_permissions : ""
  users ||--o{ sessions : abre
  users ||--o{ department_users : participa
  departments ||--o{ department_users : tem
  departments ||--o{ queues : tem
  departments }o--o| business_hours : segue
  business_hours ||--o{ business_hours_intervals : contém
  organizations ||--o{ holidays : cadastra

  organizations { uuid id PK
    text name
    text slug UK
    text timezone
    jsonb branding
    jsonb settings }
  users { uuid id PK
    uuid organization_id FK
    text full_name
    text display_name
    citext email
    text job_title
    uuid primary_department_id FK
    uuid role_id FK
    text password_hash
    text totp_secret_enc
    text signature
    user_status status
    int max_concurrent_tickets
    timestamptz deactivated_at }
  departments { uuid id PK
    uuid organization_id FK
    text name
    text code
    distribution_mode distribution_mode
    uuid business_hours_id FK
    bool active }
  department_users { uuid department_id FK
    uuid user_id FK
    dept_member_role member_role
    text[] specialties }
  queues { uuid id PK
    uuid department_id FK
    text name
    int priority_weight }
  roles { uuid id PK
    uuid organization_id FK
    text key
    text name
    bool system }
  permissions { text key PK
    text description }
```

### 2.2. Clientes e canais

```mermaid
erDiagram
  contacts ||--o{ contact_companies : representa
  companies ||--o{ contact_companies : ""
  contacts ||--o{ contact_phones : tem
  companies }o--o| users : "carteira (responsável)"
  companies ||--o{ company_department_owners : "responsável fixo por dpto"
  channels ||--o{ conversations : recebe
  contacts ||--o{ conversations : participa

  contacts { uuid id PK
    uuid organization_id FK
    person_type person_type
    text name
    text cpf
    citext email
    text notes
    bool marketing_opt_in
    timestamptz opt_in_at }
  contact_phones { uuid id PK
    uuid contact_id FK
    text e164 UK
    text wa_id
    bool primary }
  companies { uuid id PK
    uuid organization_id FK
    text cnpj
    text legal_name
    text trade_name
    tax_regime tax_regime
    text legal_representative
    uuid responsible_department_id FK
    uuid portfolio_owner_id FK }
  contact_companies { uuid contact_id FK
    uuid company_id FK
    text role
    text[] allowed_scopes
    bool verified }
  channels { uuid id PK
    uuid organization_id FK
    channel_kind kind
    text display_phone
    text external_phone_id UK
    text waba_id
    bytea credentials_enc
    channel_status status }
  conversations { uuid id PK
    uuid organization_id FK
    uuid channel_id FK
    uuid contact_id FK
    uuid current_ticket_id FK
    timestamptz last_inbound_at
    timestamptz window_expires_at
    bot_state bot_state }
```

`conversations` tem índice único `(channel_id, contact_id)`: **uma conversa por contato e canal** (seção 20).

### 2.3. Protocolos, mensagens e operação

```mermaid
erDiagram
  conversations ||--o{ tickets : "origina"
  conversations ||--o{ messages : contém
  tickets ||--o{ messages : "agrupa (quando aplicável)"
  messages ||--o{ attachments : anexa
  tickets ||--o{ ticket_status_history : registra
  tickets ||--o{ ticket_assignments : registra
  tickets ||--o{ ticket_transfers : registra
  tickets ||--o{ internal_notes : tem
  internal_notes ||--o{ attachments : anexa
  internal_notes ||--o{ note_mentions : menciona
  tickets ||--o{ ticket_tags : ""
  tags ||--o{ ticket_tags : ""
  tickets ||--o| ticket_sla : mede
  sla_policies ||--o{ ticket_sla : aplica
  tickets ||--o| satisfaction_surveys : avalia
  companies ||--o{ tickets : "refere-se a"

  tickets { uuid id PK
    uuid organization_id FK
    text protocol UK
    uuid conversation_id FK
    uuid contact_id FK
    uuid company_id FK
    uuid channel_id FK
    text subject
    text request_type
    ticket_status status
    ticket_priority priority
    uuid initial_department_id FK
    uuid current_department_id FK
    uuid queue_id FK
    uuid initial_assignee_id FK
    uuid assignee_id FK
    ticket_origin origin
    timestamptz opened_at
    timestamptz first_human_response_at
    timestamptz due_at
    timestamptz scheduled_for
    timestamptz closed_at
    text close_reason
    uuid closed_by FK
    bool favorite
    int version }
  messages { uuid id PK
    uuid organization_id FK
    uuid conversation_id FK
    uuid ticket_id FK
    message_direction direction
    message_author author_type
    uuid author_user_id FK
    message_type type
    text body
    text body_sent
    uuid reply_to_id FK
    text external_id
    text client_message_id
    delivery_status status
    text error
    timestamptz sent_at }
  attachments { uuid id PK
    uuid organization_id FK
    uuid message_id FK
    uuid note_id FK
    text storage_key
    text file_name
    text mime_type
    bigint size_bytes
    text sha256
    text external_media_id
    attachment_status status }
  ticket_transfers { uuid id PK
    uuid ticket_id FK
    uuid from_department_id FK
    uuid to_department_id FK
    uuid from_user_id FK
    uuid to_user_id FK
    uuid to_queue_id FK
    uuid performed_by FK
    text reason
    text internal_note
    timestamptz created_at }
  ticket_status_history { uuid id PK
    uuid ticket_id FK
    ticket_status from_status
    ticket_status to_status
    uuid changed_by FK
    text reason
    timestamptz created_at }
  internal_notes { uuid id PK
    uuid ticket_id FK
    uuid author_id FK
    note_kind kind
    text body }
  ticket_sla { uuid ticket_id PK
    uuid policy_id FK
    timestamptz first_response_due_at
    timestamptz resolution_due_at
    int paused_seconds
    timestamptz paused_since
    bool first_response_breached
    bool resolution_breached }
  satisfaction_surveys { uuid id PK
    uuid ticket_id FK
    uuid department_id FK
    uuid user_id FK
    smallint score
    text comment
    survey_status status
    timestamptz answered_at }
```

### 2.4. Configuração, integração e auditoria

| Tabela | Finalidade | Campos-chave |
|---|---|---|
| `quick_replies` | biblioteca de respostas | `department_id` (nulo = todos), `shortcut`, `title`, `body` (com variáveis `{{cliente.nome}}`…), `attachment_id` |
| `message_templates` | templates aprovados pela Meta | `channel_id`, `name`, `language`, `category`, `components jsonb`, `status`, `synced_at` |
| `auto_message_templates` | textos automáticos editáveis (abertura, identificação, transferência, encerramento, fora do horário, pesquisa) | `key`, `department_id` (opcional), `body`, `active` |
| `bot_flows` | menu automático | `channel_id`, `version`, `definition jsonb` (nós, opções, destino), `active` |
| `business_hours` / `business_hours_intervals` | expediente | `weekday`, `start_time`, `end_time` |
| `holidays` | feriados, férias coletivas, recessos | `date_start`, `date_end`, `kind`, `department_id` (opcional), `message_override` |
| `sla_policies` | prazos | `department_id`, `request_type`, `priority`, `first_response_minutes`, `resolution_minutes`, `pause_on_statuses ticket_status[]`, `business_hours_only` |
| `tags` / `ticket_tags` / `company_tags` | etiquetas | `name`, `color`, `scope` |
| `notifications` | notificações internas | `user_id`, `type`, `payload jsonb`, `read_at` |
| `webhook_events` | eventos brutos recebidos | `channel_id`, `provider`, `external_event_key` **único**, `payload jsonb`, `signature_valid`, `status`, `attempts`, `error`, `processed_at` |
| `audit_logs` | trilha imutável | `actor_user_id`, `action`, `entity_type`, `entity_id`, `before jsonb`, `after jsonb`, `ip`, `user_agent`, `request_id`, `prev_hash`, `hash` |
| `protocol_sequences` | numeração de protocolos | PK `(organization_id, day date)`, `last_value bigint` |
| `routing_state` | ponteiro do round-robin | PK `(department_id)`, `last_user_id`, `updated_at` |
| `sessions` | sessões de login | `token_hash` único, `user_id`, `ip`, `user_agent`, `expires_at`, `revoked_at`, `mfa_verified` |
| `export_jobs` | exportações de relatório | `requested_by`, `format`, `filters`, `storage_key`, `expires_at` |
| `consents` | consentimento para comunicação iniciada pela empresa | `contact_id`, `purpose`, `granted_at`, `revoked_at`, `source` |

## 3. Enumerações

| Enum | Valores |
|---|---|
| `user_status` | `online`, `busy`, `away`, `break`, `offline`, `vacation` |
| `ticket_status` | `new`, `awaiting_distribution`, `awaiting_agent`, `in_progress`, `awaiting_customer`, `awaiting_internal`, `transfer_pending`, `scheduled`, `resolved`, `closed`, `reopened`, `cancelled` |
| `ticket_priority` | `low`, `normal`, `high`, `urgent` |
| `distribution_mode` | `manual`, `auto_department`, `round_robin`, `least_active`, `availability`, `portfolio`, `specialty` |
| `message_direction` | `inbound`, `outbound`, `system` |
| `message_author` | `contact`, `user`, `bot`, `automation`, `system` |
| `message_type` | `text`, `image`, `document`, `audio`, `video`, `sticker`, `location`, `contacts`, `template`, `interactive`, `reaction`, `unsupported` |
| `delivery_status` | `queued`, `sent`, `delivered`, `read`, `failed` (só avança nessa ordem, exceto `failed`) |
| `signature_mode` | `every_message`, `first_message`, `first_and_after_transfer` |
| `note_kind` | `note`, `help_request`, `technical_guidance` |

Os rótulos em português da interface ficam em `apps/web/lib/format.ts`.

## 4. Regras de integridade críticas

| Regra | Implementação |
|---|---|
| Protocolo único | `UNIQUE (protocol)` em `tickets` + sequência transacional (abaixo) |
| Mensagem de webhook não duplica | `UNIQUE (channel_id, external_id)` em `messages` (parcial: `WHERE external_id IS NOT NULL`) e `UNIQUE (provider, external_event_key)` em `webhook_events` |
| Envio do atendente não duplica (duplo clique, reenvio após queda) | `UNIQUE (author_user_id, client_message_id)` em `messages` |
| Uma conversa por contato e canal | `UNIQUE (channel_id, contact_id)` em `conversations` |
| Um telefone por contato na organização | `UNIQUE (organization_id, e164)` em `contact_phones` |
| CPF/CNPJ únicos por organização | índices únicos parciais `WHERE deleted_at IS NULL` |
| Atribuição concorrente | `UPDATE tickets SET assignee_id = $u, version = version + 1 WHERE id = $t AND version = $v` — 0 linhas → conflito 409 |
| Mensagem pertence à mesma conversa do protocolo | verificação no serviço + `CHECK` via trigger |
| Status de entrega só avança | `UPDATE … WHERE status_rank(status) < status_rank($novo)` |
| Anotação interna nunca vira mensagem | tabelas distintas (`internal_notes` ≠ `messages`); a fila `outbound` só aceita ids de `messages` com `direction = 'outbound'` |
| Isolamento por organização | `organization_id` em todas as chaves de busca + extensão do Prisma que injeta o filtro; RLS na Fase 6 |

### 4.1. Geração do protocolo `FVT-AAAAMMDD-NNNNNN`

```sql
-- executado dentro da transação que cria o ticket
INSERT INTO protocol_sequences (organization_id, day, last_value)
VALUES ($1, (now() AT TIME ZONE $tz)::date, 1)
ON CONFLICT (organization_id, day)
DO UPDATE SET last_value = protocol_sequences.last_value + 1
RETURNING day, last_value;
```

- A linha da sequência fica bloqueada até o fim da transação: duas criações simultâneas recebem números distintos.
- Se a transação do ticket falhar, o incremento é desfeito junto (sem "buracos" por erro).
- O prefixo (`FVT`) vem de `organizations.settings.protocol_prefix` (preparação SaaS).
- Formato: `FVT-20261217-000001`. O contador reinicia por dia; seis dígitos comportam 999.999 protocolos/dia.
- Teste de concorrência obrigatório: 200 criações paralelas → 200 protocolos distintos e contíguos.

## 5. Índices de busca e desempenho

| Consulta | Índice |
|---|---|
| Lista de atendimentos por status/departamento/responsável | `tickets (organization_id, current_department_id, status, updated_at DESC)`, `tickets (assignee_id, status)` |
| Busca por protocolo | `UNIQUE (protocol)` |
| Busca por cliente (nome, razão social, fantasia) | GIN `pg_trgm` sobre `unaccent(lower(name))`, `legal_name`, `trade_name` |
| Busca por telefone / CPF / CNPJ | B-tree em `contact_phones.e164`, `contacts.cpf`, `companies.cnpj` (somente dígitos) |
| Histórico do chat | `messages (conversation_id, created_at, id)` e `messages (ticket_id, created_at)` |
| Não lidas | `conversation_reads (user_id, conversation_id, last_read_message_id)` |
| SLA vencendo | `ticket_sla (resolution_due_at) WHERE resolved = false` |
| Auditoria | `audit_logs (organization_id, entity_type, entity_id, created_at)` |

Relatórios pesados usam **views materializadas** atualizadas pelo worker (ex.: `mv_ticket_daily_stats`) para não
concorrer com a operação.

## 6. Migração de dados do ZapGestão (SQLite → PostgreSQL)

Script único e idempotente (`apps/api/scripts/import-zapgestao.ts`), executado em homologação antes da produção:

| Origem (SQLite) | Destino | Observação |
|---|---|---|
| `users` | `users` | senha **não** migrada: convite para redefinir + 2FA |
| `contacts` | `contacts` + `contact_phones` | `company` (texto livre) vira sugestão de vínculo para revisão manual |
| `tags`, `contact_tags` | `tags`, `company_tags`/`contact_tags` | |
| `quick_replies` | `quick_replies` | variáveis `{{primeiro_nome}}` convertidas |
| `conversations` + `messages` | `conversations` + `messages` + 1 ticket histórico encerrado por conversa (`origin = 'import'`) | mídias copiadas de `data/media` para o S3 |
| `campaigns` | não migradas | fora de escopo (ARCHITECTURE.md R4) |

## 7. Retenção (LGPD)

Configurável por organização em *Configurações › Organização* (`settings.retention`), executada diariamente pelo
worker (`MaintenanceService.retention`). Padrões, **a validar com o jurídico/contábil do escritório**:

| Dado | Retenção padrão | Após o prazo |
|---|---|---|
| Mensagens, anotações e anexos de protocolos encerrados/cancelados (`messagesDays` = 1825) | 5 anos (alinhado a prazos fiscais) | texto das mensagens e notas apagado, arquivos removidos do armazenamento; protocolo e metadados estatísticos preservados |
| `webhook_events` processados/ignorados (`webhookEventsDays` = 30) | 30 dias | exclusão |
| Sessões expiradas ou revogadas (`sessionsDays` = 90) | 90 dias | exclusão |
| `audit_logs` | indeterminado na v1 | *evolução:* arquivamento frio após 5 anos |
| Exportações de relatório | não armazenadas | geradas sob demanda e enviadas diretamente ao navegador |

## 8. Diferenças em relação ao desenho inicial

| Desenho inicial | Implementado | Motivo |
|---|---|---|
| `bot_flows` (tabela versionada) | `channels.bot_flow jsonb` (menu por número) | menu numerado simples; versionamento não necessário na v1 |
| `auto_message_templates` com `department_id` | `auto_messages (organization_id, key)`; textos padrão no código (`common/defaults.ts`) e personalizações no banco | restaurar padrão = apagar a personalização |
| `business_hours_intervals` | `business_hours.intervals jsonb` | intervalos sempre lidos em conjunto |
| `notifications.payload jsonb` | `notifications (type, title, body, ticket_id)` | consultas e exibição diretas |
| `export_jobs` | — | exportação síncrona em stream (CSV/XLSX/PDF) |
| `consents` | `contacts.marketing_opt_in` + `opt_in_at` | campanhas fora do escopo v1 |
| `deleted_at` em usuários e departamentos | `active` (desativação) | histórico de autoria preservado; exclusão lógica mantida em contatos e empresas |
| UUID v7 | UUID v4 | sem impacto funcional; ordenação usa `created_at` |

