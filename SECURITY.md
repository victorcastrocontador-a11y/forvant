# Segurança da informação e LGPD — FORVANT Atendimento

> **Status: IMPLEMENTADO (v1.0)** — itens ainda não implementados estão marcados como *evolução*. Atende à seção 21 da especificação.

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
| Senhas | **Argon2id** (memória 19 MiB, t=2, p=1, conforme OWASP); mínimo 12 caracteres com letras e números; senha temporária (criação/redefinição pelo admin) exige troca no primeiro acesso. *Evolução:* checagem contra senhas vazadas |
| 2FA | TOTP (RFC 6238) + 10 códigos de recuperação (armazenados com hash). **Obrigatório** por perfil conforme `settings.mfaRequiredRoles` (padrão: administrador, supervisor e auditor); o usuário de perfil obrigatório não consegue desativar o 2FA |
| Sessões | token opaco de 256 bits no cookie `__Host-fvt_session` (`HttpOnly`, `Secure`, `SameSite=Lax`); no banco só o **hash SHA-256**; expiração por inatividade (8 h) e absoluta (7 dias); lista de sessões e encerramento em *Meu perfil* |
| Revogação | logout, troca de senha, desligamento ou ação do admin revogam sessões imediatamente e desconectam o WebSocket (`session.revoked`) |
| Força bruta | limite por IP no Nginx (10/min nas rotas de autenticação) e na aplicação (Redis); bloqueio da conta por 15 min após 10 falhas consecutivas; resposta genérica para credenciais inválidas |
| CSRF | cookie `SameSite=Lax` + cabeçalho obrigatório `X-Requested-With: fvt` em toda escrita (não pode ser enviado por formulários de outros sites e força *preflight* CORS, que a API não autoriza); WebSocket só aceita a origem de `APP_URL` (+ `WS_EXTRA_ORIGINS`) |
| Recuperação de senha | token de uso único, 30 min, com hash no banco; resposta idêntica para e-mail existente ou não |

## 3. Autorização (RBAC + escopo por departamento)

- Perfis padrão: **Administrador**, **Supervisor**, **Atendente**, **Auditor**. Perfis personalizados são criados em
  *Configurações › Perfis de acesso*. Catálogo de permissões em `apps/api/src/common/permissions.ts`
  (ex.: `ticket.read_all`, `ticket.reply`, `ticket.intervene`, `ticket.claim`, `ticket.assign`, `ticket.transfer`,
  `contact.delete`, `report.export`, `audit.read`, `settings.manage`, `channel.manage`, `user.manage`).
- Exceções individuais por usuário (conceder/negar), com negação prevalecendo.
- **Escopo**: um usuário só vê protocolos dos departamentos aos quais pertence (ou supervisiona), protocolos
  atribuídos a ele e protocolos em que foi mencionado/convidado a apoiar.
- **Escrita no protocolo**: somente o responsável atual; supervisor/admin precisam de `ticket.intervene` e a
  intervenção é marcada na mensagem e auditada.
- Auditor: somente leitura, sem envio de mensagens, sem exportação salvo permissão explícita.
- Checagem centralizada no `AccessService` (protocolos), usada por REST, exportações e links de arquivos; o WebSocket
  só inscreve o usuário nas salas dos seus departamentos e envia apenas identificadores — o conteúdo é sempre
  buscado pela API, que reaplica as permissões.
- Testes automatizados (`apps/api/test/security.test.ts`): acesso sem sessão, CSRF, 2FA, protocolo de outro
  departamento (404), resposta sem ser o responsável (403), atribuição por supervisor, auditor somente leitura,
  atendente sem acesso administrativo, assinatura do webhook, anonimização.

### 3.1. Dados confidenciais e identificação da empresa

Antes de enviar informações confidenciais, o atendente vê na coluna direita:
- a empresa vinculada ao protocolo e se o contato está **verificado** para ela (`contact_companies.verified`);
- os escopos autorizados ao contato (ex.: `fiscal`, `pessoal`, `financeiro`).

Quando o contato não está verificado para a empresa do protocolo, o painel exibe um alerta antes do envio.
*Evolução:* confirmação explícita obrigatória para anexos enviados a contatos não verificados.

## 4. Isolamento entre organizações

- `organization_id` obrigatório em todas as tabelas de negócio e em todos os índices de busca.
- A organização é sempre a da sessão (nunca um parâmetro enviado pelo cliente) e toda consulta filtra por
  `organizationId`.
- *Evolução:* Row Level Security no PostgreSQL (`SET LOCAL app.organization_id`) como defesa em profundidade.
- Chaves no armazenamento prefixadas por organização (`org/<orgId>/…`).

## 5. Proteção de dados

