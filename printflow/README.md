# PrintFlow — demo de gráfica online

Demo navegável de um sistema completo para gráfica: **loja online com calculadora de preços**, **checkout**, **área do cliente** e **backoffice** com pedidos, orçamentos, atendimento WhatsApp simulado, produção, artes, clientes, produtos, regras de preço e **módulo financeiro próprio** integrado aos pedidos.

Roda 100% no navegador: sem backend, sem APIs externas. Todos os dados são fictícios e as alterações ficam salvas no **LocalStorage**.

> Stack: React 18 · TypeScript · Vite · Tailwind CSS · React Router · Recharts · Lucide React

---

## Como executar

Pré-requisito: **Node.js 18+** (testado com Node 22).

```bash
cd printflow
npm install
npm run dev
```

Abra http://localhost:5173.

- Loja: `http://localhost:5173/`
- Backoffice: `http://localhost:5173/admin`

### Build de produção

```bash
npm run build     # checa tipos (tsc) e gera /dist
npm run preview   # serve o build em http://localhost:4173
```

### Versão em um único arquivo HTML

```bash
npm run build:html   # gera dist-html/printflow-demo.html (~1 MB, JS e CSS embutidos)
```

Abre com duplo clique, sem servidor e sem `npm install` para quem só vai ver a demo. Usa roteamento em memória (a URL não muda ao navegar). O arquivo já gerado está versionado em `dist-html/`.

O `/dist` é um SPA estático. Em hospedagens (Netlify, Vercel, S3 + CloudFront, Nginx), configure o *fallback* de rotas para `index.html`.

---

## Roteiro de apresentação (5 minutos)

1. **Loja** → `Calcular orçamento` → abra *Banner em lona*. Altere largura/altura, acabamentos e urgência: o preço e o resumo do cálculo mudam em tempo real.
2. Envie um arquivo de arte (upload simulado) e clique **Comprar agora**.
3. **Checkout**: preencha os dados, escolha *Entrega* com CEP `01010-000` (motoboy local), aplique o cupom `PRINT10` e **Finalize**. O pedido é criado com status *Aguardando pagamento* e o QR Code Pix simulado aparece.
4. Clique **Acompanhar pedido** → área do cliente com linha do tempo da produção.
5. **Backoffice** → *Pedidos*: abra o novo pedido, mude o status de produção, clique **Confirmar pagamento** e veja a conta a receber baixada automaticamente e o histórico.
6. *WhatsApp*: abra uma conversa → **Criar orçamento** → configure → *Salvar e enviar na conversa* → **Transformar em pedido**.
7. *Financeiro*, *Contas a pagar/receber* e *Fluxo de caixa*: os indicadores e gráficos recalculam na hora.
8. No canto superior direito, troque o usuário para **Produção** ou **Financeiro** e veja os menus mudarem.
9. *Configurações → Restaurar dados da demo* volta tudo ao estado inicial.

Contas de cliente de demonstração (qualquer senha): `compras@graodourado.demo`, `livia.moraes@email.demo`, `contato@bemestar.demo`.

Cupons: `PRINT10` (10%), `BEMVINDO` (R$ 20 acima de R$ 100), `FRETEGRATIS` (acima de R$ 150).

---

## Estrutura de pastas

