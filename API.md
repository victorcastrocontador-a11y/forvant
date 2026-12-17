# API — FORVANT Atendimento

> **Status: IMPLEMENTADO (v1.0).** Esta tabela reflete os controladores em `apps/api/src/modules`.
> Fora de produção, a referência interativa (OpenAPI) fica em `http://localhost:4000/api/docs`.

## 1. Convenções

- Base: `https://<domínio>/api/v1` · JSON UTF-8 · datas ISO 8601 em UTC.
- **Sessão:** cookie `__Host-fvt_session` em produção (`fvt_session` em desenvolvimento) — `HttpOnly`, `Secure`
  (produção), `SameSite=Lax`. Expira por inatividade (`SESSION_IDLE_TIMEOUT_MINUTES`) e por prazo absoluto.
- **Anti-CSRF:** toda requisição de escrita (`POST/PUT/PATCH/DELETE`) autenticada deve enviar
  `X-Requested-With: fvt`; sem ele → `403 csrf`. O cabeçalho não pode ser enviado por formulários de outros sites e
  força o *preflight* CORS, que a API não autoriza para outras origens.
- **Autorização:** cada rota exige uma permissão (coluna *Permissão*) e, para protocolos, o escopo de departamento
  e atribuição (`AccessService`). Protocolo de outro departamento → `404` (não revela existência); ação proibida em
  protocolo visível → `403`. Sem permissão indicada = qualquer usuário autenticado.
- **Paginação:** protocolos por cursor (`?limit=50&cursor=<id>` → `{ data, nextCursor }`); clientes e empresas por página (`?page=1`); auditoria por `before=<id>`.
- **Idempotência:** envio de mensagem exige `clientMessageId` (8–64 caracteres); repetir o mesmo id devolve a mesma mensagem.
- **Erros** (RFC 9457, `application/problem+json`):
  `{ "type", "title", "status", "detail", "code", "errors": [{ "field", "message" }], "requestId" }`.
  Códigos de sessão: `unauthenticated` (401), `mfa_required` (401), `mfa_setup_required` (403),
  `password_change_required` (403), `csrf` (403), `forbidden` (403).
- **Limites:** login e verificação 2FA limitados por conta e por IP (Redis) e pelo Nginx (`429`).

## 2. Autenticação e sessão (`auth`)

| Método | Rota | Descrição | Permissão |
|---|---|---|---|
| POST | `/auth/login` | `{email, password}` → cria sessão; `{mfaRequired}` indica se falta o 2FA | público |
| POST | `/auth/2fa/verify` | `{code}` TOTP ou código de recuperação → completa a sessão | sessão parcial |
| POST | `/auth/2fa/setup` | gera segredo e QR Code | autenticado |
| POST | `/auth/2fa/enable` | `{code}` → ativa e devolve os códigos de recuperação (exibidos uma vez) | autenticado |
| POST | `/auth/2fa/disable` | `{password}`; recusado se o perfil exige 2FA (`settings.mfaRequiredRoles`) | autenticado |
| POST | `/auth/logout` | encerra a sessão atual | autenticado |
| GET | `/auth/me` | usuário, perfil, permissões efetivas, departamentos, estado de 2FA/senha | autenticado |
| POST | `/auth/password/change` | `{current, next}`; encerra as demais sessões | autenticado |
| POST | `/auth/password/forgot` | `{email}`; resposta idêntica exista ou não o e-mail; link válido por 30 min | público |
| POST | `/auth/password/reset` | `{token, password}`; encerra todas as sessões | público |
| GET | `/auth/sessions` | sessões ativas próprias (IP, navegador, última atividade) | autenticado |
| DELETE | `/auth/sessions/:id` | encerra uma sessão própria | autenticado |

## 3. Usuários, perfis e departamentos

