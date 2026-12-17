# Software Design — FORVANT Atendimento

> Central de Atendimento e Gestão de Conversas via WhatsApp · FORVANT Contabilidade Estratégica
> Especificação v1.0 · Documento de design v1.0 · **Status: IMPLEMENTADO (v1.0)**
> Atende ao item 5 (fluxos) e 9 (critérios de aceite) da seção 26.

A especificação funcional original (seções 1 a 25) é a referência de requisitos. Este documento descreve **como** ela
será atendida. Arquitetura em [ARCHITECTURE.md](ARCHITECTURE.md); dados em [DATABASE.md](DATABASE.md).

---

## 1. Conceitos

| Conceito | Definição | Cardinalidade |
|---|---|---|
| **Contato** | pessoa que conversa com o escritório (PF). Pode representar várias empresas. | 1 contato → N empresas |
| **Empresa** | cliente PJ (CNPJ). Tem regime tributário, carteira e responsáveis por departamento. | |
| **Canal** | número de WhatsApp conectado (ou outro canal no futuro). | |
| **Conversa** | relacionamento permanente entre um contato e um canal. Guarda a janela de 24 h e o estado do bot. | 1 por contato × canal |
| **Protocolo (ticket)** | uma solicitação específica, com número `FVT-AAAAMMDD-NNNNNN`, status, prioridade, responsável e SLA. | N por conversa |
| **Mensagem** | item do chat, sempre ligada à conversa e, quando aplicável, ao protocolo. | |
| **Anotação interna** | comentário da equipe dentro do protocolo. **Nunca** sai para o WhatsApp. | |

A conversa aponta para o **protocolo corrente** (`conversations.current_ticket_id`). Mensagens recebidas entram nele.

## 2. Fluxo de mensagem recebida

```mermaid
sequenceDiagram
  autonumber
  participant M as Meta (Cloud API)
  participant A as api /webhooks
  participant DB as PostgreSQL
  participant Q as BullMQ
  participant W as worker
  participant S as S3
  participant UI as Atendentes (WebSocket)

  M->>A: POST webhook (X-Hub-Signature-256)
  A->>A: valida HMAC-SHA256 do corpo bruto
  alt assinatura inválida
    A-->>M: 401 + log de segurança
  end
  A->>DB: INSERT webhook_events ON CONFLICT DO NOTHING
  A->>Q: add('inbound', {eventId}, jobId=eventId)
  A-->>M: 200 OK (< 200 ms)
  Q->>W: job inbound
  W->>DB: BEGIN; pg_advisory_xact_lock(conversa)
  W->>DB: upsert contato / telefone / conversa
  W->>DB: INSERT message ON CONFLICT (channel_id, external_id) DO NOTHING
  alt mensagem já existia
    W->>DB: COMMIT (nada a fazer)
  else nova
    W->>W: resolve protocolo (§3)
    W->>DB: atualiza last_inbound_at, window_expires_at = +24h
    W->>DB: COMMIT
    W->>Q: media (se houver anexo), bot/roteamento, automações
    W-->>UI: message.created / ticket.updated (Redis pub/sub)
  end
  Q->>W: job media
  W->>M: GET media
  W->>S: stream para bucket privado
  W-->>UI: message.updated (anexo disponível)
```

Eventos de **status** (`sent`, `delivered`, `read`, `failed`) seguem o mesmo caminho e só fazem o status avançar.
Se o status chegar antes da mensagem existir localmente, fica pendente em `webhook_events` e é reaplicado.

## 3. Ciclo de vida do protocolo

### 3.1. Abertura

```mermaid
flowchart TD
  IN[Mensagem recebida] --> C{Conversa tem protocolo<br/>corrente ativo?}
  C -- sim --> V[Vincula a mensagem ao protocolo corrente]
  C -- não --> H{Dentro do expediente?}
  H -- não --> N1[Cria protocolo · status Novo<br/>Envia 'fora do horário' com protocolo] --> FILA[Aguardando distribuição<br/>no próximo expediente]
  H -- sim --> B{Cliente tem responsável fixo<br/>e regra 'carteira' ativa?}
  B -- sim --> N2[Cria protocolo<br/>Envia 'abertura'] --> R[Distribuição §5]
  B -- não --> N3[Cria protocolo<br/>Envia 'abertura' + menu do bot] --> BOT[Bot §6]
  BOT --> R
```

