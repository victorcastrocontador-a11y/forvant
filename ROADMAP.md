# Roadmap — FORVANT Atendimento

> Atende ao item 7 da seção 26 e à seção 23 da especificação.
> **Situação (17/12/2026): fases 1 a 5 entregues na v1.0; fase 6 (homologação) em andamento.**
> Legenda: ✅ entregue · 🔶 entregue com escopo reduzido (ver observação) · ⏳ pendente

## Fase 1 — Fundação ✅

| Item | Situação |
|---|---|
| ZapGestão em `legacy/zapgestao/`; monorepo pnpm, TypeScript strict | ✅ (sem Turborepo, desnecessário com 2 apps) |
| Docker Compose de desenvolvimento (PostgreSQL, Redis, MinIO, Mailpit) | ✅ `docker-compose.yml` |
| Prisma: schema e migrations | ✅ |
| Erros RFC 9457, validação zod, Swagger (fora de produção), `X-Request-Id` | ✅ |
| Autenticação: sessões opacas, Argon2id, troca e recuperação de senha, bloqueio por tentativas | ✅ |
| 2FA TOTP + códigos de recuperação, obrigatório por perfil (configurável) | ✅ |
| RBAC: perfis padrão e personalizados, permissões individuais, escopo por departamento | ✅ |
| Usuários: cadastro, senha temporária, desligamento, status, limite simultâneo, escala | ✅ |
| 9 departamentos iniciais (bootstrap), membros, supervisores, especialidades | ✅ |
| Auditoria com encadeamento de hash e verificação | ✅ |
| Frontend Next.js com o kit Forvant UI, modo claro/escuro, login + 2FA | ✅ |
| CI (GitHub Actions) | ⏳ |

## Fase 2 — Central de atendimento ✅

| Item | Situação |
|---|---|
| Contatos, empresas, vínculos com verificação e escopos, carteira, etiquetas, importação CSV | ✅ |
| Canais + `SandboxProvider` (simulador, só em desenvolvimento) | ✅ |
| Conversas, protocolos com sequência transacional, máquina de estados, histórico | ✅ |
| Mensagens e anexos (upload pela API, links assinados) | ✅ |
| Tela de 3 colunas: visões, filtros, busca, chat, dados do cliente | ✅ |
| Tempo real (Socket.IO + Redis), não lidas, favoritos | ✅ — indicador “digitando” ⏳ |
| Assumir, atribuir, trava de escrita do responsável, intervenção do supervisor | ✅ |
| Abertura manual e protocolo corrente | ✅ |
| Importação de dados do ZapGestão | ✅ `cli import-zapgestao` (testar numa cópia antes da migração real) |

## Fase 3 — Integração WhatsApp (Cloud API) ✅

| Item | Situação |
|---|---|
| `WhatsAppCloudProvider`: texto, mídia, resposta citada | ✅ |
| Webhook: verificação, assinatura HMAC, `webhook_events`, fila `inbound`, idempotência, lock por conversa | ✅ |
| Mídias recebidas baixadas para o armazenamento (hosts da Meta em lista de permissão) | ✅ |
| Status de entrega/leitura com avanço monotônico | ✅ |
| Janela de 24 h e modelos (sincronização e envio) | ✅ |
| Retentativas, falhas, reenvio, reprocessamento, saúde do número | ✅ — alertas externos ⏳ |
| Identificação do atendente (3 modos + desligada) | ✅ |
| **Validação com número real da Meta** | ⏳ depende do cadastro do escritório na Meta |

## Fase 4 — Gestão operacional ✅

| Item | Situação |
|---|---|
| Transferências com motivo, observação e aviso ao cliente | ✅ |
| Mensagens automáticas com variáveis e pré-visualização | ✅ |
| Expediente, feriados, recessos, mensagem fora do horário | ✅ |
| Chatbot de menu por número, escolha de empresa, saída para humano | 🔶 menu de um nível |
| Distribuição: fila, rodízio, menor carga, disponibilidade, carteira, especialidade, manual | ✅ |
| Respostas rápidas por departamento com variáveis | ✅ — anexos em respostas rápidas ⏳ |
| Anotações internas: tipos, menções, anexos, notificações | ✅ |
| Prioridades e SLA em horas úteis, pausas e alertas | ✅ |

## Fase 5 — Gestão estratégica ✅

| Item | Situação |
|---|---|
| Painel com filtros (período, departamento, colaborador) | ✅ |
| Exportação CSV/XLSX/PDF respeitando permissões, auditada | ✅ |
| Pesquisa de satisfação (nota, comentário, tratativa) | ✅ |
| Consulta e verificação da auditoria | ✅ |
| Indicadores por atendente/departamento, mapa de demanda por horário | ✅ |

## Fase 6 — Homologação (em andamento)

| Item | Situação |
|---|---|
| Testes de integração dos módulos críticos (protocolo, permissões, webhook, fluxo, segurança) | ✅ 42 testes |
| Imagens Docker, compose de produção, Nginx, Let's Encrypt, backup/restauração | ✅ |
| E2E: login via HTTPS, WebSocket, atualização em tempo real entre sessões | ✅ verificado manualmente com Playwright; suíte automatizada ⏳ |
| Testes de carga (k6) | ⏳ |
| Checklist de segurança (SECURITY.md §13), OWASP ZAP | ⏳ |
| Validação com usuários de cada departamento | ⏳ |
| Ensaio de implantação e restauração na VPS | ⏳ |
| **Implantação em produção — somente com autorização expressa** | ⏳ |

## Evoluções identificadas na v1

Row Level Security no PostgreSQL · CSP com *nonce* na interface · antivírus nos anexos · confirmação obrigatória ao
enviar anexo para contato não verificado · exportação dos dados de um titular (LGPD) · chatbot multinível ·
indicador “digitando” · atalhos globais de teclado · marca personalizável por organização.

## Futuro (seção 25)

Integração FORVANT Conecta, portal do cliente (pele `fv-portal` do kit) e consulta de protocolos, CRM, sistemas
contábeis, Instagram, e-mail, chat no site, IA (classificação, resumo, sugestão de resposta, transcrição de áudio),
base de conhecimento, comercialização SaaS multiempresa (cobrança, onboarding de organizações), campanhas com templates
de marketing e opt-in.