| Tema | Controle |
|---|---|
| Em trânsito | HTTPS obrigatório (TLS 1.2+), HSTS, redirecionamento 80→443; tráfego interno na rede Docker isolada |
| Em repouso | disco da VPS criptografado quando suportado pelo provedor; MinIO sem portas publicadas; backups cifrados com `age` (`BACKUP_AGE_RECIPIENT`) |
| Segredos da aplicação | somente variáveis de ambiente (`.env` com permissão 600, fora do repositório); em produção a API recusa iniciar com os valores padrão de desenvolvimento |
| Credenciais de canal (token e App Secret da Meta) | cifradas no banco com AES-256-GCM (`APP_ENCRYPTION_KEY`), nunca retornadas pela API |
| Segredo TOTP | cifrado com a mesma chave |
| Documentos | armazenamento privado; o navegador nunca acessa o MinIO: o download passa pela API (`/files/:id?t=`) com link assinado (HMAC) de 5 min, emitido após checagem de acesso ao protocolo; cada emissão é auditada (`attachment.view`) |
| Uploads | limite de tamanho, tipo real detectado pelo conteúdo (magic bytes), nome sanitizado, `Content-Disposition` + `nosniff`. *Evolução:* antivírus ClamAV |
| Logs | sem conteúdo de mensagem e sem tokens; `X-Request-Id` para correlação |

## 6. Webhooks e integração

- Validação de `X-Hub-Signature-256` (HMAC-SHA256 com o App Secret) sobre o **corpo bruto**, comparação em tempo
  constante; inválido → `401` e registro de segurança.
- `hub.verify_token` aleatório por canal.
- Idempotência por id do evento/mensagem (DATABASE.md §4).
- O evento é gravado e respondido imediatamente; o processamento ocorre na fila `inbound`, com reprocessamento manual de falhas.

## 7. Proteção contra ataques comuns (OWASP Top 10)

- Validação de entrada com `zod` em todas as rotas; Prisma parametrizado (sem SQL concatenado).
- Cabeçalhos: API com `helmet` (CSP `default-src 'none'`, `frame-ancestors 'none'`); interface com
  `X-Frame-Options: DENY`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`; Nginx com HSTS.
  *Evolução:* CSP com *nonce* para a interface Next.js.
- Renderização de mensagens como texto (React escapa), formatação do WhatsApp (`*negrito*`) convertida por parser
  próprio sem HTML bruto.
- SSRF: o worker só baixa mídia de hosts da Meta (lista de permissão).
- Rate limiting no Nginx (por IP) e na aplicação (login, 2FA, recuperação de senha) com Redis.
- Imagens Docker `node:22-bookworm-slim` executando como usuário não-root (`node`); somente o Nginx publica portas. *Evolução:* `pnpm audit`/Dependabot no CI.

## 8. Auditoria

Registrados em `audit_logs` (somente inserção, com encadeamento de hash `prev_hash → hash`; verificação pela
interface em *Configurações › Auditoria › Verificar integridade* ou `GET /audit-logs/verify`):
login/logout/falhas, 2FA, alteração de permissões, criação/alteração/desativação de usuários, visualização de
documentos, exportações, transferências, encerramentos, intervenções de supervisor, alteração de configurações e
de mensagens automáticas, acesso a dados sensíveis, reprocessamento de eventos.

## 9. Ciclo de vida de colaboradores

Desligamento (`POST /users/:id/deactivate`): revoga todas as sessões, retira o usuário da distribuição, devolve os
protocolos ativos à fila do departamento (com registro) e mantém o histórico de autoria intacto.

## 10. Retenção, direitos do titular e exportação

- Política de retenção configurável (DATABASE.md §7), executada por job e registrada.
- Direito de eliminação: **excluir um cliente anonimiza o cadastro** (nome substituído, CPF, e-mail, observações,
  telefones, vínculos e etiquetas apagados; registro `contact.delete` na auditoria). Protocolos e mensagens seguem a
  política de retenção, respeitando as obrigações legais de guarda do escritório. *Evolução:* exportação dos dados
  de um titular.
- Exportações exigem `report.export`, respeitam o escopo de departamentos e são auditadas (`report.export`).

## 11. Backups e continuidade

Ver [DEPLOYMENT.md §7](DEPLOYMENT.md#7-backups-e-restauração). Backups diários criptografados fora da VPS, teste de
restauração mensal documentado.

## 12. Reporte de vulnerabilidades

Vulnerabilidades devem ser comunicadas diretamente à Diretoria da FORVANT / responsável técnico, **não** em issues
públicas. Correções de segurança têm prioridade sobre o backlog.

## 13. Checklist de segurança antes da produção

- [ ] Matriz de permissões 100% coberta por testes
- [ ] Teste de IDOR em todas as rotas com identificador
- [ ] Varredura OWASP ZAP sem achados altos
- [ ] Assinatura de webhook testada com payload adulterado
- [ ] 2FA obrigatório ativo para papéis privilegiados
- [ ] Segredos rotacionados e fora do repositório
- [ ] Restauração de backup executada com sucesso
- [ ] Revisão de logs: ausência de dados pessoais e tokens
- [ ] Revisão de acessos (usuários ativos, perfis e permissões individuais)
