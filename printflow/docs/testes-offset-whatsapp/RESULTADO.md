# Resultado dos testes — Offset restrito ao atendimento via WhatsApp

**Sistema:** PrintFlow · **Especificação:** seção 25 (`especificacao-mvp-grafica-online.md`)
**Execução:** 03/12/2026, 01:43:23 · ambiente de demonstração (dados no LocalStorage, recriados no início) · execução automatizada pela interface com Playwright (`tests/offset-whatsapp.e2e.cjs`)

## Resumo

| Aprovado | Reprovado | Total |
|---|---|---|
| 16 | 0 | 16 |

Erros de JavaScript na página durante a execução: **0**.

### Massa de teste

Conversa com **Thiago Rezende** (contato sem cadastro), produto técnico **Cartela Blister Rodel 7 mm Export** (Triplex 320 g/m², folha 38,5 x 37,67 cm, produto 5,5 x 16,5 cm, 3 x 3 cores, montagem 12, Roland 200, corte e vinco). Revisão 1 com 5.000 un (tiragem 417); revisão 2 com 10.000 un (tiragem 834, 6 chapas). Os orçamentos ORC-OFF-0001 a 0003, que deram origem aos pedidos PV-000585, PV-000586 e PV-000587, vêm na carga inicial. Os dados são fictícios.

### Perfis usados

Administrador (Helena Prado), Atendimento (Mariana Lopes), **Orçamentista (Otávio Lins, perfil novo)**, Produção (Diego Ramos), Financeiro (Paula Nogueira), Contabilidade (Rodrigo Assunção) e visitante da loja sem sessão. Senha de demonstração: `demo`.


## Critérios de aceite (25.7)

