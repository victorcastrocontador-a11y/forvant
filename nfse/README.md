# Forvant NFS-e

SaaS para emitir **Nota Fiscal de Serviço eletrônica (NFS-e) pelo Padrão Nacional**: o sistema monta a DPS, assina com o certificado A1 da empresa e envia para a **Sefin Nacional** (API do governo).

Uma conta pode ter várias empresas emissoras, para atender tanto um escritório contábil com vários clientes quanto uma empresa que emite as próprias notas.

## O que já funciona (Fase 1)

- **Contas e usuários**: cadastro, login, perfis administrador e operador, dados de cada conta isolados.
- **Empresas emissoras**: CNPJ ou CPF, inscrição municipal, município (tabela do IBGE), regime tributário (Simples Nacional, MEI, regimes especiais), série e numeração da DPS.
- **Certificado A1**: envio do `.pfx`, conferência de senha, validade e CNPJ, armazenamento criptografado (AES-256-GCM) e alerta de vencimento no painel.
- **Tomadores e serviços** cadastrados por empresa, com preenchimento automático pelo CNPJ (BrasilAPI) e pelo CEP (ViaCEP).
- **Emissão**:
  - XML da DPS no leiaute nacional **v1.01**, validado nos testes contra o XSD oficial.
  - Assinatura XMLDSig RSA-SHA256, compactação GZip e envio por HTTPS com o certificado da empresa (mTLS).
  - Tributação suportada:
    - ISS, com regras automáticas para informar ou não a alíquota (códigos de rejeição E0600 a E0640).
    - ISS retido pelo tomador.
    - Retenções de IRRF, CSLL, INSS e PIS/COFINS.
    - Descontos.
    - Tributos aproximados.
    - Grupo IBS/CBS da Reforma Tributária (opcional).
- **Pré-visualização** dos valores e do XML antes de emitir.
- **Rejeições** exibidas com o código e a mensagem da Sefin. Erros de preenchimento são barrados antes do envio e não consomem numeração.
- **Resposta perdida** (queda de rede ou tempo esgotado): a nota fica "pendente" e o botão *Verificar situação* consulta a DPS na Sefin; se a NFS-e não existir, reenvia o mesmo XML.
- **Cancelamento** (evento 101101) com motivo e justificativa.
- **DANFSe**: versão para impressão com QR Code de consulta pública, e download do PDF oficial do ADN.
- **Downloads** do XML da NFS-e, da DPS e do cancelamento.
- **Painel** com faturamento do mês, gráfico dos últimos 12 meses e certificados vencendo.
- **Auditoria** das ações sensíveis (emissão, cancelamento, troca de ambiente, certificado).

### Ambientes

Cada empresa trabalha em um destes ambientes:

| Ambiente | O que faz | Precisa de certificado? |
|---|---|---|
| **Simulação** | Não envia nada ao governo; gera notas fictícias para treinar e demonstrar. | Não |
| **Homologação** (produção restrita) | Envia para o ambiente de testes oficial da Sefin. Sem valor fiscal. | Sim |
| **Produção** | Emissão real, com valor fiscal. | Sim |

Toda empresa nova começa em **simulação**.

## Antes de emitir em produção

1. **Município**: o município do prestador precisa ter aderido ao Emissor Nacional. Os que ainda usam sistema próprio rejeitam a emissão pela Sefin Nacional.
2. **Homologação primeiro**: envie o certificado A1, mude a empresa para *homologação* e emita algumas notas de teste com os serviços e tomadores reais. Confira as rejeições, se houver.
3. **Revisão fiscal**: peça ao contador para conferir os pontos abaixo. O sistema aplica as regras de preenchimento da Sefin, mas **não decide a tributação** por você.
   - O código de tributação nacional e o NBS de cada serviço.
   - O regime tributário cadastrado.
   - As retenções.
   - Os campos de IBS/CBS.
4. **Numeração**: se a empresa já emitiu notas por outro sistema, ajuste a série ou o próximo número da DPS no cadastro da empresa.

## Rodar no computador (desenvolvimento)

Pré-requisitos: Node.js 20+ e PostgreSQL.

```bash
cd nfse
npm install
createdb nfse
DATABASE_URL=postgres://usuario:senha@localhost:5432/nfse npm start
```

Abra http://localhost:3000 e crie a conta. Em desenvolvimento as chaves de criptografia são geradas em `nfse/data/`.

### Testes

```bash
npm test                                   # núcleo: XML, XSD, assinatura, regras, mTLS
DATABASE_URL_TESTE=postgres://.../nfse_teste npm test   # inclui o teste de ponta a ponta da API (APAGA esse banco)
```

Os testes de XML usam o `xmllint` (pacote `libxml2-utils` no Debian/Ubuntu).

## Colocar na VPS

Use uma VPS Linux com pelo menos 1 GB de RAM (Ubuntu 22.04 ou 24.04, por exemplo) e um domínio.

**1. Aponte o domínio.** No DNS, crie um registro `A` (por exemplo `nfse.seudominio.com.br`) para o IP da VPS.

**2. Instale o Docker** na VPS:

```bash
curl -fsSL https://get.docker.com | sh
```

**3. Copie o projeto e configure:**