| Método | Rota | Descrição | Permissão |
|---|---|---|---|
| GET | `/users` | lista; dados completos (e-mail, perfil, 2FA, permissões) só com `user.manage` | autenticado |
| POST | `/users` | cria → `{id, temporaryPassword}` (troca obrigatória no 1º acesso) | `user.manage` |
| PATCH | `/users/:id` | dados, perfil, departamentos, limite simultâneo, assinatura, escala | `user.manage` |
| PUT | `/users/:id/permissions` | `{extra[], denied[]}` ajustes individuais sobre o perfil | `user.manage` |
| POST | `/users/:id/deactivate` · `/activate` | desativa (protocolos voltam à fila) / reativa | `user.manage` |
| POST | `/users/:id/reset-password` | → `{temporaryPassword}`; encerra sessões | `user.manage` |
| POST | `/users/:id/reset-2fa` · `/sessions/revoke` | redefine 2FA / encerra sessões | `user.manage` |
| GET | `/users/:id/stats` | indicadores do atendente | `report.view` |
| GET | `/users/:id/avatar` | foto do usuário | autenticado |
| PUT | `/me/status` | `{status}` online, ocupado, ausente, pausa, offline | autenticado |
| GET / PATCH | `/me/profile` | perfil próprio (nome de exibição, assinatura) | autenticado |
| POST | `/me/avatar` | multipart `file` (JPG/PNG/WEBP até 2 MB) | autenticado |
| GET | `/permissions` | catálogo de permissões | autenticado |
| GET / POST / PATCH | `/roles`, `/roles/:id` | perfis `{name, permissions[]}`; Administrador sempre tem tudo | escrita: `user.manage` |
| GET | `/departments` | departamentos com membros | autenticado |
| POST / PATCH | `/departments`, `/departments/:id` | nome, sigla, distribuição, expediente, padrão, diretoria | `department.manage` |
| PUT | `/departments/:id/members` | `[{userId, isSupervisor, specialties[]}]`; supervisores editam o próprio departamento, mas só o admin nomeia supervisores | `department.manage` ou supervisor |

## 4. Protocolos e mensagens (`tickets`)

| Método | Rota | Descrição | Permissão |
|---|---|---|---|
| GET | `/tickets` | `view` (`mine`, `waiting`, `unassigned`, `in_progress`, `awaiting_customer`, `awaiting_internal`, `scheduled`, `closed`, `favorites`, `unread`, `all`), `q`, `departmentId`, `assigneeId`, `contactId`, `companyId`, `priority`, `status`, `from`, `to`, `cursor`, `limit` | escopo do usuário |
| GET | `/tickets/counters` | contadores por visão | escopo |
| POST | `/tickets` | abertura manual `{contactId, departmentId, companyId?, subject?, priority?, assignToMe?, makeCurrent?}` | `ticket.create` |
| GET | `/tickets/:id` | detalhe + permissões do usuário sobre o protocolo (`reply`, `manage`, `claim`, `supervise`) e `windowOpen` (janela de 24 h) | escopo |
| GET | `/tickets/:id/timeline` | mensagens, notas e eventos; `all=1` inclui protocolos anteriores do contato; `before` pagina | escopo |
| GET | `/tickets/:id/history` | status, atribuições, transferências | escopo |
| PATCH | `/tickets/:id` | assunto, tipo de solicitação, prioridade, empresa, etiquetas | responsável/supervisão |
| POST | `/tickets/:id/claim` | assumir (corrida resolvida no banco: um vence, os demais recebem `409`) | `ticket.claim` |
| POST | `/tickets/:id/assign` | `{userId}` | `ticket.assign` |
| POST | `/tickets/:id/transfer` | `{toDepartmentId?, toUserId?, reason, note?}` | responsável/supervisão + `ticket.transfer` |
| POST | `/tickets/:id/status` | `{status, reason?, scheduledFor?}` (transições validadas) | responsável/supervisão |
| POST | `/tickets/:id/close` | `{reason, sendClosingMessage?, sendSurvey?}` | responsável/supervisão |
| POST | `/tickets/:id/reopen` | `{reason}` | responsável/supervisão |
| POST | `/tickets/:id/current` | define o protocolo que recebe as próximas mensagens do contato | responsável/supervisão |
| PUT / DELETE | `/tickets/:id/favorite` | favoritar | escopo |
| POST | `/tickets/:id/read` | marca como lido | escopo |
| POST | `/tickets/:id/messages` | `{clientMessageId, body?, attachmentIds?, replyToId?}` → lista de mensagens criadas; identificação do atendente aplicada pelo servidor; `409` se a janela de 24 h estiver fechada | responsável ou intervenção (`ticket.intervene`) |
| POST | `/tickets/:id/messages/template` | `{name, language, params[]}` modelo aprovado (fora da janela) | idem |
| POST | `/messages/:id/retry` | reenviar mensagem com falha | idem |
| POST | `/tickets/:id/notes` | `{body, kind: note\|help_request\|technical_guidance, mentions[], attachmentIds[]}` — **nunca enviadas ao WhatsApp** | escopo |
| PATCH / DELETE | `/notes/:id` | autor (edição registrada) | autor |