| Caso | Critério / descrição | Perfil | Resultado | Observado | Evidências |
|---|---|---|---|---|---|
| OFW-01 | Produtos Offset não aparecem no site público. | cliente | ✅ Aprovado | Nenhum produto Offset (Cartela Blister Rodel 7 mm Export, Folheto institucional offset) apareceu na home, em Categorias, na lista, no filtro da categoria, nas buscas "cartela"/"offset" (sem resultados) ou no rodapé. A categoria "Embalagens e cartelas", que só tem Offset, sumiu da loja. A URL direta /produto/cartela-blister mostra "não encontrado", sem configurador. | [OFW-01-home.jpg](evidencias/OFW-01-home.jpg) · [OFW-01-busca-cartela.jpg](evidencias/OFW-01-busca-cartela.jpg) · [OFW-01-url-direta.jpg](evidencias/OFW-01-url-direta.jpg) |
| OFW-02 | Produtos Offset não aparecem no carrinho público. | cliente | ✅ Aprovado | Com um item Offset gravado à força no carrinho, a página do carrinho não o lista e avisa que ele não está disponível online. No checkout, "Finalizar pedido" foi recusado pela validação do servidor simulado: "Cartela Blister Rodel 7 mm Export não está disponível para compra no site. Fale com o atendimento pelo WhatsApp.". Nenhum pedido foi criado (20 pedidos). | [OFW-02-carrinho.jpg](evidencias/OFW-02-carrinho.jpg) · [OFW-02-checkout-recusado.jpg](evidencias/OFW-02-checkout-recusado.jpg) |
| OFW-03 | O atendente consegue iniciar o orçamento dentro de uma conversa do WhatsApp. | atendimento | ✅ Aprovado | Na conversa com Thiago Rezende, o botão "Orçamento Offset" abriu o formulário só com produtos técnicos (Cartela Blister Rodel 7 mm Export, Folheto institucional offset). Montagem de 40 peças ("não cabe na folha") e margem de 10% ("abaixo do mínimo de 15%: somente Orçamentista ou Administrador") foram bloqueadas. Com 5.000 un, a memória mostrou tiragem 417, acerto +73, 6 chapas e preço 1566,72, sem o custo detalhado (restrito). ORC-OFF-2026-0004 foi salvo como rascunho. | [OFW-03-validacao.jpg](evidencias/OFW-03-validacao.jpg) · [OFW-03-memoria-calculo.jpg](evidencias/OFW-03-memoria-calculo.jpg) |
| OFW-04 | O orçamento fica vinculado ao cliente e à conversa. | atendimento | ✅ Aprovado | ORC-OFF-2026-0004 guarda conversa (w6), cliente Thiago Rezende (cadastrado a partir do contato, (11) 98000-2011), telefone, atendente (Mariana Lopes (Atendimento)), produto técnico, material, formato, cores, máquina, tiragem, chapas, acabamento, prazo, custo, margem, preço e revisão. A conversa ganhou a nota interna, e a ficha abre pela lista "Orçamentos Offset". | [OFW-04-ficha.jpg](evidencias/OFW-04-ficha.jpg) |
| OFW-05 | O resumo pode ser enviado pelo WhatsApp. | atendimento | ✅ Aprovado | O resumo foi para a conversa como mensagem do atendente: Quantidade: 5.000 un; Material: Triplex 320 g/m²; Formato: 5,5 x 16,5 cm; Cores: 3 x 3; Acabamento: Corte e vinco; Valor unitário: R$ 0,3133 · revisão 1; Validade: 10/12/2026; total 1566,72; prazo 8 dias úteis. Nenhum dado interno (custo, margem, máquina, chapas, tiragem, número de OP) foi enviado. Status: Enviado. | [OFW-05-resumo-na-conversa.jpg](evidencias/OFW-05-resumo-na-conversa.jpg) |
| OFW-06 | (complementar) Revisão do orçamento e registro da aprovação do cliente. | atendimento | ✅ Aprovado | A revisão exige motivo. A rev. 2 (10.000 un, tiragem 834, 2419,89) voltou o orçamento para Rascunho, e a aprovação só ficou disponível depois do reenvio. Aprovação registrada na rev. 2 por Mariana Lopes (Atendimento): "Cliente respondeu "aprovado" às 10h12". A rev. 1 continua no histórico. | [OFW-06-aprovado.jpg](evidencias/OFW-06-aprovado.jpg) |
| OFW-07 | Um orçamento aprovado pode virar pedido. | atendimento | ✅ Aprovado | Pedido PV-001048 criado (canal WhatsApp, Aguardando pagamento, boleto, total 2419,89 = preço da rev. 2, 10.000 un), vinculado ao orçamento e à conversa. Dois cliques em "Confirmar pedido" geraram 1 pedido. | [OFW-07-pedido.jpg](evidencias/OFW-07-pedido.jpg) |
| OFW-08 | O pedido pode gerar uma OP Offset · A OP mantém vínculo com orçamento, pedido e conversa. | atendimento | ✅ Aprovado | OP-2026-0003 gerada da ficha do orçamento, com os dados técnicos da revisão aprovada (10.000 un, tiragem 834, 6 chapas, faca FACA-TR-12, arte rev. A). Histórico: "OP criada a partir do pedido PV-001048 · orçamento ORC-OFF-2026-0004 rev. 2 · conversa WhatsApp". A tela da OP mostra o pedido, o orçamento e o link da conversa. | [OFW-08-gerar-op.jpg](evidencias/OFW-08-gerar-op.jpg) · [OFW-08-op-vinculos.jpg](evidencias/OFW-08-op-vinculos.jpg) |
| OFW-09 | A produção consegue atualizar a OP sem expor o backoffice ao cliente. | producao | ✅ Aprovado | A Produção aprovou a arte e avançou a OP-2026-0003 até "Pré-impressão" pela tela da OP. O pedido acompanhou (Em produção). Um navegador sem sessão que abre o link da OP cai no login do backoffice. | [OFW-09-cliente-sem-acesso.jpg](evidencias/OFW-09-cliente-sem-acesso.jpg) |
| OFW-10 | O cliente recebe apenas as mensagens e status autorizados. | atendimento | ✅ Aprovado | A conversa recebeu 7 notas internas (uma por status: Rascunho, Aguardando planejamento, Aguardando arte, Arte recebida, Arte aprovada, Liberada para produção, Pré-impressão) e 1 mensagem ao cliente, só no status com template ativo: "Olá, Thiago! Seu pedido PV-001048 foi liberado para produção. Previsão: 15/12/2026.". "Pré-impressão" e os status anteriores ficaram só como nota interna. A mensagem ao cliente não leva número de OP, custos nem dados técnicos. | [OFW-10-conversa.jpg](evidencias/OFW-10-conversa.jpg) |
| OFW-11 | O financeiro recebe o pedido e o valor final normalmente. | financeiro | ✅ Aprovado | CR-0019 de 2419,89 (boleto, vencimento 05/12/2026) aparece em Contas a receber. O Financeiro consulta a ficha com custo estimado e margem, sem botões de alteração. | [OFW-11-contas-a-receber.jpg](evidencias/OFW-11-contas-a-receber.jpg) · [OFW-11-ficha-financeiro.jpg](evidencias/OFW-11-ficha-financeiro.jpg) |
| OFW-12 | A contabilidade recebe os lançamentos conforme as regras já definidas. | contador | ✅ Aprovado | A conversão gerou 1 lançamento(s) de venda vinculado(s) ao pedido (215): débito 2419,89 = crédito 2419,89 nas contas 1.1.2.01, 4.1.01. Nenhum lançamento desequilibrado no diário (215 lançamentos). | [OFW-12-lancamentos.jpg](evidencias/OFW-12-lancamentos.jpg) |