```bash
git clone <url-do-repositório> /opt/forvant
cd /opt/forvant/nfse
cp .env.example .env
nano .env
```

Preencha `DOMINIO` e gere as três chaves:

```bash
openssl rand -base64 24   # POSTGRES_PASSWORD
openssl rand -base64 32   # MASTER_KEY
openssl rand -base64 48   # JWT_SECRET
```

> **Guarde a `MASTER_KEY` fora da VPS** (num gerenciador de senhas, por exemplo). Sem ela, os certificados guardados no banco não podem ser lidos e precisam ser enviados de novo.

**4. Suba o sistema:**

```bash
docker compose up -d --build
```

O Caddy emite o certificado HTTPS automaticamente. Em um ou dois minutos o sistema estará em `https://seu-dominio`. Libere as portas 80 e 443 no firewall da VPS.

**5. Crie sua conta** pelo navegador. Se o sistema não for aberto ao público, mude `CADASTRO_ABERTO=false` no `.env` e rode `docker compose up -d` de novo. Os usuários seguintes são criados dentro da conta, em *Usuários*.

**6. Agende o backup** do banco (diário, guarda 30 dias):

```bash
crontab -e
# adicione a linha:
15 3 * * * cd /opt/forvant/nfse && ./scripts/backup.sh >> backups/backup.log 2>&1
```

Copie a pasta `backups/` para fora da VPS com regularidade. Para restaurar:

```bash
gunzip -c backups/ARQUIVO.sql.gz | docker compose exec -T db psql -U nfse -d nfse
```

**Atualizar o sistema:**

```bash
cd /opt/forvant
git pull
cd nfse
docker compose up -d --build
```

As migrações do banco rodam sozinhas na inicialização.

**Ver os logs:**

```bash
docker compose logs -f app
```

## Configuração (variáveis de ambiente)

| Variável | Obrigatória | Descrição |
|---|---|---|
| `DATABASE_URL` | sim | Conexão do PostgreSQL. O `docker-compose.yml` já monta essa variável. |
| `MASTER_KEY` | em produção | 32 bytes em base64; criptografa certificados e senhas. |
| `JWT_SECRET` | em produção | Assina as sessões de login. |
| `PORT` | não | Porta HTTP (padrão `3000`). |
| `CADASTRO_ABERTO` | não | `false` bloqueia a criação de novas contas. |
| `COOKIE_SECURE` | não | `true` exige HTTPS para o cookie de sessão (já ligado no Docker). |
| `NFSE_ALGORITMO_ASSINATURA` | não | `sha256` (padrão) ou `sha1`. |
| `SEFIN_URL_HOMOLOGACAO`, `SEFIN_URL_PRODUCAO`, `ADN_URL_HOMOLOGACAO`, `ADN_URL_PRODUCAO` | não | Trocam os endereços da Sefin e do ADN, se o governo mudar. |

## Como o código está organizado

```text
nfse/
├── src/
│   ├── nfse/            núcleo fiscal, sem dependência de banco ou web
│   │   ├── dps.js           monta o XML da DPS e do pedido de cancelamento
│   │   ├── regras.js        regras de preenchimento a partir do cadastro
│   │   ├── assinatura.js    assinatura XMLDSig
│   │   ├── certificado.js   leitura do .pfx (ICP-Brasil)
│   │   ├── sefin.js         cliente HTTP mTLS da Sefin/ADN e o simulador
│   │   └── municipios.js    tabela de municípios do IBGE
│   ├── emissao.js       fluxo de emissão, verificação e cancelamento
│   ├── app.js           rotas da API (Express)
│   ├── danfse.js        DANFSe em HTML
│   ├── auth.js, segredos.js, db.js, migracoes/
│   └── server.js
├── public/              interface web
├── schemas/             XSD oficiais v1.01 (usados nos testes)
├── test/
├── Dockerfile, docker-compose.yml, Caddyfile
└── scripts/backup.sh
```

## Limitações conhecidas

- **Validação real**: a integração foi testada contra os schemas oficiais e um servidor local que imita a Sefin, inclusive o mTLS. A **primeira emissão em homologação com o seu certificado** é a validação definitiva.
- **Quem emite**: só a emissão pelo próprio prestador (`tpEmit = 1`). Emissão pelo tomador ou intermediário ainda não está disponível.
- **Ainda não suportado**:
  - Tomador estrangeiro.
  - Obra.
  - Evento.
  - Deduções e reduções.
  - Benefício municipal.
  - Substituição de NFS-e.
- **IBS/CBS**: só o grupo básico (CST e cClassTrib).
- **Simulação**: as notas simuladas ficam em memória no servidor. Depois de reiniciar, *verificar* e *cancelar* notas antigas da simulação não funcionam (as notas continuam no banco).

## Próximos passos sugeridos (Fase 2)

- **API pública com chave por conta e webhooks**, para integrar ERPs e lojas.
- **Envio automático** do DANFSe e do XML ao tomador, por e-mail e WhatsApp (integração com o ZapGestão).
- **Emissão em lote** a partir de planilha, e notas recorrentes (mensalidades).
- **Substituição de NFS-e** e importação das notas recebidas pelo ADN (distribuição por NSU).
- **Planos e cobrança** da assinatura do SaaS.
