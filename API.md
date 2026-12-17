# API — FORVANT Atendimento

> **Status: PROPOSTA — aguardando aprovação.** Atende ao item 6 da seção 26.
> A referência definitiva será gerada pelo Swagger/OpenAPI (`/api/docs`, somente fora de produção ou com login de admin).

## 1. Convenções

- Base: `https://<domínio>/api/v1` · JSON UTF-8 · datas ISO 8601 em UTC.
- Autenticação: cookie de sessão `__Host-fvt_session` (`HttpOnly`, `Secure`, `SameSite=Lax`) + cabeçalho
  `X-CSRF-Token` em métodos de escrita. Integrações futuras: tokens de API por organização com escopos.
- Autorização: cada rota declara permissões (`@RequirePermissions('ticket.reply')`) e escopo de departamento.
  Recurso inexistente **ou** sem permissão → `404` (não revela existência), ação proibida em recurso visível → `403`.
- Paginação por cursor: `?limit=50&cursor=…` → `{ data: [...], nextCursor }`.
- Filtros por query string; ordenação `?sort=-updated_at`.
- Idempotência: `Idempotency-Key` aceito em `POST` de criação; mensagens usam `clientMessageId`.
- Concorrência otimista: recursos versionados retornam `ETag`; `PATCH` com `If-Match` → `412` se desatualizado.
- Erros (RFC 9457): `{ "type", "title", "status", "detail", "code", "requestId", "errors": [{ "field", "message" }] }`.
- Rate limit: cabeçalhos `RateLimit-*`; `429` com `Retry-After`.

Legenda de permissões: **A** administrador · **S** supervisor (departamentos autorizados) · **T** atendente · **U** auditor (somente leitura).

## 2. Autenticação e sessão

| Método | Rota | Descrição | Acesso |
|---|---|---|---|
| POST | `/auth/login` | e-mail + senha → sessão parcial se 2FA ativo | público (rate limit) |
| POST | `/auth/2fa/verify` | código TOTP ou de recuperação → sessão completa | sessão parcial |
| POST | `/auth/logout` | revoga a sessão atual | autenticado |
| GET | `/auth/me` | usuário, papel, permissões efetivas, departamentos | autenticado |
| POST | `/auth/2fa/setup` · `/auth/2fa/enable` · `/auth/2fa/disable` | cadastro do autenticador | autenticado |
| POST | `/auth/password/forgot` · `/auth/password/reset` | recuperação por e-mail com token de uso único | público |
| POST | `/auth/password/change` | troca de senha (revoga outras sessões) | autenticado |
| GET / DELETE | `/auth/sessions`, `/auth/sessions/:id` | listar e encerrar sessões próprias | autenticado |

## 3. Organização, usuários e acesso

| Método | Rota | Descrição | Acesso |
|---|---|---|---|
| GET / PATCH | `/organization` | dados, fuso, prefixo de protocolo, marca, modo de identificação | A |
| POST | `/organization/branding/logo` | envio de logotipo | A |
| GET / POST | `/users` | listar / convidar colaborador | A (S lê do seu dpto) |
| GET / PATCH | `/users/:id` | perfil, cargo, departamentos, limite simultâneo, horário | A |
| POST | `/users/:id/deactivate` | desligamento: revoga sessões, devolve protocolos à fila | A |
| POST | `/users/:id/sessions/revoke` | encerra todas as sessões | A |
| PUT | `/me/status` | online, ocupado, ausente, intervalo, offline, férias | autenticado |
| PATCH | `/me/profile` | nome de exibição, foto, assinatura | autenticado |
| GET | `/roles`, `/permissions` | catálogo | A |
| POST / PATCH / DELETE | `/roles`, `/roles/:id` | papéis personalizados | A |
| PUT | `/users/:id/permissions` | exceções individuais (conceder/negar) | A |

## 4. Departamentos, filas e calendário

| Método | Rota | Descrição | Acesso |
|---|---|---|---|
| GET / POST | `/departments` | listar / criar | A (S/T leem os seus) |
| GET / PATCH / DELETE | `/departments/:id` | regras de distribuição, horário, ativo | A |
| PUT | `/departments/:id/members` | membros, papel (atendente/supervisor), especialidades | A, S |
| GET / POST / PATCH | `/departments/:id/queues` | filas | A, S |
| GET / POST / PATCH | `/business-hours` | expedientes | A |
| GET / POST / PATCH / DELETE | `/holidays` | feriados, férias coletivas, recessos | A |

