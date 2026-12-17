# Changelog

Formato baseado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) e [Versionamento Semântico](https://semver.org/lang/pt-BR/).

## [1.0.0] — 17/12/2026 (não implantado em produção)

Primeira versão do **FORVANT Atendimento**.

### Adicionado
- **API** (`apps/api`, NestJS + Prisma + PostgreSQL + Redis/BullMQ), em dois processos (`api` e `worker`):
  autenticação com sessões opacas, Argon2id, 2FA (TOTP + códigos de recuperação) e bloqueio por tentativas; RBAC
  com perfis, permissões individuais e escopo por departamento; protocolos `FVT-AAAAMMDD-000001` com sequência
  diária transacional; máquina de estados, assumir/atribuir/transferir/encerrar/reabrir; mensagens com
  identificação do atendente; anotações internas (nunca enviadas ao cliente); respostas rápidas; anexos com links
  assinados; chatbot de triagem; mensagens automáticas; expediente, feriados e SLA em horas úteis; distribuição
  (fila, rodízio, menor carga, disponibilidade, carteira, especialidade); clientes PF/PJ, vínculos e carteira;
  painel, exportação CSV/XLSX/PDF, pesquisa de satisfação; auditoria encadeada por hash; notificações; WebSocket.
- **WhatsApp Cloud API (oficial)**: webhook com verificação e assinatura HMAC, idempotência, lock por conversa,
  mídias, status monotônicos, janela de 24 h e modelos, retentativas e reprocessamento. Simulador (`SandboxProvider`)
  somente em desenvolvimento.
- **Interface web** (`apps/web`, Next.js 15): login e 2FA, Central de Atendimento em 3 colunas, clientes, painel,
  configurações (organização, mensagens automáticas, chatbot, expediente, SLA, respostas rápidas, etiquetas,
  usuários, departamentos, perfis, WhatsApp e integrações, auditoria) e *Meu perfil*; identidade Forvant UI, modo
  escuro e layout responsivo.
- **Implantação**: Dockerfiles da API e da interface, `docker-compose.prod.yml` (Nginx, web, api, worker,
  PostgreSQL, Redis, MinIO, certbot, migrações automáticas), configuração do Nginx com TLS, WebSocket e limites,
  scripts `init-letsencrypt.sh`, `backup.sh` (com cifragem `age` opcional) e `restore.sh`.
- **Testes**: 42 testes (unidade, fluxo e segurança) contra PostgreSQL e Redis reais.
- CLI: `bootstrap` (organização e primeiro administrador), `seed-dev` (bloqueado em produção), `import-zapgestao`.

### Segurança
- Anti-CSRF por cabeçalho obrigatório; verificação de origem no WebSocket (`APP_URL` + `WS_EXTRA_ORIGINS`).
- Exclusão de cliente anonimiza o cadastro (LGPD) e é auditada.
- Desativar o 2FA respeita os perfis exigidos pela organização.
- Em produção a API recusa iniciar com segredos de desenvolvimento; Swagger, simulador e seed ficam desativados.

### Alterado
- ZapGestão movido para `legacy/zapgestao/` (congelado).
- Documentação atualizada para refletir a implementação.

## [0.1.0] — Documentação de arquitetura

- `ARCHITECTURE.md`, `SOFTWARE_DESIGN.md`, `DATABASE.md`, `API.md`, `SECURITY.md`, `ROADMAP.md`, `DEPLOYMENT.md` e
  `.env.example`; análise do ZapGestão e do kit visual Forvant UI v1.0.

## [ZapGestão 1.0.0]

### Adicionado
- Protótipo de atendimento via WhatsApp (Baileys/QR Code), chatbot de triagem, contatos, respostas rápidas,
  campanhas, painel e usuários (Express + SQLite).