```
printflow/
├── index.html
├── package.json · vite.config.ts · tailwind.config.js · tsconfig.json
├── public/favicon.svg
└── src/
    ├── main.tsx                 # Providers (Router, Store, Toast)
    ├── App.tsx                  # Todas as rotas
    ├── types.ts                 # Tipos de domínio
    ├── data/
    │   ├── catalog.ts           # Categorias, 12 produtos e cupons
    │   └── seed.ts              # Clientes, pedidos, conversas, financeiro, artes, usuários
    ├── lib/
    │   ├── pricing.ts           # Calculadora de preços, validação, frete simulado, cupons
    │   ├── finance.ts           # Saldo, séries do fluxo de caixa, projeções e relatórios
    │   ├── format.ts            # Moeda, datas, máscaras
    │   └── chart.ts             # Estilos compartilhados dos gráficos
    ├── store/StoreContext.tsx   # Estado global + regras de integração + LocalStorage
    ├── hooks/useSimulatedLoading.ts
    ├── components/
    │   ├── ui.tsx               # Button, Card, Modal, Drawer, ConfirmDialog, Tooltip, Tabs, Table,
    │   │                        # Breadcrumbs, EmptyState, StatCard, Skeleton…
    │   ├── StatusBadge.tsx      # Cores de Pago, Pendente, Atrasado, Em produção, Enviado, Concluído…
    │   ├── Toast.tsx            # Mensagens de sucesso/erro
    │   ├── ProductArt.tsx       # Ilustrações SVG originais + logotipo
    │   ├── ProductConfigurator.tsx  # Configurador + resumo de preço (loja, admin e WhatsApp)
    │   ├── ProductCard.tsx · OrderTimeline.tsx
    │   └── admin/               # OrderDrawer, QuoteBuilder, ProductForm
    ├── layouts/                 # StoreLayout (header, rodapé, nav mobile) · AdminLayout (sidebar, perfis)
    └── pages/
        ├── store/               # Home, Categorias, Produtos, Produto, Carrinho, Checkout,
        │                        # Confirmação, Login, Minha conta, Meus pedidos, Detalhe
        └── admin/               # Dashboard, Pedidos, Orçamentos, WhatsApp, Clientes, Produtos,
                                 # Regras de preço, Artes, Produção, Financeiro, Contas a pagar,
                                 # Contas a receber, Fluxo de caixa, Relatórios, Usuários, Configurações
```

## Rotas

| Loja | Backoffice |
|---|---|
| `/` · `/categorias` · `/produtos` · `/produto/:id` | `/admin` · `/admin/pedidos` · `/admin/orcamentos` · `/admin/whatsapp` |
| `/carrinho` · `/checkout` · `/pedido-confirmado/:id` | `/admin/clientes` · `/admin/produtos` · `/admin/precos` · `/admin/artes` |
| `/login` · `/minha-conta` | `/admin/producao` · `/admin/financeiro` · `/admin/contas-a-pagar` |
| `/meus-pedidos` · `/meus-pedidos/:id` | `/admin/contas-a-receber` · `/admin/fluxo-de-caixa` · `/admin/relatorios` · `/admin/usuarios` · `/admin/configuracoes` |

---

## Calculadora de preços

```
Preço final = preço base
            + adicional de quantidade   (faixa escolhida, páginas × exemplares ou unidades)
            + adicional de material     (papel, lona, impressão frente/verso…)
            + adicional de acabamento   (laminação, verniz, ilhós, encadernação, instalação…)
            + adicional de tamanho      (formato ou área em m²)
            + adicional de urgência     (% configurável: expressa e super expressa)
            + entrega                   (retirada, motoboy, PAC, SEDEX — simulado pelo CEP)
            − cupom ou desconto
```

Cada opção define **como é cobrada**: valor fixo, por unidade, por m² ou por página, e quantos **dias extras** de produção adiciona. Tudo é editável em *Produtos* e *Regras de preço*, com simulador ao lado. O preço é **recalculado novamente ao criar o pedido** (`placeOrder` / `createQuote` em `StoreContext.tsx`), usando os dados atuais do produto.

## Regras de integração implementadas