## 5. Clientes

| Método | Rota | Descrição | Acesso |
|---|---|---|---|
| GET | `/contacts?q=&tag=&companyId=` | busca por nome, telefone, CPF | A, S, T, U |
| POST / PATCH / DELETE | `/contacts`, `/contacts/:id` | cadastro PF | A, S, T |
| GET | `/contacts/:id/tickets` | histórico de protocolos (filtrado pelo acesso do usuário) | A, S, T, U |
| GET | `/companies?q=` | busca por razão social, fantasia, CNPJ | A, S, T, U |
| POST / PATCH / DELETE | `/companies`, `/companies/:id` | cadastro PJ, regime, carteira, responsáveis | A, S |
| PUT | `/companies/:id/contacts` | vínculos contato↔empresa e escopos autorizados | A, S |
| PUT | `/companies/:id/owners` | responsável fixo por departamento | A, S |
| POST | `/contacts/import` | CSV (assíncrono, retorna `jobId`) | A |

## 6. Central de atendimento

| Método | Rota | Descrição | Acesso |
|---|---|---|---|
| GET | `/tickets` | lista com `view=all\|mine\|waiting\|unassigned\|in_progress\|awaiting_customer\|awaiting_internal\|scheduled\|closed\|favorites\|unread`, `q` (cliente, telefone, CNPJ, protocolo), `departmentId`, `assigneeId`, `priority`, `from`, `to` | A, S, T, U |
| GET | `/tickets/counters` | contadores por visão (para o menu) | A, S, T |
| POST | `/tickets` | abertura manual (contato, empresa, assunto, departamento, prioridade) | A, S, T |
| GET | `/tickets/:id` | detalhes + SLA + responsável | A, S, T, U |
| PATCH | `/tickets/:id` | assunto, tipo, empresa, etiquetas, prioridade (`If-Match`) | A, S, responsável |
| POST | `/tickets/:id/claim` | assumir protocolo da fila (`409` se outro assumiu) | A, S, T |
| POST | `/tickets/:id/assign` | atribuir a um atendente | A, S |
| POST | `/tickets/:id/transfer` | `{ toDepartmentId?, toQueueId?, toUserId?, reason, note? }` | A, S, responsável |
| POST | `/tickets/:id/status` | `{ status, reason?, scheduledFor? }` | A, S, responsável |
| POST | `/tickets/:id/close` | `{ reason, sendClosingMessage, sendSurvey }` | A, S, responsável |
| POST | `/tickets/:id/reopen` | reabrir | A, S |
| PUT / DELETE | `/tickets/:id/favorite` | favoritar (por usuário) | A, S, T |
| POST | `/tickets/:id/read` | marca como lido | A, S, T |
| GET | `/tickets/:id/timeline` | status, atribuições, transferências, SLA, mensagens de sistema | A, S, T, U |
| POST | `/conversations/:id/current-ticket` | define o protocolo corrente da conversa | A, S, responsável |

### 6.1. Mensagens, anexos e notas

| Método | Rota | Descrição | Acesso |
|---|---|---|---|
| GET | `/conversations/:id/messages?ticketId=&before=` | histórico cronológico paginado | A, S, T, U |
| POST | `/tickets/:id/messages` | `{ clientMessageId, type, body?, attachmentId?, replyToId?, quickReplyId? }` → `202` | responsável, S/A com `ticket.intervene` |
| POST | `/tickets/:id/messages/template` | envio de template aprovado (janela fechada) | responsável, S, A |
| POST | `/messages/:id/retry` | reenviar mensagem `failed` | responsável, S, A |
| POST | `/attachments` | upload: retorna URL pré-assinada de envio (`PUT` direto ao S3) + `attachmentId` | A, S, T |
| GET | `/attachments/:id/url` | URL temporária de leitura (5 min), auditada | quem tem acesso ao protocolo |
| GET / POST | `/tickets/:id/notes` | anotações internas, menções `@usuario`, pedido de apoio | A, S, T (U lê) |
| PATCH / DELETE | `/notes/:id` | editar/remover em até 15 min (mantém histórico) | autor |

