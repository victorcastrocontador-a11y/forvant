# FORVANT Atendimento

Central de Atendimento e Gestão de Conversas via WhatsApp da **FORVANT Contabilidade Estratégica**:
atendimento multiusuário e multidepartamental com protocolos, filas, transferências, SLA, anotações internas,
dashboard gerencial e integração com a API oficial do WhatsApp (Cloud API).

> **Situação: Fase 0 — arquitetura em aprovação.** A documentação abaixo descreve a solução proposta.
> Nenhuma alteração estrutural no código será feita antes da aprovação (especificação, seção 26).

## Documentação

| Documento | Conteúdo |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | análise do repositório, arquitetura, stack, módulos, riscos, decisões pendentes |
| [SOFTWARE_DESIGN.md](SOFTWARE_DESIGN.md) | conceitos, fluxos de atendimento, regras de negócio, interface, critérios de aceite, ADRs |
| [DATABASE.md](DATABASE.md) | modelo entidade-relacionamento, integridade, protocolo, índices, migração, retenção |
| [API.md](API.md) | endpoints REST e eventos WebSocket |
| [SECURITY.md](SECURITY.md) | autenticação, RBAC, LGPD, auditoria, checklist de produção |
| [ROADMAP.md](ROADMAP.md) | backlog por fases |
| [DEPLOYMENT.md](DEPLOYMENT.md) | implantação em VPS, HTTPS, Meta, backups e restauração |
| [CHANGELOG.md](CHANGELOG.md) | histórico de versões |
| [.env.example](.env.example) | variáveis de ambiente |

## Stack proposta

Next.js · React · TypeScript · Tailwind CSS · shadcn/ui · NestJS · PostgreSQL · Prisma · Redis · BullMQ ·
Socket.IO · S3 · Docker Compose · Nginx — com a identidade visual do kit **Forvant UI**.

---

## Sistema atual (ZapGestão)

O código em `src/` e `public/` é o protótipo **ZapGestão** (Express + SQLite + Baileys), mantido em funcionamento até a
migração. Pela proposta de arquitetura ele será movido para `legacy/zapgestao/` e seus dados migrados.

> ⚠ O ZapGestão conecta o WhatsApp por QR Code (biblioteca Baileys), que **não é a API oficial** e viola os termos do
> WhatsApp; o número pode ser banido. A especificação do FORVANT Atendimento veda esse modelo em produção.

```bash
npm install
npm start          # http://localhost:3000
npm test
```

| Variável | Padrão | Descrição |
|---|---|---|
| `PORT` | `3000` | Porta HTTP |
| `DATA_DIR` | `./data` | Banco SQLite, sessão do WhatsApp e mídias |
| `JWT_SECRET` | gerado em `data/secret` | Chave de assinatura do login |

Faça backup da pasta `data/`: ela guarda o histórico e a sessão conectada.

```
src/server.js     API REST, login e Socket.IO
src/whatsapp.js   conexão Baileys, recebimento e envio
src/bot.js        chatbot, horário de atendimento e descadastro
src/campaigns.js  fila de disparos com intervalos e limite diário
src/store.js      contatos, conversas e mensagens
src/db.js         esquema SQLite e configurações padrão
public/           interface web (JavaScript puro)
test/             testes do chatbot
```