## 5. Anexos e arquivos

| Método | Rota | Descrição | Permissão |
|---|---|---|---|
| POST | `/attachments?ticketId=` | multipart `file` (até `UPLOAD_MAX_MB`); tipo validado pelo conteúdo | escopo do protocolo |
| GET | `/attachments/:id/url` | → `{url}` link assinado `/api/v1/files/:id?t=…` válido por `FILE_URL_TTL_SECONDS` (300 s); emissão auditada | escopo do protocolo |
| GET | `/files/:id?t=` | download (assinatura HMAC + expiração); `Content-Disposition` seguro | link assinado |

## 6. Clientes (`contacts`)

| Método | Rota | Descrição | Permissão |
|---|---|---|---|
| GET | `/contacts?q&tagId&companyId&page` · `/contacts/:id` | pessoas (CPF, telefones, empresas, protocolos) | `contact.read` |
| POST / PATCH | `/contacts`, `/contacts/:id` | `{name, cpf?, email?, notes?, phones[], tagIds?, marketingOptIn?}` (CPF e telefone validados) | `contact.write` |
| DELETE | `/contacts/:id` | **anonimiza** (LGPD): nome “Contato excluído”, apaga CPF, e-mail, observações, telefones, vínculos e etiquetas; auditado | `contact.delete` |
| POST | `/contacts/import` | CSV `nome;telefone;email;cpf;cnpj;razao_social` | `contact.import` |
| GET | `/companies?q&page` · `/companies/:id` | empresas (CNPJ, regime, contatos, carteira) | `contact.read` |
| POST / PATCH / DELETE | `/companies`, `/companies/:id` | CNPJ validado | `contact.write` / `contact.delete` |
| PUT | `/companies/:id/contacts` | vínculos `[{contactId, role, scopes[], verified}]` | `contact.write` |
| PUT | `/companies/:id/owners` | carteira: responsável por departamento | `contact.write` |

## 7. Configurações

| Método | Rota | Descrição | Permissão |
|---|---|---|---|
| GET / PATCH | `/organization` | nome, fuso, prefixo do protocolo, `settings` (identificação, reabertura, pesquisa, 2FA por perfil, alerta de SLA, retenção) | escrita: `settings.manage` |
| GET | `/auto-messages` | mensagens automáticas + variáveis disponíveis | autenticado |
| PUT / DELETE | `/auto-messages/:key` | `{body, active}` / restaurar padrão | `settings.manage` |
| POST | `/auto-messages/preview` | `{body}` → `{text, missing[]}` com dados de exemplo | autenticado |
| GET / POST / PATCH | `/business-hours` | expedientes `{name, isDefault, intervals[{weekday,start,end}]}` | escrita: `settings.manage` |
| GET / POST / DELETE | `/holidays` | feriados, recessos, férias coletivas (por organização ou departamento) | escrita: `settings.manage` |
| GET / POST / PATCH / DELETE | `/sla-policies` | prazos de 1ª resposta e solução, horas úteis, pausas; DELETE desativa | escrita: `settings.manage` |
| GET / POST / DELETE | `/tags` | etiquetas | escrita: `tag.manage` |
| GET / POST / PATCH / DELETE | `/quick-replies` | respostas rápidas; escrita para admin ou supervisor do departamento (`quickreply.manage`) | ver descrição |
| POST | `/quick-replies/:id/render?ticketId=` | texto com as variáveis do protocolo | escopo do protocolo |

## 8. WhatsApp, chatbot e integrações (`channels`)