## 7. Configuração operacional

| Método | Rota | Descrição | Acesso |
|---|---|---|---|
| GET / POST / PATCH / DELETE | `/quick-replies` | por departamento, com variáveis | A, S (T lê) |
| POST | `/quick-replies/:id/render?ticketId=` | pré-visualização com variáveis preenchidas | A, S, T |
| GET / PUT | `/auto-messages/:key` | mensagens automáticas | A |
| POST | `/auto-messages/:key/preview` | pré-visualização | A |
| GET / PUT | `/channels/:id/bot-flow` | menu automático (versão nova a cada salvamento) | A |
| GET / POST / PATCH | `/sla-policies` | políticas de SLA | A |
| GET / POST / PATCH / DELETE | `/tags` | etiquetas | A, S |

## 8. Canais e WhatsApp

| Método | Rota | Descrição | Acesso |
|---|---|---|---|
| GET / POST / PATCH | `/channels` | números conectados (credenciais nunca retornadas) | A |
| GET | `/channels/:id/health` | estado, último webhook, erros recentes, qualidade do número | A |
| POST | `/channels/:id/templates/sync` | sincroniza templates aprovados na Meta | A |
| GET | `/channels/:id/templates` | lista templates | A, S, T |
| GET | `/webhooks/whatsapp/:channelKey` | verificação (`hub.mode`, `hub.verify_token`, `hub.challenge`) | Meta |
| POST | `/webhooks/whatsapp/:channelKey` | eventos (assinatura `X-Hub-Signature-256` obrigatória) | Meta |
| GET | `/integrations/events?status=failed` | monitoramento de eventos e envios com falha | A |
| POST | `/integrations/events/:id/reprocess` | reprocessar evento | A |

## 9. Indicadores, relatórios, avaliações e auditoria

| Método | Rota | Descrição | Acesso |
|---|---|---|---|
| GET | `/dashboard/summary?from&to&departmentId&userId&companyId` | totais, abertos, encerrados, aguardando, atrasados, TMPR, TMR, % SLA, transferências, satisfação, online | A, S (dptos autorizados) |
| GET | `/dashboard/by-department`, `/dashboard/by-user`, `/dashboard/heatmap` | séries e mapa de demanda por hora | A, S |
| POST | `/reports/exports` | `{ report, format: xlsx\|csv\|pdf, filters }` → `jobId` (respeita permissões, auditado) | A, S, U (se permitido) |
| GET | `/reports/exports/:id` | situação + URL temporária | solicitante |
| GET | `/surveys?…` | respostas da pesquisa | A, S |
| PATCH | `/surveys/:id` | acompanhamento do supervisor (tratativa) | A, S |
| GET | `/audit-logs?entityType&entityId&actorId&from&to` | trilha de auditoria | A, U |
| GET | `/notifications`, `POST /notifications/read` | notificações do usuário | autenticado |

## 10. Saúde

| Método | Rota | Descrição |
|---|---|---|
| GET | `/health` | processo vivo (sem dependências) |
| GET | `/ready` | Postgres, Redis e S3 acessíveis |

## 11. WebSocket (`wss://<domínio>/ws`, Socket.IO)

| Direção | Evento | Payload resumido |
|---|---|---|
| cliente → servidor | `subscribe` | `{ room: 'ticket:<id>' \| 'dept:<id>' }` (verificado por permissão) |
| servidor → cliente | `message.created` / `message.status` | `{ ticketId, conversationId, message }` |
| servidor → cliente | `ticket.created` / `ticket.updated` / `ticket.assigned` / `ticket.transferred` | `{ ticket }` |
| servidor → cliente | `note.created` | `{ ticketId, note }` |
| servidor → cliente | `typing` | `{ ticketId, userId }` (entre atendentes) |
| servidor → cliente | `presence.changed` | `{ userId, status }` |
| servidor → cliente | `sla.warning` / `sla.breached` | `{ ticketId, kind, dueAt }` |
| servidor → cliente | `notification.created` | `{ notification }` |
| servidor → cliente | `session.revoked` | força logout |