- **Protocolo ativo** = status diferente de `resolved`, `closed`, `cancelled`.
- Mensagens adicionais durante um protocolo ativo **não** geram novo protocolo.
- Após encerramento, a próxima mensagem do cliente gera **novo** protocolo; os anteriores continuam visíveis no
  "Histórico de protocolos" da coluna direita.
- **Reabertura:** se o cliente escrever até *N* horas após `resolved` (configurável, padrão 24 h), o protocolo
  volta para `reopened` em vez de criar outro. Após `closed`, sempre cria novo.
- **Abertura manual:** o atendente pode abrir um protocolo distinto para o mesmo cliente (solicitações diferentes).
  O atendente escolhe qual protocolo é o corrente da conversa; as mensagens enviadas ficam ligadas ao protocolo
  selecionado no chat.

### 3.2. Máquina de estados

```mermaid
stateDiagram-v2
  [*] --> new
  new --> awaiting_distribution
  awaiting_distribution --> awaiting_agent: fila definida
  awaiting_agent --> in_progress: atendente assume
  in_progress --> awaiting_customer
  awaiting_customer --> in_progress: cliente responde
  in_progress --> awaiting_internal
  awaiting_internal --> in_progress
  in_progress --> transfer_pending: transferência para fila/usuário que precisa aceitar
  transfer_pending --> in_progress: aceita
  transfer_pending --> awaiting_agent: destino é fila
  in_progress --> scheduled
  scheduled --> in_progress: data agendada
  in_progress --> resolved
  resolved --> reopened: cliente responde dentro do prazo
  reopened --> in_progress
  resolved --> closed: prazo de reabertura expira / encerramento definitivo
  awaiting_agent --> cancelled
  in_progress --> cancelled
  closed --> [*]
  cancelled --> [*]
```

Toda transição grava `ticket_status_history` (quem, quando, motivo) e entra na linha do tempo do protocolo.
Transições inválidas retornam `409`.

## 4. Envio de mensagem pelo atendente

1. O atendente digita; o frontend gera `client_message_id` (UUID) e faz `POST /tickets/:id/messages`.
2. A API verifica: (a) permissão de escrita no protocolo — **somente o responsável atual**, ou supervisor/admin com
   permissão `ticket.intervene`; (b) protocolo não encerrado; (c) janela de 24 h aberta, senão exige template.
3. Aplica a **identificação profissional** conforme o modo da organização (§7) e grava `body` (texto digitado) e
   `body_sent` (texto efetivamente enviado).
4. Grava a mensagem `queued`, retorna `202` e enfileira `outbound`.
5. O worker envia à Meta, grava `external_id`, status `sent`; webhooks posteriores atualizam `delivered`/`read`.
6. Se o protocolo não tinha resposta humana, grava `first_human_response_at` (SLA de primeira resposta).
7. Falha definitiva → status `failed` com motivo, botão "Reenviar" no chat e evento de monitoramento.

## 5. Distribuição

Executada quando o protocolo entra em `awaiting_agent` em um departamento/fila.

| Modo | Regra |
|---|---|
| Manual | fica na fila; supervisor atribui ou atendente "assume" |
| Automática por departamento | escolhe pelo modo secundário do departamento (padrão: menor carga) |
| Round robin | próximo elegível após `routing_state.last_user_id`, em ordem estável |
| Menor quantidade de ativos | menor número de protocolos `in_progress` + `awaiting_*` |
| Disponibilidade | apenas `online`; desempate por quem está ocioso há mais tempo |
| Carteira de clientes | responsável da empresa (`company_department_owners`) se elegível; senão cai no modo padrão |
| Especialidade | atendentes com `specialties` contendo o `request_type` do protocolo |

**Elegível** = membro do departamento, status `online`, dentro do horário de trabalho e abaixo de
`max_concurrent_tickets`. Sem elegíveis, o protocolo permanece na fila e é redistribuído quando alguém ficar
disponível. A atribuição usa `UPDATE … WHERE assignee_id IS NULL` (sem corrida) e grava `ticket_assignments`.
**Responsável fixo** (cliente com atendente específico) tem precedência sobre qualquer modo, se elegível.

