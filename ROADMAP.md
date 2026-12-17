# Roadmap e backlog — FORVANT Atendimento

> **Status: PROPOSTA — aguardando aprovação.** Atende ao item 7 da seção 26 e à seção 23 da especificação.
> Cada item só é considerado pronto com: código revisado, testes automatizados, documentação atualizada e entrada no CHANGELOG.

Legenda: 🔲 a fazer · 🟡 em andamento · ✅ concluído

## Fase 0 — Arquitetura (atual)

- ✅ Análise do repositório existente (ZapGestão) e do kit visual Forvant
- ✅ Arquitetura, modelo ER, fluxos, API, segurança, roadmap, implantação (documentos)
- 🔲 **Aprovação da arquitetura e das decisões pendentes** (ARCHITECTURE.md §10)
- 🔲 Iniciar processo na Meta: Business Manager verificado, app, número, nome de exibição (dependência R1)

## Fase 1 — Fundação

| # | Item | Critério de pronto |
|---|---|---|
| 1.1 | Mover ZapGestão para `legacy/zapgestao/`, criar monorepo (pnpm, Turborepo, TS strict, ESLint, Prettier) | `pnpm build` e `pnpm test` verdes no CI |
| 1.2 | CI (GitHub Actions): lint, typecheck, testes unitários e de integração com Postgres/Redis | PR bloqueado se falhar |
| 1.3 | Docker Compose de desenvolvimento (Postgres, Redis, MinIO, Mailpit) | `docker compose up` sobe tudo |
| 1.4 | Prisma: schema inicial (organizations, users, roles, permissions, departments, department_users, sessions, audit_logs) + migrations | migrations reproduzíveis do zero |
| 1.5 | Infra comum: contexto de tenant, logger, `requestId`, filtro de erros RFC 9457, validação zod, Swagger | — |
| 1.6 | Autenticação: login, sessões opacas, Argon2id, logout, troca/recuperação de senha | testes de integração |
| 1.7 | 2FA TOTP + códigos de recuperação; obrigatório por papel | testes |
| 1.8 | RBAC: papéis padrão, permissões, exceções individuais, `PolicyService`, escopo por departamento | matriz de permissões testada |
| 1.9 | Usuários: CRUD, convite, desligamento, status de disponibilidade, limite simultâneo, horário | — |
| 1.10 | Departamentos e filas (9 departamentos iniciais via configuração, não via código) | — |
| 1.11 | Auditoria com encadeamento de hash | — |
| 1.12 | Frontend: Next.js, tokens Forvant → Tailwind/shadcn, modo claro/escuro, moldura com trilho recolhível, login + 2FA | revisão visual em 390 px, 768 px, 1440 px |

## Fase 2 — Central de atendimento

| # | Item |
|---|---|
| 2.1 | Contatos, empresas, vínculos contato↔empresa (com verificação e escopos), carteira, etiquetas, importação CSV |
| 2.2 | Canais + `SandboxProvider` (simulador de cliente no ambiente de desenvolvimento) |
| 2.3 | Conversas, protocolos (sequência transacional), máquina de estados, histórico de status |
| 2.4 | Mensagens e anexos (upload direto ao S3, URLs temporárias) |
| 2.5 | Tela de 3 colunas: listas/visões, filtros, busca (cliente, telefone, CNPJ, protocolo), chat, painel de informações |
| 2.6 | Tempo real (Socket.IO + Redis adapter), não lidas, favoritos, digitando |
| 2.7 | Atribuição manual, "assumir", trava de escrita do responsável |
| 2.8 | Abertura manual de protocolo e seleção de protocolo corrente |
| 2.9 | Script de migração de dados do ZapGestão (testado em cópia) |

**Aceite da fase:** dois atendentes trabalhando simultaneamente com o Sandbox; protocolos únicos sob concorrência.

## Fase 3 — Integração WhatsApp (Cloud API)

| # | Item |
|---|---|
| 3.1 | `WhatsAppCloudProvider`: envio de texto, mídia, resposta a mensagem específica |
| 3.2 | Webhook: verificação, assinatura, `webhook_events`, fila `inbound`, idempotência, lock por conversa |
| 3.3 | Mídias: download para S3 em stream, upload para a Meta |
| 3.4 | Status de entrega/leitura com avanço monotônico |
| 3.5 | Janela de 24 h, templates (sincronização, envio), consentimento |
| 3.6 | Retentativas, falhas definitivas, reprocessamento, painel de saúde do canal, alertas |
| 3.7 | Identificação do atendente (3 modos) |

**Aceite da fase:** testes com número de teste da Meta; webhook repetido 10× não duplica; falhas visíveis no painel.

## Fase 4 — Gestão operacional

| # | Item |
|---|---|
| 4.1 | Transferências (motivo, observação, recalcular permissões, mensagem ao cliente) |
| 4.2 | Mensagens automáticas configuráveis com variáveis e pré-visualização |
| 4.3 | Horário comercial, feriados, recessos e mensagem fora do horário |
| 4.4 | Chatbot de menu configurável (multi-nível, escolha de empresa, saída para humano) |
| 4.5 | Distribuição: round robin, menor carga, disponibilidade, carteira, especialidade, responsável fixo |
| 4.6 | Respostas rápidas por departamento com variáveis e anexos |
| 4.7 | Anotações internas: menções, pedido de apoio, anexos internos, notificações |
| 4.8 | Prioridades e SLA (tempo útil, suspensão, alertas de vencimento) |

## Fase 5 — Gestão estratégica

| # | Item |
|---|---|
| 5.1 | Dashboard em tempo real com filtros (período, departamento, colaborador, cliente) |
| 5.2 | Relatórios e exportação XLSX/CSV/PDF respeitando permissões |
| 5.3 | Pesquisa de satisfação (envio, resposta, comentário, tratativa do supervisor) |
| 5.4 | Consulta de auditoria |
| 5.5 | Indicadores de desempenho por atendente/departamento, mapa de demanda por horário |

## Fase 6 — Homologação

| # | Item |
|---|---|
| 6.1 | Cobertura de testes de unidade e integração dos módulos críticos (protocolo, permissões, webhook, SLA ≥ 90 %) |
| 6.2 | Testes de concorrência e carga (k6) |
| 6.3 | Testes de segurança (checklist SECURITY.md §13, OWASP ZAP), RLS |
| 6.4 | E2E Playwright dos fluxos principais |
| 6.5 | Validação com usuários de cada departamento, correção de bugs |
| 6.6 | Ensaio de implantação e de restauração de backup |
| 6.7 | **Implantação em produção — somente com autorização expressa** |

## Futuro (seção 25)

Integração FORVANT Conecta, portal do cliente (pele `fv-portal` do kit) e consulta de protocolos, CRM, sistemas
contábeis, Instagram, e-mail, chat no site, IA (classificação, resumo, sugestão de resposta, transcrição de áudio),
base de conhecimento, comercialização SaaS multiempresa (cobrança, onboarding de organizações), campanhas com templates
de marketing e opt-in.
