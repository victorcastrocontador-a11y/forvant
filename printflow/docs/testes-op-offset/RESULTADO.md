# Resultado dos testes — OP Offset (MVP 1.0)

**Sistema:** PrintFlow · **Módulo:** Ordem de Produção Offset · **Roteiro:** `roteiro-testes-op-offset-mvp.md`
**Execução:** 03/12/2026, 01:45:36 · ambiente de demonstração (dados no LocalStorage do navegador, recriados no início) · execução automatizada pela interface com Playwright (`tests/op-offset.e2e.cjs`)

## Resumo

| Aprovado | Reprovado | Bloqueado | Não aplicável | Total |
|---|---|---|---|---|
| 42 | 0 | 0 | 0 | 42 |

Erros de JavaScript na página durante a execução: **0**.

### Massa de teste (seção 2.1)

Cliente **Cartagel Indústria e Comércio Ltda.**, pedido **PV-000587**, **Cartela Blister Rodel 7 mm Export**, 10.000 un, **Triplex 320 g/m²**, folha 38,50 x 37,67 cm, produto 5,5 x 16,5 cm, **3 x 3 cores**, **Roland 200**, montagem 12 → **tiragem 834 folhas** e **6 chapas**, corte e vinco, prazo **10/12/2026**, arte `cartela-blister-revisao-g.pdf`. Os dados são fictícios.

### Perfis usados

Administrador (Helena Prado), Atendimento (Mariana Lopes), Produção (Diego Ramos), Financeiro (Paula Nogueira), Contabilidade (Rodrigo Assunção) e Recursos Humanos (Sônia Ribeiro, como perfil sem permissão). Senha de demonstração: `demo`.

### Pré-condições (2.3)

Produto offset, cliente, pedido aprovado, regras de preço, máquina, material, usuários e arquivo de arte estão na carga inicial. A demo roda isolada em cada navegador (LocalStorage), o que separa teste de produção. O backup fica em *Configurações → Exportar backup* (JSON) e foi recomendado antes dos testes destrutivos.


## 4. Testes funcionais

