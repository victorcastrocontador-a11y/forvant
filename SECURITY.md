# Segurança da informação e LGPD — FORVANT Atendimento

> **Status: PROPOSTA — aguardando aprovação.** Atende à seção 21 da especificação.

## 1. Escopo e dados tratados

O sistema trata dados pessoais (nome, CPF, telefone, e-mail) e dados de clientes do escritório com natureza fiscal,
trabalhista e financeira (guias, folhas de pagamento, extratos, rescisões). Parte das mensagens pode conter dados
pessoais sensíveis (ex.: atestados médicos em processos de DP). O tratamento deve observar a LGPD (Lei 13.709/2018).

| Papel LGPD | Quem |
|---|---|
| Controlador | FORVANT Contabilidade Estratégica (em relação aos seus clientes) |
| Operadores / suboperadores | Meta (WhatsApp Cloud API), provedor de VPS, provedor S3, provedor de e-mail |

## 2. Autenticação

| Controle | Implementação |
|---|---|
| Senhas | **Argon2id** (memória 19 MiB, t=2, p=1, conforme OWASP), mínimo 12 caracteres, checagem contra senhas vazadas (lista local k-anonymity opcional) |
| 2FA | TOTP (RFC 6238) + 10 códigos de recuperação (armazenados com hash). **Obrigatório** para administrador, supervisor e auditor; recomendado para atendentes (configurável como obrigatório) |
| Sessões | token opaco de 256 bits no cookie `__Host-fvt_session` (`HttpOnly`, `Secure`, `SameSite=Lax`); no banco só o **hash SHA-256**; expiração por inatividade (8 h) e absoluta (7 dias); rotação após login/2FA |
| Revogação | logout, troca de senha, desligamento ou ação do admin revogam sessões imediatamente e desconectam o WebSocket (`session.revoked`) |
| Força bruta | rate limit por IP e por conta; atraso progressivo; bloqueio temporário após 10 falhas; alerta ao admin |
| CSRF | cookie `SameSite` + token CSRF de dupla submissão em métodos de escrita; verificação de `Origin` |
| Recuperação de senha | token de uso único, 30 min, com hash no banco; resposta idêntica para e-mail existente ou não |

## 3. Autorização (RBAC + escopo por departamento)

- Papéis padrão: **Administrador**, **Supervisor**, **Atendente**, **Auditor** (seção 3.1). Papéis personalizados
  são permitidos. Permissões granulares (ex.: `ticket.read`, `ticket.reply`, `ticket.transfer`, `ticket.intervene`,
  `ticket.export`, `contact.read_sensitive`, `report.export`, `audit.read`, `settings.manage`).
- Exceções individuais por usuário (conceder/negar), com negação prevalecendo.
- **Escopo**: um usuário só vê protocolos dos departamentos aos quais pertence (ou supervisiona), protocolos
  atribuídos a ele e protocolos em que foi mencionado/convidado a apoiar.
- **Escrita no protocolo**: somente o responsável atual; supervisor/admin precisam de `ticket.intervene` e a
  intervenção é marcada na mensagem e auditada.
- Auditor: somente leitura, sem envio de mensagens, sem exportação salvo permissão explícita.
- Checagem centralizada em uma `PolicyService` usada por REST, WebSocket, exportações e URLs de arquivos — um único
  ponto de decisão evita divergências.
- Testes automatizados de matriz de permissões e de IDOR para toda rota com `:id`.

### 3.1. Dados confidenciais e identificação da empresa

Antes de enviar informações confidenciais, o atendente vê na coluna direita:
- a empresa vinculada ao protocolo e se o contato está **verificado** para ela (`contact_companies.verified`);
- os escopos autorizados ao contato (ex.: `fiscal`, `pessoal`, `financeiro`).

Envio de anexo para contato não verificado ou sem escopo dispara confirmação explícita e fica registrado na auditoria.

## 4. Isolamento entre organizações

- `organization_id` obrigatório em todas as tabelas de negócio e em todos os índices de busca.
- Contexto de tenant resolvido a partir da sessão (nunca de parâmetro enviado pelo cliente) e propagado por
  `AsyncLocalStorage`; extensão do Prisma recusa consultas sem o filtro.
- **Fase 6:** Row Level Security no PostgreSQL (`SET LOCAL app.organization_id`) como defesa em profundidade.
- Chaves no S3 prefixadas por organização: `org/<orgId>/tickets/<ticketId>/<uuid>`.

## 5. Proteção de dados

