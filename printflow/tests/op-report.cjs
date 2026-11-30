/** Gera o relatório Markdown do roteiro da OP offset a partir de resultados.json. */
const fs = require('fs');
const path = require('path');
const dir = process.argv[2] || 'docs/testes-op-offset';
const data = JSON.parse(fs.readFileSync(path.join(dir, 'evidencias', 'resultados.json'), 'utf8'));
const r = data.results;
const count = (x) => r.filter((t) => t.result === x).length;
const sev = { 'OP-001': 'Alta', 'OP-002': 'Crítica', 'OP-004': 'Crítica', 'OP-019': 'Crítica', 'OP-027': 'Crítica', 'OP-029': 'Crítica', 'OP-035': 'Crítica', 'OP-041': 'Crítica' };
const sections = [
  ['4. Testes funcionais', ['OP-001', 'OP-002', 'OP-003', 'OP-004', 'OP-005', 'OP-006', 'OP-007', 'OP-008', 'OP-009', 'OP-010']],
  ['5. Fluxo produtivo', ['OP-011', 'OP-012', 'OP-013', 'OP-014', 'OP-015', 'OP-016', 'OP-017', 'OP-018']],
  ['6. Impressão e documento', ['OP-019', 'OP-020', 'OP-021']],
  ['7. Integração com pedido, arte e financeiro', ['OP-022', 'OP-023', 'OP-024', 'OP-025', 'OP-026']],
  ['8. Segurança, permissões e auditoria', ['OP-027', 'OP-028', 'OP-029']],
  ['9. Exceções', ['OP-030', 'OP-031', 'OP-032', 'OP-033', 'OP-034', 'OP-035']],
  ['10. Contabilidade e RH', ['OP-036', 'OP-037', 'OP-038']],
  ['11. Desempenho e usabilidade', ['OP-039', 'OP-040', 'OP-041']],
  ['12. Regressão completa', ['REG-12']],
];
const ev = (t) => t.evidence.map((e) => `[${e}](evidencias/${e})`).join(' · ') || '—';
let md = `# Resultado dos testes — OP Offset (MVP 1.0)

**Sistema:** PrintFlow · **Módulo:** Ordem de Produção Offset · **Roteiro:** \`roteiro-testes-op-offset-mvp.md\`
**Execução:** ${new Date(data.executedAt).toLocaleString('pt-BR')} · ambiente de demonstração (dados no LocalStorage do navegador, recriados no início) · execução automatizada pela interface com Playwright (\`tests/op-offset.e2e.cjs\`)

## Resumo

| Aprovado | Reprovado | Bloqueado | Não aplicável | Total |
|---|---|---|---|---|
| ${count('Aprovado')} | ${count('Reprovado')} | ${count('Bloqueado')} | ${count('Não aplicável')} | ${r.length} |

Erros de JavaScript na página durante a execução: **${data.pageErrors.length}**.

### Massa de teste (seção 2.1)

Cliente **Cartagel Indústria e Comércio Ltda.**, pedido **PV-000587**, **Cartela Blister Rodel 7 mm Export**, 10.000 un, **Triplex 320 g/m²**, folha 38,50 x 37,67 cm, produto 5,5 x 16,5 cm, **3 x 3 cores**, **Roland 200**, montagem 12 → **tiragem 834 folhas** e **6 chapas**, corte e vinco, prazo **10/12/2026**, arte \`cartela-blister-revisao-g.pdf\`. Os dados são fictícios.

### Perfis usados

Administrador (Helena Prado), Atendimento (Mariana Lopes), Produção (Diego Ramos), Financeiro (Paula Nogueira), Contabilidade (Rodrigo Assunção) e Recursos Humanos (Sônia Ribeiro, como perfil sem permissão). Senha de demonstração: \`demo\`.

### Pré-condições (2.3)

Produto offset, cliente, pedido aprovado, regras de preço, máquina, material, usuários e arquivo de arte estão na carga inicial. A demo roda isolada em cada navegador (LocalStorage), o que separa teste de produção. O backup fica em *Configurações → Exportar backup* (JSON) e foi recomendado antes dos testes destrutivos.

`;
for (const [title, ids] of sections) {
  md += `\n## ${title}\n\n| Caso | Descrição | Perfil | Resultado | Observado | Evidências |\n|---|---|---|---|---|---|\n`;
  for (const id of ids) {
    const t = r.find((x) => x.id === id);
    if (!t) continue;
    const icon = t.result === 'Aprovado' ? '✅' : t.result === 'Reprovado' ? '❌' : t.result === 'Bloqueado' ? '⛔' : '➖';
    md += `| ${t.id} | ${t.title} | ${t.role} | ${icon} ${t.result} | ${t.observed.replace(/\|/g, '/').replace(/\n/g, ' ')} | ${ev(t)} |\n`;
  }
}
const failed = r.filter((t) => t.result === 'Reprovado');
md += `\n## Casos reprovados\n\n`;
md += failed.length
  ? failed.map((t) => `- **${t.id}** (${sev[t.id] ?? 'Alta'}) — ${t.at} — perfil ${t.role} — observado: ${t.observed} — evidência: ${ev(t)}`).join('\n')
  : 'Nenhum caso reprovado na rodada final.\n';