## 6. Menu automático (bot)

- Definido por canal em `bot_flows` (JSON versionado): mensagem inicial, opções numeradas, destino (departamento/fila),
  resposta opcional, número máximo de tentativas inválidas.
- Sempre há uma opção "Falar com um atendente" e, após `maxAttempts` respostas inválidas, o protocolo vai para a fila
  de **Atendimento e Relacionamento**.
- Aceita o número ou o texto da opção; no futuro, botões interativos da Cloud API (`interactive.list`).
- Fluxo multi-nível (submenus) e pergunta "a qual empresa se refere?" quando o contato representa mais de uma empresa
  (seção 14) — a resposta preenche `tickets.company_id`.
- Regras já validadas no ZapGestão (`src/bot.js`) são portadas como casos de teste.

## 7. Identificação do atendente nas mensagens

Formato configurável (padrão):

```
*Lucas Martins | Departamento Fiscal*

Olá, tudo bem? Segue a guia solicitada.
```

| Modo (`signature_mode`) | Comportamento |
|---|---|
| `every_message` | prefixo em toda mensagem |
| `first_message` | só na primeira mensagem daquele atendente no protocolo |
| `first_and_after_transfer` | primeira mensagem e primeira após cada transferência |

O prefixo é incorporado ao texto enviado (`body_sent`); internamente a mensagem também guarda `author_user_id` e o
departamento no momento do envio. Mensagens de mídia levam a identificação na legenda.

## 8. Transferência

1. Origem: responsável atual, supervisor do departamento ou admin.
2. Destinos: atendente do mesmo departamento, outro departamento (fila ou atendente), supervisor, Diretoria.
3. **Motivo obrigatório** + observação interna opcional (vira anotação interna).
4. Em uma transação: grava `ticket_transfers`, atualiza `current_department_id`/`assignee_id`/`queue_id`,
   incrementa `version`, registra status e auditoria.
5. **Preserva** protocolo, histórico, documentos, anotações, prioridade, data de abertura e prazo de resolução.
6. Permissões são recalculadas imediatamente: o antigo responsável perde a escrita (a API passa a responder `403`) e
   o socket dele recebe `ticket.transferred`, bloqueando o campo de resposta. Pode manter leitura se for do mesmo
   departamento ou supervisor.
7. Envia ao cliente a mensagem automática de transferência (§9), se habilitada.

## 9. Mensagens automáticas

Todas em `auto_message_templates`, editáveis pelo administrador (por organização e, opcionalmente, por departamento),
com pré-visualização. Chaves: `opening`, `agent_intro`, `transfer`, `closing`, `out_of_hours`, `holiday`,
`survey_request`, `survey_thanks`, `bot_invalid_option`, `window_expired_template`.

Variáveis suportadas (também nas respostas rápidas):

| Variável | Exemplo |
|---|---|
| `{{cliente.nome}}`, `{{cliente.primeiro_nome}}` | Ana Souza / Ana |
| `{{empresa.razao_social}}`, `{{empresa.nome_fantasia}}`, `{{empresa.cnpj}}` | |
| `{{atendente.nome}}`, `{{atendente.departamento}}` | Lucas Martins / Fiscal |
| `{{protocolo}}` | FVT-20261217-000001 |
| `{{data}}`, `{{hora}}`, `{{prazo}}` | 17/12/2026 · 14:32 · 19/12/2026 |
| `{{organizacao.nome}}` | FORVANT Contabilidade Estratégica |

Variável sem valor é renderizada vazia e gera aviso na pré-visualização. Os textos das seções 6.1 a 6.5 da especificação
são os valores padrão iniciais.

> **Janela de 24 h:** mensagens automáticas enviadas fora da janela (ex.: pesquisa após 24 h) precisam ser templates
> aprovados pela Meta. O sistema escolhe automaticamente o template equivalente ou não envia e registra o motivo.

## 10. SLA

