# PrintFlow — demo de gráfica online

Demo navegável de um sistema completo para gráfica: **loja online com calculadora de preços**, **checkout**, **área do cliente** e **backoffice** com pedidos, orçamentos, atendimento WhatsApp simulado, produção, artes, clientes, produtos, regras de preço e **módulo financeiro próprio** integrado aos pedidos e **módulo contábil e patrimonial** em partidas dobradas (diário, razão, balancete, balanço, DRE, depreciação, fechamento mensal e zeramento anual) e **RH com folha importada do escritório contábil** — cobrindo a especificação do MVP v0.1, incluindo as seções 20 e 24.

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
9. **Contabilidade** → *Lançamentos*: veja a venda do pedido criado no passo 3 (D Clientes · C Receita de vendas). Crie um lançamento manual desequilibrado para ver o bloqueio e depois estorne um lançamento.
10. *Patrimônio* → **Calcular depreciação** do mês atual. *Fechamento* → feche o mês anterior e **encerre o exercício anterior** (zeramento). *Balanço* e *Balancete* confirmam que tudo continua batendo.
11. **Recursos humanos**: troque para o perfil *Recursos Humanos* → *Colaboradores* (CPF mascarado; clique no olho para ver — o acesso é auditado) → *Folha importada* → **Importar resumo** → *Usar exemplo com erros* para ver o relatório de linhas inválidas. Troque para *Contabilidade*, abra a folha *Aguardando aprovação*, **Aprovar** e **Contabilizar**: o lote contábil e as contas a pagar de salários, benefícios, FGTS e retenções são gerados, e o comparativo importado × lançado mostra ✓.
12. **Offset pelo WhatsApp**: abra a conversa de *Thiago Rezende* → **Orçamento Offset** → cartela blister, 10.000 un → **Salvar rascunho** → **Enviar resumo pelo WhatsApp** → **Registrar aprovação** → **Converter em pedido** → **Gerar OP Offset**. Na loja, a cartela não aparece em lugar nenhum.
13. *Logs de auditoria* mostra cada ação feita acima, com usuário e horário.
14. *Configurações → Restaurar dados da demo* volta tudo ao estado inicial.

Contas de cliente de demonstração (qualquer senha): `compras@graodourado.demo`, `livia.moraes@email.demo`, `contato@bemestar.demo`.

Cupons: `PRINT10` (10%), `BEMVINDO` (R$ 20 acima de R$ 100), `FRETEGRATIS` (acima de R$ 150), `CARTAO15` (só cartões de visita), `BLACK25` (expirado — para ver a validação).

Perfis do backoffice: Administrador, Atendimento, Produção, Financeiro, **Contabilidade**, **Recursos Humanos** e **Orçamentista** (troque no canto superior direito).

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
    │   ├── accountingSeed.ts    # Exercício anterior, bens patrimoniais e contabilização dos dados da demo
    │   └── seed.ts              # Clientes, pedidos, conversas, financeiro, artes, usuários
    ├── lib/
    │   ├── pricing.ts           # Calculadora de preços, validação, frete simulado, cupons
    │   ├── finance.ts           # Saldo, séries do fluxo de caixa, projeções e relatórios
    │   ├── format.ts            # Moeda, datas, máscaras
    │   └── chart.ts             # Estilos compartilhados dos gráficos
    │   ├── accounting.ts        # Plano de contas, partidas dobradas, estorno, relatórios, depreciação, encerramento
    │   ├── postings.ts          # Lançamentos automáticos (venda, recebimento, despesa, reembolso, caixa)
    │   ├── payroll.ts           # Leitura do CSV da folha, mapeamento, validação e lote contábil
    │   └── csv.ts               # Exportação CSV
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
                                 # accounting/: Lançamentos, Razão, Balancete, Balanço, DRE, Patrimônio,
                                 #             Fechamento, Plano de contas, Auditoria
                                 # hr/: Colaboradores, Folha importada, Holerites, Relatórios de RH