| Caso | Descrição | Perfil | Resultado | Observado | Evidências |
|---|---|---|---|---|---|
| OP-001 | Criação de OP a partir de pedido aprovado | atendimento | ✅ Aprovado | OP-2026-0003 criada em "Rascunho" a partir do PV-000587 (Cartagel, 10.000 un, prazo 13/12/2026, Triplex 320, 3x3, montagem 12, tiragem 834, 6 chapas). Histórico: "OP criada a partir do pedido PV-000587 · orçamento ORC-OFF-2026-0003 rev. 1 · conversa WhatsApp" por Mariana Lopes (Atendimento). O pedido mostra a OP. | [OP-001-gerar-op.jpg](evidencias/OP-001-gerar-op.jpg) · [OP-001-pedido-vinculado.jpg](evidencias/OP-001-pedido-vinculado.jpg) |
| OP-002 | Número único e sequência da OP | atendimento | ✅ Aprovado | Sequência OP-2026-0003, OP-2026-0004, OP-2026-0005 sem repetição. Número manual OP-2026-0003 recusado: "O número OP-2026-0003 já está em uso. Deixe em branco para numeração automática.". A busca encontra cada OP pelo número. | [OP-002.jpg](evidencias/OP-002.jpg) |
| OP-003 | Validação dos campos obrigatórios | atendimento | ✅ Aprovado | Bloqueado com mensagem específica para: Quantidade, Prazo, Material, Formato, Cores, Tiragem, Arte, Acabamento, Setor, Pedido. Os demais campos permaneceram preenchidos. Acabamento só é exigido quando o produto tem acabamento configurado (a OP-2026-0004, de folheto, foi criada sem acabamento). Cliente, produto e gramatura vêm do pedido e do material: ficam vazios apenas sem pedido ou material, situações cobertas por "Pedido" e "Material". | [OP-003-validacao.jpg](evidencias/OP-003-validacao.jpg) |
| OP-004 | Geração de OP com arte pendente | admin | ✅ Aprovado | Sem arte a OP ficou em "Aguardando arte" com a justificativa registrada. A liberação comum foi bloqueada ("Transição bloqueada Transição inválida: "Aguardando arte" → "Liberada para produção". Etap…"). O Administrador liberou por exceção com motivo, e isso ficou no histórico e na auditoria. | [OP-004.jpg](evidencias/OP-004.jpg) |
| OP-005 | Arte aprovada e versionamento | producao | ✅ Aprovado | A revisão G foi aprovada por Diego Ramos (Produção). A H foi anexada, a OP voltou para "Arte recebida" com H pendente, e a G continua no histórico. Depois a H foi aprovada (OP em "Arte aprovada"). | [OP-005-revisoes.jpg](evidencias/OP-005-revisoes.jpg) |
| OP-006 | Edição dos dados técnicos | admin | ✅ Aprovado | O histórico registrou valor anterior e novo, com usuário: status: Arte recebida → Arte aprovada; grammage: 320 → 300; colorsFront: 3 → 4; sheets: 834 → 900; materialName: Triplex 320 g/m² → Triplex 300 g/m²; grammage: 320 → 300; plates: 6 → 7; spoilageSheets: 86 → 97. As chapas foram recalculadas e houve alertas de custo, prazo e material. Em seguida os valores do roteiro foram restaurados (tiragem 834). | [OP-006.jpg](evidencias/OP-006.jpg) |
| OP-007 | Bloqueio de alterações após liberação | producao | ✅ Aprovado | Com a OP liberada, a Produção não edita produto, cliente, material, formato, cores nem tiragem (campos desabilitados; produto e cliente não são editáveis). O Administrador sem motivo foi recusado ("Alteração não permitida Alteração controlada exige motivo."). Com motivo, a alteração foi aplicada e a OP voltou para "Arte aprovada" (revalidação). Ela foi liberada de novo depois (status atual: Liberada para produção). | [OP-007.jpg](evidencias/OP-007.jpg) |
| OP-008 | Validação de formato, cores e tiragem | atendimento | ✅ Aprovado | Valores rejeitados com explicação: fora dos limites da Roland 200 (mín / Cores da frente devem estar entre 1 e 4 para este produto / Tiragem deve ser um número inteiro de folhas maior que zero / Quantidade deve ser um número inteiro maior que zero / Quantidade deve ser um número inteiro maior que zero. A mesma validação roda antes da liberação (prerequisite "Liberada para produção"). | [OP-008.jpg](evidencias/OP-008.jpg) |
| OP-009 | Cálculo de folhas e chapas | atendimento | ✅ Aprovado | Montagem 12: 834 folhas + 86 de acerto (3% + 10 fl/chapa) = 920, 6 chapas. Montagem 10: tiragem recalculada para 1.000. O painel informa que é estimativa e que a confirmação vem do apontamento. 4 recálculo(s) registrados no histórico da OP-2026-0003 (OP-006). | [OP-009.jpg](evidencias/OP-009.jpg) |
| OP-010 | Seleção de máquina e setor | admin | ✅ Aprovado | Liberação sem setor recusada ("Transição bloqueada Setor responsável é obrigatório. Informe a faca/molde do cor…"). Com o setor informado, liberou. A máquina é exigida no início da impressão (regra configurada), verificada em OP-013. | [OP-010.jpg](evidencias/OP-010.jpg) |

## 5. Fluxo produtivo

| Caso | Descrição | Perfil | Resultado | Observado | Evidências |
|---|---|---|---|---|---|
| OP-011 | Transição normal de status | — | ✅ Aprovado | A OP-2026-0003 percorreu as 13 etapas (Rascunho → … → Concluída), cada uma no histórico com usuário, data/hora e, quando houve, observação. Também houve os retornos esperados de revalidação e estorno. | — |
| OP-012 | Tentativa de transição inválida | admin | ✅ Aprovado | Da etapa "Arte aprovada": "Concluída", "Pronta" (expedição sem conferência) e "Impressão" foram bloqueadas, com as etapas pendentes listadas. A exceção sem justificativa foi recusada ("Exceção exige justificativa (mín. 10 caracteres)."). | [OP-012.jpg](evidencias/OP-012.jpg) |
| OP-013 | Apontamento de início de impressão | producao | ✅ Aprovado | Sem máquina, recusado ("Apontamento não salvo Informe a máquina."). Com Roland 200, operador Diego Ramos, data/hora e 834 folhas planejadas, a OP foi para "Em impressão". A máquina ficou no histórico (OP-010). | [OP-013.jpg](evidencias/OP-013.jpg) |
| OP-014 | Apontamento de produção concluída | producao | ✅ Aprovado | Produzido 820 folhas e perda 50 (registrada à parte, com motivo). O consumo de 870 folhas = produzido + perda, dentro do limite de planejado + acerto (834 + 128). Produção menor que o planejado fica sinalizada no histórico. | — |
| OP-015 | Registro de perda e refugo | producao | ✅ Aprovado | Primeiro salvamento bloqueado ("Informe o motivo da perda."). Com o motivo "Acerto de máquina", a perda de 50 foi registrada (50). Ela entra no custo realizado (OP-025). | [OP-015.jpg](evidencias/OP-015.jpg) |
| OP-016 | Acabamento | producao | ✅ Aprovado | Corte e vinco no roteiro. A faca é exigida (recusado sem ela: "Informe a faca/molde do corte e vinco."). Enviadas 820 folhas (9.840 un), responsável Larissa Teles, faca FACA-0587-12. A OP não avançou para conferência antes da conclusão ("Transição bloqueada Conclua a etapa de acabamento antes da conferência"). Concluído com 9.800 un e perda de 40. | [OP-016.jpg](evidencias/OP-016.jpg) |
| OP-017 | Conferência final | producao | ✅ Aprovado | Conferência por Diego Ramos (Produção) com 9.800 aprovadas e 40 refugadas. A falta de 200 un frente ao pedido ficou destacada e exigiu motivo. A OP aguarda a aprovação da divergência (OP-031) antes de ficar pronta. | [OP-017.jpg](evidencias/OP-017.jpg) |
| OP-018 | Conclusão e destino | producao | ✅ Aprovado | OP concluída com entrega no "CD Cartagel — Diadema/SP". O pedido PV-000587 foi para "Enviado", e o cliente vê esse status na área "Meus pedidos". A conclusão ficou no histórico. | [OP-018-cliente.jpg](evidencias/OP-018-cliente.jpg) |

## 6. Impressão e documento

| Caso | Descrição | Perfil | Resultado | Observado | Evidências |
|---|---|---|---|---|---|
| OP-019 | Geração do PDF da OP | producao | ✅ Aprovado | Documento v1 com os 17 campos exigidos, sem campos cortados. O PDF foi gerado pela impressão do navegador (A4). | [OP-019-documento.jpg](evidencias/OP-019-documento.jpg) · [OP-2026-0003-v1.pdf](evidencias/OP-2026-0003-v1.pdf) |
| OP-020 | QR Code ou código da OP | — | ✅ Aprovado | O QR Code codifica /admin/ops/op7xbv4651os. Lendo sem sessão, o sistema redireciona para o login e não mostra dados da OP. Após o login (Produção), a OP abre com o status atualizado (Pré-impressão). | [OP-020-sem-login.jpg](evidencias/OP-020-sem-login.jpg) · [OP-020-apos-login.jpg](evidencias/OP-020-apos-login.jpg) |
| OP-021 | Reimpressão da OP | producao | ✅ Aprovado | Observação técnica alterada pela Produção e documento v2 gerado com motivo (sem motivo foi recusado). A v1 foi preservada e aparece como "SUBSTITUÍDA"; a v2 é a "VIGENTE". Diferença destacada: Observações. Data e usuário de cada versão registrados. | [OP-021-v2.jpg](evidencias/OP-021-v2.jpg) · [OP-021-v1-substituida.jpg](evidencias/OP-021-v1-substituida.jpg) |

## 7. Integração com pedido, arte e financeiro

| Caso | Descrição | Perfil | Resultado | Observado | Evidências |
|---|---|---|---|---|---|
| OP-022 | Vínculo bidirecional com pedido | admin | ✅ Aprovado | O pedido mostra a OP-2026-0003 e o avanço da produção (Enviado). A OP mostra os itens e o valor do pedido (R$ 3.780,00) junto com a especificação técnica (834 folhas, 6 chapas). | [OP-022.jpg](evidencias/OP-022.jpg) |
| OP-023 | Pedido cancelado com OP em rascunho | admin | ✅ Aprovado | Sem motivo, recusado ("O pedido tem OP vinculada (OP-2026-0005). Informe o motivo do cancelamento."). Com motivo, o pedido foi cancelado e a OP-2026-0005 passou a "Cancelada" com o motivo. Histórico, revisões de arte e registros foram mantidos. | [OP-023.jpg](evidencias/OP-023.jpg) |
| OP-024 | Pedido cancelado com OP em produção | producao | ✅ Aprovado | O alerta de produção iniciada apareceu ("A produção já começou: exige autorização do Administrador e os custos incorridos serão registrados"). O Atendimento foi recusado ("Produção já iniciada (OP-2026-0004: Impressão). O cancelamento exige autorização do Administrador."). O Administrador cancelou com motivo, e foi registrado o custo incorrido de R$ 304,00 (chapas). A OP não foi cancelada sem aviso. | [OP-024.jpg](evidencias/OP-024.jpg) |
| OP-025 | Custo da produção | financeiro | ✅ Aprovado | A aba Custos mostra planejado R$ 1.572,93 e realizado R$ 1.400,90: material consumido (inclui a perda e o retrabalho), chapas, máquina e acabamento, mais a margem gerencial sobre o valor vendido. O valor vendido continua R$ 3.780,00, e o Financeiro consulta sem editar a especificação. | [OP-025.jpg](evidencias/OP-025.jpg) |
| OP-026 | Atualização do estoque | financeiro | ✅ Aprovado | 4 movimentações referenciando a OP-2026-0003 (consumo 870, estorno +870, consumo 870, perda de retrabalho 30). Estoque de Triplex 320: 600 folhas. Valor físico conciliado com a conta 1.1.3.01. O alerta de estoque insuficiente antes da liberação está em OP-033. | [OP-026.jpg](evidencias/OP-026.jpg) |

## 8. Segurança, permissões e auditoria

| Caso | Descrição | Perfil | Resultado | Observado | Evidências |
|---|---|---|---|---|---|
| OP-027 | Permissão por perfil | — | ✅ Aprovado | Atendimento: cria OP sim, vê custos não · Produção: vê custos não, vê valor do pedido não · Financeiro: vê custos sim, edita parâmetros não · Contábil: consulta lançamentos sim · Administrador: acesso completo. | — |
| OP-028 | Auditoria de alterações (estorno de apontamento) | producao | ✅ Aprovado | O histórico traz campo, valor anterior, valor novo, usuário e data/hora. Exemplos: quantity 1000→1200; dueDate 2026-12-04→2026-12-15; sheets 25→30; machineId —→Heidelberg GTO 52; arte Pendente→Reprovada. A arte A foi reprovada com motivo e a B aprovada. O apontamento de impressão da OP-2026-0003 foi estornado com motivo (870 folhas devolvidas ao estoque) e refeito. A auditoria geral tem 33 registros do módulo OP. | [OP-028.jpg](evidencias/OP-028.jpg) |
| OP-029 | Sessão e acesso direto | — | ✅ Aprovado | Sem login: redireciona para a tela de entrada sem expor dados (OP-020). Perfil Recursos Humanos: "Acesso restrito". Produção: acessa conforme o perfil. | [OP-029-sem-permissao.jpg](evidencias/OP-029-sem-permissao.jpg) |

## 9. Exceções

| Caso | Descrição | Perfil | Resultado | Observado | Evidências |
|---|---|---|---|---|---|
| OP-030 | Prazo vencido | admin | ✅ Aprovado | A OP-2026-0002, com prazo vencido, aparece como "ATRASADA" na OP e na lista, e o dashboard conta 1 atrasada. A justificativa ficou no histórico. Alterar o prazo após a liberação exigiu Administrador e motivo. | [OP-030-dashboard.jpg](evidencias/OP-030-dashboard.jpg) |
| OP-031 | Quantidade final menor que a solicitada | admin | ✅ Aprovado | Divergência sinalizada, com motivo exigido e aprovação pelo Administrador (Helena Prado (Administrador)). Só então a OP ficou "Pronta". O pedido não foi concluído sem aprovação. | [OP-031.jpg](evidencias/OP-031.jpg) |
| OP-032 | Quantidade final maior que a solicitada | producao | ✅ Aprovado | Conferência com 5.040 un aprovadas para um pedido de 5.000: excedente de 40 sinalizado, classificação exigida ("Excedente de 40 un: classifique como sobra, estoque ou produção adicional.") e registrada como "Estoque". A quantidade do pedido continua 5.000. Feito no celular. | [OP-040-apontamento-celular.jpg](evidencias/OP-040-apontamento-celular.jpg) |
| OP-033 | Falta de material | admin | ✅ Aprovado | Liberação recusada: "Estoque insuficiente de Triplex 300 g/m²: 400 folhas disponíveis, 2615 necessárias (tiragem + acerto).". A OP foi bloqueada com motivo, que aparece em destaque para a Produção e no painel da lista. O prazo continua 04/12/2026 . Alterar o prazo após a liberação exige o Administrador. | [OP-033.jpg](evidencias/OP-033.jpg) |
| OP-034 | Retrabalho ou reimpressão | producao | ✅ Aprovado | Ocorrência de retrabalho vinculada à OP-2026-0003, com motivo, nova tiragem de 30 folhas (baixa no estoque referenciando a OP) e 1 chapa refeita (custo de R$ 38,00). O apontamento anterior continua no histórico. | [OP-034.jpg](evidencias/OP-034.jpg) |
| OP-035 | Falha durante o salvamento | — | ✅ Aprovado | Com a falha simulada (window.__printflowFailNext), o sistema informou "Falha simulada durante o salvamento: a operação não foi gravada. Tente novamente." e nada foi gravado (5 OPs antes e depois). A nova tentativa criou exatamente 1 OP (OP-2026-0006), sem lançamento duplicado. Cada operação grava tudo ou nada. | — |

## 10. Contabilidade e RH

| Caso | Descrição | Perfil | Resultado | Observado | Evidências |
|---|---|---|---|---|---|
| OP-036 | Centro de custo da produção | contador | ✅ Aprovado | A OP-2026-0003 usa o centro de custo "Produção". Os 4 lançamentos de material (consumo, estorno, perda) trazem esse centro, e o filtro por centro de custo no diário os encontra. | [OP-036.jpg](evidencias/OP-036.jpg) |
| OP-037 | Integração com folha importada | admin | ✅ Aprovado | A OP mostra o custo de pessoal dos centros Produção e Acabamento da última folha contabilizada, com a origem (lote e escritório). As 5 importações de folha ficaram inalteradas. | — |
| OP-038 | Vínculo com DRE | contador | ✅ Aprovado | A receita do pedido continua em 4.1.01 (R$ 3.780,00, lançamento nº 207, sem alteração). Os custos de material da OP estão em 5.1.01 (Materiais consumidos), parte dos custos da DRE. A margem gerencial por pedido está na aba Custos da OP, e a do período, na DRE. | [OP-038-dre.jpg](evidencias/OP-038-dre.jpg) |

## 11. Desempenho e usabilidade

| Caso | Descrição | Perfil | Resultado | Observado | Evidências |
|---|---|---|---|---|---|
| OP-039 | Lista com volume de OPs | admin | ✅ Aprovado | Com mais 200 OPs simuladas, a lista mostra 15 por página ("1–15 de 206"). A busca por número trouxe 1 resultado. Os filtros por máquina, status e prazo combinados funcionaram ("1–15 de 17"), e a exportação gerou CSV. Depois a massa foi removida. | [OP-039.jpg](evidencias/OP-039.jpg) · [OP-039-exportacao.csv](evidencias/OP-039-exportacao.csv) |
| OP-040 | Acesso em celular | — | ✅ Aprovado | Em 390 px: consulta da OP, abas, observações e registro de apontamento e conferência funcionaram (OP-032), sem rolagem horizontal (scrollWidth 390). | [OP-040-apontamento-celular.jpg](evidencias/OP-040-apontamento-celular.jpg) |
| OP-041 | Prevenção de clique duplicado | — | ✅ Aprovado | Clique duplo em "Gerar OP": 1 OP criada. Clique duplo em "Salvar apontamento": 1 apontamento e 1 baixa de estoque. Os botões mostram estado de processamento, e cada envio carrega uma chave de idempotência verificada no servidor simulado. | — |

## 12. Regressão completa

| Caso | Descrição | Perfil | Resultado | Observado | Evidências |
|---|---|---|---|---|---|
| REG-12 | Teste de regressão completo (seção 12) | — | ✅ Aprovado | Os 13 passos (criar pedido → gerar OP → arte → liberar → impressão → perda → acabamento → conferência → concluir → PDF → pedido → custos → auditoria) passaram na OP-2026-0003. Sem OP duplicada e com 222 lançamentos, nenhum desequilibrado. | — |

## Casos reprovados

Nenhum caso reprovado na rodada final.

## Falhas encontradas e corrigidas durante a validação

| # | Severidade | Caso | Falha | Correção |
|---|---|---|---|---|
| 1 | Alta | OP-032 | OP sem acabamento no roteiro (folheto) não avançava de Impressão para Conferência: o sistema tratava "pular Acabamento" como transição inválida. | A etapa de Acabamento só é obrigatória quando a OP tem acabamento (`src/lib/production.ts`, `prerequisite`). |
| 2 | Média | OP-002/003/008 | Campos de medida (38,50 / 29,7 cm) eram numéricos e não aceitavam vírgula decimal. | Campos decimais com vírgula (`inputMode="decimal"`). |
| 3 | Média | OP-003 | Acessibilidade: o `<label>` do campo virava o nome acessível do primeiro botão de acabamento (leitores de tela liam "Acabamento" em vez de "Corte e vinco"). | `Field` com modo de grupo (`role="group"`) para conjuntos de botões. |
| 4 | Baixa | OP-003 | A mensagem de erro da arte continuava na tela depois que o campo era corrigido. | Erro de cada campo é limpo ao editar. |

Ajustes do próprio roteiro automatizado (não eram defeitos do sistema): leitura do QR Code por decodificação real (jsQR) em vez de comparar imagens geradas por renderizadores diferentes, e uso da mesma sessão do navegador para o teste no celular.

## Como reexecutar

```bash
cd printflow
npm install
npm run build && npx vite preview --port 4173 &
node tests/op-offset.e2e.cjs docs/testes-op-offset/evidencias
node tests/op-report.cjs docs/testes-op-offset
```

A falha de salvamento (OP-035) é simulada com `window.__printflowFailNext = true` no console do navegador: a próxima operação é descartada inteira e uma mensagem é exibida.

## Limites desta validação

- Ambiente de demonstração sem backend: "servidor" significa a camada de regras do store (`StoreContext.tsx`), executada no navegador. Em produção, as mesmas regras e a idempotência devem rodar na API, dentro de transações do banco.
- O PDF é gerado pela impressão do navegador (`OP-2026-0003-v1.pdf` nas evidências). Um PDF gerado no servidor fica para a próxima fase.
- A leitura do QR Code foi feita decodificando a imagem gerada (jsQR), não com câmera de celular.
- Custos de máquina, chapas e acabamento são gerenciais (tabela em `opConfig`). Somente o material consumido gera lançamento contábil (D 5.1.01 · C 1.1.3.01), para não duplicar custos que já entram por folha e depreciação.
