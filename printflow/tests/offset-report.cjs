/** Gera o relatório Markdown do roteiro da seção 25 (Offset no atendimento WhatsApp) a partir de resultados.json. */
const fs = require('fs');
const path = require('path');
const dir = process.argv[2] || 'docs/testes-offset-whatsapp';
const data = JSON.parse(fs.readFileSync(path.join(dir, 'evidencias', 'resultados.json'), 'utf8'));
const r = data.results;
const count = (x) => r.filter((t) => t.result === x).length;
const criteria = {
  'OFW-01': 'Produtos Offset não aparecem no site público.',
  'OFW-02': 'Produtos Offset não aparecem no carrinho público.',
  'OFW-03': 'O atendente consegue iniciar o orçamento dentro de uma conversa do WhatsApp.',
  'OFW-04': 'O orçamento fica vinculado ao cliente e à conversa.',
  'OFW-05': 'O resumo pode ser enviado pelo WhatsApp.',
  'OFW-06': '(complementar) Revisão do orçamento e registro da aprovação do cliente.',
  'OFW-07': 'Um orçamento aprovado pode virar pedido.',
  'OFW-08': 'O pedido pode gerar uma OP Offset · A OP mantém vínculo com orçamento, pedido e conversa.',
  'OFW-09': 'A produção consegue atualizar a OP sem expor o backoffice ao cliente.',
  'OFW-10': 'O cliente recebe apenas as mensagens e status autorizados.',
  'OFW-11': 'O financeiro recebe o pedido e o valor final normalmente.',
  'OFW-12': 'A contabilidade recebe os lançamentos conforme as regras já definidas.',
};
const sections = [
  ['Critérios de aceite (25.7)', ['OFW-01', 'OFW-02', 'OFW-03', 'OFW-04', 'OFW-05', 'OFW-06', 'OFW-07', 'OFW-08', 'OFW-09', 'OFW-10', 'OFW-11', 'OFW-12']],
  ['Casos complementares', ['OFW-13', 'OFW-14', 'OFW-15', 'OFW-16']],
];
const ev = (t) => t.evidence.map((e) => `[${e}](evidencias/${e})`).join(' · ') || '—';
let md = `# Resultado dos testes — Offset restrito ao atendimento via WhatsApp

**Sistema:** PrintFlow · **Especificação:** seção 25 (\`especificacao-mvp-grafica-online.md\`)
**Execução:** ${new Date(data.executedAt).toLocaleString('pt-BR')} · ambiente de demonstração (dados no LocalStorage, recriados no início) · execução automatizada pela interface com Playwright (\`tests/offset-whatsapp.e2e.cjs\`)

## Resumo

| Aprovado | Reprovado | Total |
|---|---|---|
| ${count('Aprovado')} | ${count('Reprovado')} | ${r.length} |

Erros de JavaScript na página durante a execução: **${data.pageErrors.length}**.

### Massa de teste

Conversa com **Thiago Rezende** (contato sem cadastro), produto técnico **Cartela Blister Rodel 7 mm Export** (Triplex 320 g/m², folha 38,5 x 37,67 cm, produto 5,5 x 16,5 cm, 3 x 3 cores, montagem 12, Roland 200, corte e vinco). Revisão 1 com 5.000 un (tiragem 417); revisão 2 com 10.000 un (tiragem 834, 6 chapas). Os orçamentos ORC-OFF-0001 a 0003, que deram origem aos pedidos PV-000585, PV-000586 e PV-000587, vêm na carga inicial. Os dados são fictícios.

### Perfis usados

Administrador (Helena Prado), Atendimento (Mariana Lopes), **Orçamentista (Otávio Lins, perfil novo)**, Produção (Diego Ramos), Financeiro (Paula Nogueira), Contabilidade (Rodrigo Assunção) e visitante da loja sem sessão. Senha de demonstração: \`demo\`.

`;
for (const [title, ids] of sections) {
  md += `\n## ${title}\n\n| Caso | Critério / descrição | Perfil | Resultado | Observado | Evidências |\n|---|---|---|---|---|---|\n`;
  for (const id of ids) {
    const t = r.find((x) => x.id === id);
    if (!t) continue;
    const icon = t.result === 'Aprovado' ? '✅' : '❌';
    md += `| ${t.id} | ${criteria[id] ?? t.title} | ${t.role} | ${icon} ${t.result} | ${t.observed.replace(/\|/g, '/').replace(/\n/g, ' ')} | ${ev(t)} |\n`;
  }
}
const failed = r.filter((t) => t.result === 'Reprovado');
md += `\n## Casos reprovados\n\n`;
md += failed.length ? failed.map((t) => `- **${t.id}** — ${t.observed} — evidência: ${ev(t)}`).join('\n') + '\n' : 'Nenhum caso reprovado na rodada final.\n';
md += `
## Ajustes feitos durante a execução

- O erro "montagem não cabe na folha" continuava na tela depois de corrigir a montagem. Agora some ao editar montagem ou formato.
- Os seletores "Canal de venda" e "Tipo de produção" ganharam rótulo acessível próprio (o texto de ajuda entrava no nome do campo).

## Regressão

Na mesma build, o roteiro da OP Offset (\`tests/op-offset.e2e.cjs\`, 42 casos) e as suítes anteriores de loja, financeiro, contabilidade e RH foram executados novamente, sem falhas. Os pedidos 585, 586 e 587 agora nascem de orçamentos Offset aprovados no WhatsApp.

## Como reexecutar

\`\`\`bash
npm run build && npx vite preview --port 4173 &
node tests/offset-whatsapp.e2e.cjs docs/testes-offset-whatsapp/evidencias
node tests/offset-report.cjs docs/testes-offset-whatsapp
\`\`\`

## Limites

- O "servidor" é simulado no navegador: a recusa do checkout e o cálculo do orçamento rodam no mesmo código que a interface. Em produção, as mesmas regras ficam na API.
- O envio pelo WhatsApp é simulado: as mensagens entram na conversa local. A integração real exige templates aprovados pela Meta para mensagens fora da janela de 24 horas.
- A demo abre o backoffice já logado por conveniência. O teste de acesso do cliente (OFW-09) usa um navegador separado, sem sessão.
`;
fs.writeFileSync(path.join(dir, 'RESULTADO.md'), md);
console.log('RESULTADO.md gerado:', count('Aprovado'), '/', r.length);