```

## Rotas

| Loja | Backoffice |
|---|---|
| `/` · `/categorias` · `/produtos` · `/produto/:id` | `/admin` · `/admin/pedidos` · `/admin/orcamentos` · `/admin/whatsapp` |
| `/carrinho` · `/checkout` · `/pedido-confirmado/:id` | `/admin/clientes` · `/admin/produtos` · `/admin/precos` · `/admin/artes` |
| `/login` · `/minha-conta` | `/admin/producao` · `/admin/financeiro` · `/admin/contas-a-pagar` |
| `/meus-pedidos` · `/meus-pedidos/:id` | `/admin/contas-a-receber` · `/admin/fluxo-de-caixa` · `/admin/relatorios` · `/admin/usuarios` · `/admin/configuracoes` · `/admin/auditoria` |
| | **RH:** `/admin/colaboradores` · `/admin/folha` · `/admin/holerites` · `/admin/relatorios-rh` |
| | **Produção offset:** `/admin/ops` · `/admin/ops/:id` · `/admin/estoque` · `/admin/orcamentos-offset` · `/admin/parametros-offset` · login `/admin/entrar` |
| | **Contabilidade:** `/admin/lancamentos` · `/admin/razao` · `/admin/balancete` · `/admin/balanco` · `/admin/dre` · `/admin/patrimonio` · `/admin/fechamento` · `/admin/plano-de-contas` |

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

Cada opção define **como é cobrada**: valor fixo, por unidade, por m², por página ou **percentual sobre o subtotal**, e quantos **dias extras** de produção adiciona. Tudo é editável em *Produtos* e *Regras de preço*, com simulador ao lado.

- **Medidas:** área arredondada para cima em 0,01 m², cobrança mínima de 0,25 m², limites de largura/altura por produto.
- **Quantidade:** faixas, mínimo e máximo por produto.
- **Prazo:** prazo padrão + dias extras por acabamento; urgência reduz o prazo; a data estimada pula fins de semana e **datas bloqueadas** (Configurações).
- **Cupons:** percentual, valor fixo ou frete grátis; pedido mínimo, vigência, limite de usos, uso por cliente e restrição por categoria.
- **Versionamento:** cada alteração de preço cria uma nova versão (`priceVersion`) com histórico de quem mudou e o quê; os itens do pedido guardam a versão e o valor da época. O preço é **recalculado novamente ao criar o pedido** (`placeOrder` / `createQuote` em `StoreContext.tsx`), usando os dados atuais do produto.

## Regras de integração implementadas

- Todo pedido gera uma **conta a receber**; orçamentos só geram ao virar pedido.
- Pagamento confirmado (no pedido ou no financeiro) → pedido **Pago** + recebível quitado + entrada no caixa.
- Pedido cancelado → recebíveis pendentes **cancelados**.
- Reembolso → recebível **Reembolsado** + **saída de caixa** e conta a pagar vinculadas ao pedido.
- Despesas podem ser **vinculadas a um pedido**; despesas recorrentes geram a próxima parcela ao serem pagas.
- Aprovar arte → pedido *Aprovado para produção*; reprovar → volta para *Aguardando arte*.
- Vencimento passado em conta pendente → exibida como **Atrasado**.
- Todas as mudanças de status ficam no **histórico** do pedido, com usuário e data.
- **Parcelas no cartão** → uma conta a receber por vencimento; o pedido vira *Pago* quando todas forem recebidas.
- **Taxa da operadora** registrada separadamente no recebimento (despesa financeira + saída de caixa).
- **Desconto após a criação** → ajusta o saldo a receber, grava no histórico e lança *Descontos concedidos*.
- **Regra para iniciar a produção** configurável: pagamento confirmado, arte aprovada ou ambos.
- Dashboards e gráficos são **recalculados** a cada alteração.

## Contabilidade e patrimônio

Módulo em `src/lib/accounting.ts` (motor) e `src/lib/postings.ts` (lançamentos automáticos). Toda operação de negócio gera lançamento em **partidas dobradas**; lançamentos desequilibrados são bloqueados e nada é apagado — correções são feitas por **estorno**.

| Evento | Lançamento automático |
|---|---|
| Pedido criado | D Clientes (líquido) · D Descontos concedidos · C Receita de vendas · C Receita de fretes |
| Recebimento | D Caixa/Banco (líquido da taxa) · D Taxas de pagamento · C Clientes |
| Pedido cancelado sem recebimento | Estorno da venda |
| Reembolso | D Devoluções e cancelamentos · C Banco |
| Conta a pagar lançada / paga | D Despesa ou Custo (conforme categoria) · C Fornecedores → D Fornecedores · C Caixa/Banco |
| Compra de bem | D Imobilizado · C Fornecedores ou Banco |
| Depreciação mensal | D Depreciação · C Depreciação acumulada (por bem e centro de custo) |
| Baixa de bem | D Depreciação acumulada · D Perda na baixa · C Imobilizado |
| Encerramento anual | Zera receitas, custos e despesas contra Lucros acumulados |

- **Plano de contas** hierárquico (sintéticas/analíticas, natureza, grupo, centro de custo, permissão de lançamento manual, ativa/inativa) e **parametrização** das contas usadas por categoria financeira, forma de pagamento e tipo de bem.
- **Lançamentos:** manual com várias linhas, rascunho, duplicar (recorrente), anexo, documento de origem, centro de custo, filtros e exportação do diário.
- **Relatórios:** livro razão com saldo corrido, balancete (com checagem débitos = créditos), balanço com comparação entre datas e drill-down até os lançamentos, DRE mensal/anual com % sobre a receita e comparação. Todos indicam período e data de emissão.
- **Fechamento:** conferências (desequilíbrio, rascunhos, depreciação, contas sem parametrização), bloqueio de período, reabertura com motivo, e **zeramento anual** com simulação, confirmação e estorno controlado.
- Fechar/reabrir períodos e editar o plano de contas exigem perfil Administrador ou Contabilidade.
- A carga inicial traz o exercício anterior completo (aberto para você testar o encerramento) e o atual consolidado mês a mês; caixa, clientes e fornecedores contábeis batem com o financeiro.

> O plano de contas, a depreciação (linear) e os encerramentos são **gerenciais**: devem ser validados pelo contador responsável antes de uso oficial.

## Recursos humanos e folha importada

O sistema **não calcula a folha**: recebe o resumo do escritório contábil, confere, armazena e contabiliza. Código em `src/lib/payroll.ts` e `src/pages/admin/hr/`.

- **Colaboradores:** matrícula, CPF, cargo, departamento, centro de custo, local, admissão/desligamento, vínculo, situação, dados bancários e observações. CPF e dados bancários aparecem mascarados; cada visualização e alteração vai para a auditoria.
- **Departamentos** ligados aos centros de custo; departamentos *produtivos* lançam a folha em custos de produção (mão de obra direta), os demais em despesas.
- **Importação do resumo (CSV):** competência, escritório de origem, mapeamento de colunas na primeira importação, layout salvo e reconhecido automaticamente nas próximas, pré-visualização, conferência `bruto − descontos + encargos + provisões` contra o total informado pelo escritório, detecção de arquivo duplicado (hash) e de competência já importada (exige justificativa e autorização da Contabilidade), relatório de linhas com erro.
- **Estados:** Arquivo recebido → Em validação → Com inconsistências / Aguardando aprovação → Importado → Contabilizado → Estornado. Nada é contabilizado sem aprovação; folha aprovada não é editada (correção por novo arquivo).
- **Contabilização:** lote com competência, arquivo, escritório, centro de custo, usuário e identificador (`FOLHA-AAAA-MM-nn`), agrupado por competência, centro de custo ou colaborador. Gera contas a pagar de salários líquidos, benefícios, FGTS e retenções; o pagamento baixa o passivo correspondente.

  | Débito | Crédito |
  |---|---|
  | Salários (custo ou despesa) · Encargos · Benefícios · Provisão de férias e 13º | Salários a pagar · Tributos e retenções · Encargos a recolher · Benefícios a pagar · Provisões |

- **Estorno** com motivo obrigatório, mantendo o lançamento original; bloqueado se algum compromisso da folha já foi pago.
- **Holerites (PDF):** associação automática pela matrícula no nome do arquivo, substituição com motivo e versões anteriores preservadas, visualização registrada na auditoria.
- **Relatórios:** folha por competência, por departamento e centro de custo, custos de pessoal por período, encargos e provisões, colaboradores ativos/afastados/desligados, holerites por competência, importado × contabilizado e folhas com inconsistências.
- **Permissões:** RH cadastra e importa; Contabilidade valida o mapa de contas, aprova e contabiliza; Financeiro consulta valores; Produção e Atendimento não acessam salários, holerites nem dados pessoais.

> XLSX e lotes .zip de holerites exigem leitura no servidor (não incluída na demo: use CSV e PDFs). Fórmula de conferência e mapa de contas devem ser homologados com o escritório e o contador.

---

## Ordem de Produção (OP) offset

Código em `src/lib/production.ts`, `src/pages/admin/op/`, `src/components/admin/OpCreateModal.tsx` e `OpDocument.tsx`.

- **Geração a partir do pedido** (botão *Gerar OP* no pedido) com validação de campos obrigatórios, cálculo automático de tiragem (`ceil(quantidade / montagem)`), chapas (cores frente + verso), acerto/perda e custo planejado (material, chapas, faca, acabamento).
- **Fluxo:** Rascunho → Aguardando arte → Arte recebida → Arte aprovada → Liberada → Pré-impressão → Impressão → Acabamento → Conferência → Pronta → Expedida → Entregue → Concluída, mais *Bloqueada* e *Cancelada*. Cada avanço checa pré-requisitos (arte aprovada, máquina definida na impressão, apontamentos, conferência); exceção só com motivo e perfil autorizado.
- **Arte:** revisões versionadas, aprovação/reprovação com motivo, justificativa quando a OP é criada sem arte.
- **Apontamentos** de impressão (folhas), acabamento e conferência (unidades), com estorno; divergência acima da tolerância exige aprovação.
- **Estoque:** baixa de material e chapas com lançamento contábil (D 5.1.01 / C 1.1.3.01); entrada de material (D 1.1.3.01 / C fornecedores).
- **Documento da OP** imprimível/PDF com QR Code que abre a OP no backoffice (exige login), versões numeradas e a versão vigente destacada.
- **Campos críticos travados** após a liberação; alteração controlada só pelo administrador, com motivo, voltando a OP para *Arte aprovada*.
- **Sincronização** do status da OP com o status de produção do pedido; cancelamento de pedido com OP exige motivo e registra o custo já incorrido.
- **Robustez:** cliques repetidos são ignorados (idempotência por requisição); `window.__printflowFailNext = true` no console simula falha na próxima gravação, que é descartada sem estado parcial.
- **Backup:** exportação e restauração do banco local em *Configurações*.
- **Login do backoffice (simulado):** `/admin/entrar`, senha `demo`.

### Roteiro de testes OP offset

O roteiro (41 casos + acessibilidade) roda automatizado com Playwright:

```bash
npm run build && npx vite preview --port 4173 &
node tests/op-offset.e2e.cjs docs/testes-op-offset/evidencias
node tests/op-report.cjs docs/testes-op-offset
```

Resultado e evidências (capturas, PDF da OP, CSV, `resultados.json`) em `docs/testes-op-offset/RESULTADO.md`.

---

## Offset restrito ao atendimento via WhatsApp

Código em `src/lib/offsetQuote.ts`, `src/components/admin/OffsetQuoteModal.tsx`, `OffsetQuotePanel.tsx` e `src/pages/admin/offset/`.

- **Canal e tipo de produção no produto:** `site_publico`, `whatsapp_interno` ou `ambos`; tipo Digital, Offset, Grande formato, Acabamento ou Personalizado. Produto Offset nasce como `whatsapp_interno`. Só o Administrador muda canal e tipo.
- **Loja pública:** produtos `whatsapp_interno` não aparecem na home, nas categorias (categoria só com Offset some), na busca, no rodapé nem por URL direta. O carrinho oculta e avisa sobre itens adulterados, e o checkout recusa o pedido.
- **Orçamento Offset na conversa:** botão *Orçamento Offset* no WhatsApp com dados técnicos (produto técnico, material, formato, cores, montagem, máquina, acabamentos, prazo e margem) e memória de cálculo (tiragem, acerto, chapas, horas de máquina, custos, margem, preço final e unitário). Preço = custo ÷ (1 − margem); abaixo da margem mínima, só Orçamentista ou Administrador.
- **Fluxo:** Rascunho → Enviado (o resumo vai para a conversa sem custo, margem, máquina ou chapas) → Aprovado (registro de como o cliente aprovou) → Convertido em pedido, com conta a receber e lançamento contábil. Recusa com motivo. Cada revisão tem motivo e exige novo envio e nova aprovação.
- **OP:** a OP de produto Offset só nasce de orçamento aprovado e convertido. Ela herda os dados técnicos da revisão aprovada e guarda vínculo com orçamento, pedido e conversa.
- **Mensagens por status da OP:** cada avanço gera nota interna na conversa. O cliente recebe mensagem só nos status com template ativo (liberada, impressão, acabamento, pronta e concluída), sem número da OP nem dados internos. Os templates ficam em *Parâmetros do Offset*.
- **Perfis:** Atendimento cria e envia orçamentos e converte em pedido. **Orçamentista** (perfil novo) configura custos, margens, validade e templates. Produção atualiza a OP. Financeiro e Contabilidade consultam preço e custos. O cliente não acessa o módulo.

### Roteiro de testes da seção 25

```bash
npm run build && npx vite preview --port 4173 &
node tests/offset-whatsapp.e2e.cjs docs/testes-offset-whatsapp/evidencias
node tests/offset-report.cjs docs/testes-offset-whatsapp
```

Resultado em `docs/testes-offset-whatsapp/RESULTADO.md`.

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
| Exportações | CSV de pedidos, relatórios, diário, razão, balancete, balanço, DRE e auditoria é real (registrado na auditoria); PDF é simulado |
| Recuperação de acesso | Formulário e registro em auditoria; o e-mail não é enviado |
| Auditoria | Registro no LocalStorage; em produção, tabela append-only com retenção |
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

12 produtos · 8 categorias · 17 pedidos (15 pedidos + 2 orçamentos) · 10 clientes · 8 conversas de WhatsApp · 15 contas a receber · 8 contas a pagar · 6 artes · 5 usuários · 38 movimentos de caixa · 6 bens patrimoniais · ~200 lançamentos contábeis (exercício anterior + atual) · 6 cupons · 9 colaboradores · 5 importações de folha (contabilizada, estornada/substituída, com inconsistências e aguardando aprovação) · 16 holerites. CPFs são fictícios e inválidos. Nomes, telefones (`(11) 98000-xxxx`) e e-mails (`*.demo`) são fictícios. As datas são relativas ao primeiro acesso, para a demo sempre parecer atual.

Identidade visual e ilustrações foram criadas para esta demo (SVG próprio, sem imagens externas). A única dependência de rede opcional é a fonte *Plus Jakarta Sans* do Google Fonts; sem internet, a interface usa a fonte do sistema.