## Casos complementares

| Caso | Critério / descrição | Perfil | Resultado | Observado | Evidências |
|---|---|---|---|---|---|
| OFW-13 | OP Offset bloqueada sem orçamento aprovado | admin | ✅ Aprovado | Um pedido Offset sem orçamento de origem (PV-009001, criado à força) teve a OP recusada: "OP Offset só pode ser gerada a partir de um orçamento Offset aprovado e convertido em pedido (atendimento via WhatsApp).". O orçamento comum do WhatsApp não lista produtos Offset, que seguem só pelo "Orçamento Offset". | [OFW-13-bloqueio.jpg](evidencias/OFW-13-bloqueio.jpg) |
| OFW-14 | Permissões por perfil (25.6) | — | ✅ Aprovado | Produção: sem acesso a orçamentos Offset. Atendimento: cria orçamento, sem acesso a parâmetros. Atendimento: canal de venda bloqueado. Orçamentista: alterou chapa (R$ 40) e margem mínima (18%), com auditoria. Orçamentista e Financeiro: sem acesso ao WhatsApp. Administrador: novo produto Offset nasce como "WhatsApp interno". | [OFW-14-parametros-orcamentista.jpg](evidencias/OFW-14-parametros-orcamentista.jpg) · [OFW-14-produto-offset-canal.jpg](evidencias/OFW-14-produto-offset-canal.jpg) |
| OFW-15 | Template desativado não avisa o cliente | orcamentista | ✅ Aprovado | Com o template "Impressão" vazio, a OP-2026-0003 entrou em impressão: a conversa ganhou só a nota interna, sem mensagem ao cliente. As mensagens seguem os templates definidos pelo Orçamentista/Administrador. | [OFW-15-impressao.jpg](evidencias/OFW-15-impressao.jpg) |
| OFW-16 | Atendimento no celular (390 px) | atendimento | ✅ Aprovado | Em 390 px, a conversa da Cartagel abre a ficha do ORC-OFF-2026-0003 e o formulário de novo orçamento sem rolagem horizontal (scrollWidth 390 e 390). | [OFW-16-ficha-celular.jpg](evidencias/OFW-16-ficha-celular.jpg) · [OFW-16-formulario-celular.jpg](evidencias/OFW-16-formulario-celular.jpg) |

## Casos reprovados

Nenhum caso reprovado na rodada final.

## Ajustes feitos durante a execução

- O erro "montagem não cabe na folha" continuava na tela depois de corrigir a montagem. Agora some ao editar montagem ou formato.
- Os seletores "Canal de venda" e "Tipo de produção" ganharam rótulo acessível próprio (o texto de ajuda entrava no nome do campo).

## Regressão

Na mesma build, o roteiro da OP Offset (`tests/op-offset.e2e.cjs`, 42 casos) e as suítes anteriores de loja, financeiro, contabilidade e RH foram executados novamente, sem falhas. Os pedidos 585, 586 e 587 agora nascem de orçamentos Offset aprovados no WhatsApp.

## Como reexecutar

```bash
npm run build && npx vite preview --port 4173 &
node tests/offset-whatsapp.e2e.cjs docs/testes-offset-whatsapp/evidencias
node tests/offset-report.cjs docs/testes-offset-whatsapp
```

## Limites

- O "servidor" é simulado no navegador: a recusa do checkout e o cálculo do orçamento rodam no mesmo código que a interface. Em produção, as mesmas regras ficam na API.
- O envio pelo WhatsApp é simulado: as mensagens entram na conversa local. A integração real exige templates aprovados pela Meta para mensagens fora da janela de 24 horas.
- A demo abre o backoffice já logado por conveniência. O teste de acesso do cliente (OFW-09) usa um navegador separado, sem sessão.