| Tema | Controle |
|---|---|
| Em trânsito | HTTPS obrigatório (TLS 1.2+), HSTS, redirecionamento 80→443; tráfego interno na rede Docker isolada |
| Em repouso | disco da VPS criptografado quando suportado pelo provedor; criptografia do lado do servidor no S3; backups criptografados (`age`/GPG) |
| Segredos da aplicação | somente variáveis de ambiente / Docker secrets; **nunca** no código ou no repositório (`.env` no `.gitignore`) |
| Credenciais de canal (token da Meta) | cifradas no banco com AES-256-GCM (`APP_ENCRYPTION_KEY`), nunca retornadas pela API, mascaradas em logs |
| Segredo TOTP | cifrado com a mesma chave |
| Documentos | bucket privado; download apenas por URL pré-assinada de 5 min emitida após checagem de permissão; cada emissão auditada |
| Uploads | limite de tamanho, validação de tipo MIME real (magic bytes), nome sanitizado, `Content-Disposition: attachment`; antivírus ClamAV opcional |
| Logs | sem conteúdo de mensagem, sem CPF/CNPJ completos, sem tokens; `requestId` para correlação |

## 6. Webhooks e integração

- Validação de `X-Hub-Signature-256` (HMAC-SHA256 com o App Secret) sobre o **corpo bruto**, comparação em tempo
  constante; inválido → `401` e registro de segurança.
- `hub.verify_token` aleatório por canal.
- Idempotência por id do evento/mensagem (DATABASE.md §4).
- Endpoint de webhook com rate limit próprio e limite de tamanho de corpo.

## 7. Proteção contra ataques comuns (OWASP Top 10)

- Validação de entrada com `zod` em todas as rotas; Prisma parametrizado (sem SQL concatenado).
- Cabeçalhos: `Content-Security-Policy` estrita (sem `unsafe-inline` em scripts), `X-Content-Type-Options`,
  `Referrer-Policy`, `Permissions-Policy`, `frame-ancestors 'none'`.
- Renderização de mensagens como texto (React escapa), formatação do WhatsApp (`*negrito*`) convertida por parser
  próprio sem HTML bruto.
- SSRF: o worker só baixa mídia de hosts da Meta (lista de permissão).
- Rate limiting em Nginx (por IP) e na aplicação (por usuário/rota) com Redis.
- Dependências: `pnpm audit` e Renovate/Dependabot no CI; imagens Docker mínimas, usuário não-root, sistema de arquivos somente leitura.

## 8. Auditoria

Registrados em `audit_logs` (somente inserção, com encadeamento de hash `prev_hash → hash` para evidenciar adulteração):
login/logout/falhas, 2FA, alteração de permissões, criação/alteração/desativação de usuários, visualização de
documentos, exportações, transferências, encerramentos, intervenções de supervisor, alteração de configurações e
de mensagens automáticas, acesso a dados sensíveis, reprocessamento de eventos.

## 9. Ciclo de vida de colaboradores

Desligamento (`POST /users/:id/deactivate`): revoga todas as sessões e o 2FA, remove de filas e distribuição,
devolve protocolos ativos à fila do departamento (com registro), mantém o histórico de autoria intacto. Revisão
trimestral de acessos gerada como relatório para a Diretoria.

## 10. Retenção, direitos do titular e exportação

- Política de retenção configurável (DATABASE.md §7), executada por job e registrada.
- Atendimento a direitos do titular: exportação dos dados de um contato e anonimização (respeitando obrigações legais
  de guarda do escritório).
- Exportações exigem permissão `report.export`, respeitam o escopo de departamentos, são auditadas e expiram em 24 h.

## 11. Backups e continuidade

Ver [DEPLOYMENT.md §6](DEPLOYMENT.md#6-backups-e-restauração). Backups diários criptografados fora da VPS, teste de
restauração mensal documentado.

## 12. Reporte de vulnerabilidades

Vulnerabilidades devem ser comunicadas diretamente à Diretoria da FORVANT / responsável técnico, **não** em issues
públicas. Correções de segurança têm prioridade sobre o backlog.

## 13. Checklist de segurança antes da produção (Fase 6)

- [ ] Matriz de permissões 100% coberta por testes
- [ ] Teste de IDOR em todas as rotas com identificador
- [ ] Varredura OWASP ZAP sem achados altos
- [ ] Assinatura de webhook testada com payload adulterado
- [ ] 2FA obrigatório ativo para papéis privilegiados
- [ ] Segredos rotacionados e fora do repositório
- [ ] Restauração de backup executada com sucesso
- [ ] Revisão de logs: ausência de dados pessoais e tokens
- [ ] RLS habilitado e testado