- Política escolhida por (departamento, tipo de solicitação, prioridade), da mais específica para a mais genérica.
- Mede: primeira resposta humana, espera (tempo em fila), resolução, prazo limite.
- Conta **apenas tempo útil** (`business_hours` do departamento, excluindo `holidays`) quando `business_hours_only`.
- **Suspensão**: estados configuráveis (padrão `awaiting_customer`, `scheduled`) pausam a contagem.
- Recalcula `due_at` em mudanças de prioridade e departamento (prazo original preservado na transferência, conforme a spec; a
  política nova só se aplica se o supervisor optar).
- Job a cada minuto: marca **próximos do vencimento** (padrão 80 % do prazo) e **vencidos**, notifica responsável e
  supervisores (sino + WebSocket; e-mail opcional).
- Cálculo de tempo útil isolado em `modules/calendar` com testes extensivos (viradas de dia, feriados, fim de semana,
  horário de verão hipotético, intervalos de almoço).

## 11. Interface e identidade visual

### 11.1. Estrutura

- Moldura da pele **escritório** do kit Forvant: trilho lateral de ícones (76 px) que abre para 252 px, topo com
  contexto, seletor de status do atendente, sino de notificações e menu do usuário.
- **Central de Atendimento em 3 colunas** (seção 4):

```
┌──────┬───────────────────┬──────────────────────────────┬──────────────────────┐
│trilho│ Conversas         │ Chat                         │ Informações          │
│      │ [busca]           │ Cliente · FVT-… · [prioridade]│ Cliente / Empresa    │
│ ◉    │ ▸ Meus (12)       │ [Transferir] [Encerrar]      │ Protocolo · SLA ⏱    │
│ ◎    │ ▸ Aguardando (5)  │──────────────────────────────│ Responsável          │
│ ◎    │ ▸ Não atribuídos  │  bolhas públicas (branco/verde)│ Etiquetas            │
│      │ ...filtros        │  ▒ anotações internas (âmbar)▒│ Histórico protocolos │
│      │ lista de itens    │  ── transferido para Fiscal ──│ Observações · Docs   │
│      │                   │ [📎][😊][/respostas] [Interna⇄]│                      │
└──────┴───────────────────┴──────────────────────────────┴──────────────────────┘
```

- **Diferenciação de anotação interna** (seção 13): fundo âmbar com borda tracejada, ícone de cadeado e rótulo
  "Interna — não enviada ao cliente"; o compositor muda de cor quando alterna para modo interno.
- Tablet: coluna direita vira painel deslizante. Celular: uma coluna por vez (lista → chat → informações).
- Acessibilidade: contraste AA, foco visível (`--fv-foco`), situação sempre com texto além da cor (regra do kit),
  navegação por teclado (`/` abre as respostas rápidas, `@` as menções, `Enter` envia, `Shift+Enter` quebra linha).
  *Evolução:* atalhos globais (`Ctrl+K` busca, alternar nota interna).

### 11.2. Tokens

O CSS do kit (`apps/web/app/styles/forvant-ui.css`, classes `fv-*`) é usado diretamente; a Central e as telas
administrativas usam classes complementares `at-*` em `app/styles/app.css`. O modo escuro redefine as variáveis do
kit em `[data-tema="escuro"]` (escolha salva no navegador, aplicada antes da pintura para evitar “piscar”):

| Variável | Claro (kit) | Escuro |
|---|---|---|
| `--fv-fundo` | `#F3F6F4` | `#0D1714` |
| `--fv-superficie` | `#FFFFFF` | `#13201C` |
| `--fv-texto` / `-2` / `-3` | kit | `#E3ECE8` / `#B8C7C0` / `#8FA39A` |
| `--fv-borda` | kit | `#24352F` |
| `--fv-verde-claro` (destaques) | `#E4F6EC` | `#12372A` |
| `--fv-ok` / `--fv-alerta` / `--fv-erro` / `--fv-info` | kit | `#6BD9A2` / `#F2C46B` / `#FF9C91` / `#9CC3F5` |
| nota interna (fundo / borda / texto) | âmbar claro | `#2E2610` / `#6B5316` / `#F3DC9C` |
| séries dos gráficos (abertos / encerrados) | `#0E8A5C` / `#0B76B8` | `#2FB07F` / `#4A9FE0` |