| Método | Rota | Descrição | Permissão |
|---|---|---|---|
| GET | `/channels` | números (credenciais nunca retornadas; `webhookUrl` e `verifyToken` só com `channel.manage`) | autenticado |
| POST / PATCH | `/channels`, `/channels/:id` | `{kind: whatsapp_cloud\|sandbox, name, displayPhone, externalPhoneId, wabaId, accessToken, appSecret, isDefault, status}` | `channel.manage` |
| POST | `/channels/:id/rotate-webhook` | novo endereço e token do webhook | `channel.manage` |
| GET / PUT | `/channels/:id/bot-flow` | chatbot `{enabled, maxAttempts, askCompany, options[{key,label,departmentId,human}]}` (opção humana obrigatória) | escrita: `settings.manage` |
| GET | `/channels/:id/health` | último evento, erro, enviadas/recebidas/falhas em 24 h, eventos pendentes/falhos | `channel.manage` |
| GET / POST | `/channels/:id/templates` · `/templates/sync` | modelos aprovados na Meta | sync: `channel.manage` |
| POST | `/channels/:id/sandbox/inbound` | `{from, name?, text?, file?}` simula mensagem do cliente — **somente fora de produção** | `channel.manage` |
| GET | `/webhooks/whatsapp/:key` | verificação da Meta (`hub.mode`, `hub.verify_token`, `hub.challenge`) | Meta |
| POST | `/webhooks/whatsapp/:key` | eventos; assinatura `X-Hub-Signature-256` (HMAC do App Secret) obrigatória; grava o evento e responde `200` imediatamente | Meta |
| GET | `/integrations/events?status=` · `/integrations/failed-messages` · `/integrations/queues` | monitoramento | `channel.manage` |
| POST | `/integrations/events/:id/reprocess` | reprocessar evento com falha | `channel.manage` |

## 9. Indicadores, relatórios, avaliações e auditoria (`reports`)

| Método | Rota | Descrição | Permissão |
|---|---|---|---|
| GET | `/dashboard?from&to&departmentId&userId` | totais, abertos, encerrados, aguardando, atrasados, TMPR, TMR, % SLA, transferências, satisfação, séries diárias, por departamento, por atendente, mapa de calor | `report.view` (supervisor: departamentos autorizados) |
| GET | `/reports/tickets.csv` · `.xlsx` · `.pdf` | exportação com os mesmos filtros; auditada | `report.export` |
| GET / PATCH | `/surveys`, `/surveys/:id` | avaliações; `{followUpNote}` registra a tratativa | `survey.manage` |
| GET | `/audit-logs?entityType&entityId&actorId&action&from&to&before` | trilha (200 por página) | `audit.read` |
| GET | `/audit-logs/verify` | verifica a cadeia de hashes → `{ok, checked, brokenAt?}` | `audit.read` |
| GET / POST | `/notifications`, `/notifications/read` | notificações do usuário | autenticado |

## 10. Saúde

| Método | Rota | Descrição |
|---|---|---|
| GET | `/health` | processo vivo |
| GET | `/ready` | PostgreSQL, Redis e armazenamento acessíveis (`503` se algum falhar) |

## 11. Tempo real (Socket.IO em `wss://<domínio>/socket.io`)

- Autenticação pelo mesmo cookie de sessão; origem do handshake precisa ser `APP_URL` (ou `WS_EXTRA_ORIGINS`).
- Ao conectar, o servidor inscreve o usuário nas salas permitidas: `user:<id>`, `dept:<id>` dos seus departamentos,
  `org:<id>:all` (com `ticket.read_all`) e a fila sem departamento (membros do departamento padrão).
- Os eventos de protocolo carregam **apenas identificadores** (nunca o conteúdo das mensagens); o cliente refaz a consulta REST correspondente (que reaplica as permissões).

| Evento | Payload |
|---|---|
| `ticket.created`, `ticket.updated`, `ticket.assigned`, `ticket.transferred`, `ticket.read` | `{ ticketId }` |
| `message.created`, `message.status`, `message.updated` | `{ ticketId, conversationId?, messageId? }` |
| `note.created` | `{ ticketId }` |
| `sla.warning`, `sla.breached` | `{ ticketId }` |
| `presence.changed` | `{ userId, status }` |
| `notification.created` | `{ type, title, body, ticketId }` (somente para o próprio usuário) |
| `session.revoked` / `session.invalid` | força o logout no navegador |