- Todo pedido gera uma **conta a receber**; orçamentos só geram ao virar pedido.
- Pagamento confirmado (no pedido ou no financeiro) → pedido **Pago** + recebível quitado + entrada no caixa.
- Pedido cancelado → recebíveis pendentes **cancelados**.
- Reembolso → recebível **Reembolsado** + **saída de caixa** e conta a pagar vinculadas ao pedido.
- Despesas podem ser **vinculadas a um pedido**; despesas recorrentes geram a próxima parcela ao serem pagas.
- Aprovar arte → pedido *Aprovado para produção*; reprovar → volta para *Aguardando arte*.
- Vencimento passado em conta pendente → exibida como **Atrasado**.
- Todas as mudanças de status ficam no **histórico** do pedido, com usuário e data.
- Dashboards e gráficos são **recalculados** a cada alteração.

---

## Funcionalidades simuladas nesta demo

| Funcionalidade | Como está simulada |
|---|---|
| Banco de dados | Estado em memória + LocalStorage (`printflow:db`), sincronizado entre abas |
| Login de clientes | Busca por e-mail nos clientes mockados, aceita qualquer senha |
| Usuários e permissões | Troca de perfil no topo do admin; menus e rotas ocultados por perfil |
| Pagamento Pix/cartão | QR Code e formulário ilustrativos; confirmação manual no admin |
| Upload de artes e comprovantes | Guarda apenas o nome do arquivo; download mostra aviso |
| Imagem de produto | Salva como dataURL (até 400 KB) no LocalStorage |
| Frete | Cálculo fictício pelo primeiro dígito do CEP |
| WhatsApp | Conversas locais, respostas automáticas do "cliente" após o envio |
| E-mails e notificações | Toasts e feed de atividades |
| Exportações | CSV de pedidos é real; PDF de relatórios é simulado |
| Carregamento | Skeletons com latência artificial (`useSimulatedLoading`) |

## O que exige backend e APIs reais

Os pontos estão marcados no código com `TODO(...)`:

| Integração | Onde conectar |
|---|---|
| **Banco de dados / API** | `src/store/StoreContext.tsx` (cada ação vira um endpoint, regras em transação), `src/data/*`, `src/lib/finance.ts` |
| **API do WhatsApp** (Business Cloud API) | `src/pages/admin/WhatsApp.tsx`, `sendMessage` no store — webhooks de recebimento, envio, templates e mídia |
| **Gateway de pagamento** | `placeOrder` no store e `src/pages/store/Checkout.tsx` — cobrança Pix/cartão, tokenização e webhook de confirmação |
| **Armazenamento de arquivos** (S3/GCS) | `ProductDetail.tsx`, `Checkout.tsx`, `Arts.tsx`, `ProductForm.tsx` — upload com URL assinada, preflight, antivírus |
| **Serviço de e-mail** | `placeOrder`, `setProductionStatus`, `Arts.tsx` — confirmação de pedido e avisos de produção |
| **Autenticação real** | `src/pages/store/Login.tsx`, `src/pages/admin/Users.tsx`, `ROLE_ACCESS` — senhas com hash, sessões, RBAC no servidor |
| **Frete** | `estimateShipping` em `src/lib/pricing.ts` — Correios / Melhor Envio / Frenet |
| Nota fiscal, conciliação bancária | Não incluídas — integração com emissor de NF-e/NFS-e e Open Finance/OFX |

> A calculadora roda no front-end apenas para dar feedback imediato. Em produção, o **preço deve ser recalculado no servidor** ao criar o pedido.

---

## Dados mockados

12 produtos · 8 categorias · 17 pedidos (15 pedidos + 2 orçamentos) · 10 clientes · 8 conversas de WhatsApp · 15 contas a receber · 8 contas a pagar · 6 artes · 4 usuários · 30+ lançamentos de caixa. Nomes, telefones (`(11) 98000-xxxx`) e e-mails (`*.demo`) são fictícios. As datas são relativas ao primeiro acesso, para a demo sempre parecer atual.

Identidade visual e ilustrações foram criadas para esta demo (SVG próprio, sem imagens externas). A única dependência de rede opcional é a fonte *Plus Jakarta Sans* do Google Fonts; sem internet, a interface usa a fonte do sistema.