md += `
## Falhas encontradas e corrigidas durante a validação

| # | Severidade | Caso | Falha | Correção |
|---|---|---|---|---|
| 1 | Alta | OP-032 | OP sem acabamento no roteiro (folheto) não avançava de Impressão para Conferência: o sistema tratava "pular Acabamento" como transição inválida. | A etapa de Acabamento só é obrigatória quando a OP tem acabamento (\`src/lib/production.ts\`, \`prerequisite\`). |
| 2 | Média | OP-002/003/008 | Campos de medida (38,50 / 29,7 cm) eram numéricos e não aceitavam vírgula decimal. | Campos decimais com vírgula (\`inputMode="decimal"\`). |
| 3 | Média | OP-003 | Acessibilidade: o \`<label>\` do campo virava o nome acessível do primeiro botão de acabamento (leitores de tela liam "Acabamento" em vez de "Corte e vinco"). | \`Field\` com modo de grupo (\`role="group"\`) para conjuntos de botões. |
| 4 | Baixa | OP-003 | A mensagem de erro da arte continuava na tela depois que o campo era corrigido. | Erro de cada campo é limpo ao editar. |

Ajustes do próprio roteiro automatizado (não eram defeitos do sistema): leitura do QR Code por decodificação real (jsQR) em vez de comparar imagens geradas por renderizadores diferentes, e uso da mesma sessão do navegador para o teste no celular.

## Como reexecutar

\`\`\`bash
cd printflow
npm install
npm run build && npx vite preview --port 4173 &
node tests/op-offset.e2e.cjs docs/testes-op-offset/evidencias
node tests/op-report.cjs docs/testes-op-offset
\`\`\`

A falha de salvamento (OP-035) é simulada com \`window.__printflowFailNext = true\` no console do navegador: a próxima operação é descartada inteira e uma mensagem é exibida.

## Limites desta validação

- Ambiente de demonstração sem backend: "servidor" significa a camada de regras do store (\`StoreContext.tsx\`), executada no navegador. Em produção, as mesmas regras e a idempotência devem rodar na API, dentro de transações do banco.
- O PDF é gerado pela impressão do navegador (\`OP-2026-0003-v1.pdf\` nas evidências). Um PDF gerado no servidor fica para a próxima fase.
- A leitura do QR Code foi feita decodificando a imagem gerada (jsQR), não com câmera de celular.
- Custos de máquina, chapas e acabamento são gerenciais (tabela em \`opConfig\`). Somente o material consumido gera lançamento contábil (D 5.1.01 · C 1.1.3.01), para não duplicar custos que já entram por folha e depreciação.
`;
fs.writeFileSync(path.join(dir, 'RESULTADO.md'), md);
console.log('RESULTADO.md gerado:', count('Aprovado'), '/', r.length);