As cores dos gráficos foram validadas para daltonismo e contraste nos dois temas; todo gráfico tem legenda e
alternância para tabela. Fontes Inter e Manrope auto-hospedadas via `next/font`. Ícones: sprite do kit
(`public/forvant-ui/icones.svg`) + ícones complementares no mesmo traço (`public/icones-extra.svg`). Logos do kit em
`public/forvant-ui/img/`. *Evolução:* logotipo e cores personalizáveis por organização (`organizations.branding`
já existe no banco e na API).

## 12. Critérios de aceite (seção 24) e como são verificados

Testes em `apps/api/test` (`pnpm --filter @forvant/api test`, contra PostgreSQL e Redis reais):

| # | Critério | Verificação |
|---|---|---|
| 1 | 2+ atendentes simultâneos no mesmo número | `flow.test.ts`: corrida de 200 tentativas de assumir (1 vence, demais `409`); E2E com duas sessões de navegador recebendo atualização em tempo real |
| 2 | Cada nova solicitação gera protocolo único | `flow.test.ts`: 200 protocolos gerados em paralelo, todos distintos e sequenciais |
| 3 | Webhook repetido não duplica | `flow.test.ts`: mesmo evento 10× → 1 mensagem; rajada de mensagens → 1 protocolo; status só avança |
| 4 | Cliente identifica atendente e departamento | `unit.test.ts` (renderização da assinatura) + `flow.test.ts` (assinatura na primeira mensagem) |
| 5 | Transferência preserva protocolo e histórico | `flow.test.ts`: transferência mantém protocolo, mensagens e notas |
| 6 | Não autorizados não acessam informação restrita | `security.test.ts`: sem sessão, CSRF, outro departamento (404), não responsável (403), auditor, atendente sem admin |
| 7 | Anotações internas nunca enviadas ao cliente | `flow.test.ts`: notas nunca entram na fila de envio nem chegam ao provedor; tabelas separadas |
| 8 | Processamento em tempo real | E2E via Nginx/HTTPS: nota criada numa sessão aparece na outra sem recarregar |
| 9 | Falhas de integração registradas e tratadas | `flow.test.ts`: provedor falhando → `failed` com erro → reenvio bem-sucedido; painel de eventos com falha |
| 10 | Encerramento registrado | `flow.test.ts`: encerramento → mensagem, pesquisa, avaliação; nova mensagem gera novo protocolo |
| 11 | Relatórios refletem dados reais | `flow.test.ts`: dashboard, CSV e verificação da trilha de auditoria sobre os dados do teste |
| 12 | Backup restaurável | `infra/scripts/backup.sh` / `restore.sh`; teste de restauração mensal (DEPLOYMENT.md §7) |

## 13. Registro de decisões (ADR)

| ADR | Decisão | Alternativas | Status |
|---|---|---|---|
| 001 | Novo projeto em monorepo; ZapGestão para `legacy/` | evoluir o código atual | aceita |
| 002 | Monólito modular NestJS com 2 processos (api, worker) | microsserviços | aceita (spec §19) |
| 003 | WhatsApp Cloud API oficial + `SandboxProvider` só em desenvolvimento | Baileys/WhatsApp Web | aceita (spec §18) |
| 004 | Sessões opacas em cookie | JWT stateless | aceita |
| 005 | Numeração de protocolo por tabela de sequência diária com upsert | `SEQUENCE` do Postgres + data; contador no Redis | aceita |
| 006 | Advisory lock por conversa no processamento de entrada | fila por grupo (BullMQ Pro, pago) | aceita |
| 007 | Usar `forvant-ui.css` diretamente (+ `app.css`) | converter tokens para Tailwind/shadcn | aceita — revisada: preserva o kit sem camada extra |
| 008 | Campanhas fora do escopo v1 | portar campanhas do ZapGestão | aceita |
| 009 | Anti-CSRF por cabeçalho `X-Requested-With` obrigatório | token de dupla submissão | aceita — mesma origem, sem CORS |
| 010 | Download de arquivos pela API com link assinado (HMAC, 5 min) | URL pré-assinada do S3 | aceita — MinIO não exposto à internet |
| 011 | Eventos WebSocket só com identificadores | enviar o conteúdo no evento | aceita — permissões reaplicadas na consulta REST |
| 012 | Excluir cliente = anonimizar | exclusão física | aceita — preserva protocolos e estatísticas (LGPD + guarda legal) |
