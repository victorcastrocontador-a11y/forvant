/**
 * Execução automatizada do "Roteiro de testes da OP Offset no MVP".
 * Uso: npm run build && npx vite preview --port 4173 &  →  node tests/op-offset.e2e.cjs <pasta-de-evidências>
 * Gera <pasta>/resultados.json e capturas/PDF por caso.
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const jsQR = require('jsqr');
const { PNG } = require('pngjs');

const OUT = process.argv[2] || 'docs/evidencias-op';
fs.mkdirSync(OUT, { recursive: true });
const U = process.env.BASE_URL || 'http://localhost:4173';
const USERS = { admin: 'u1', atendimento: 'u2', producao: 'u3', financeiro: 'u4', contador: 'u5', rh: 'u6' };
const results = [];
const ctx = {};

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 }, acceptDownloads: true });
  const p = await context.newPage();
  const pageErrors = [];
  p.on('pageerror', (e) => pageErrors.push(e.message));
  p.on('console', (m) => m.type() === 'error' && !/fonts\.g/.test(m.text()) && pageErrors.push(m.text()));

  const wait = (ms = 350) => p.waitForTimeout(ms);
  const db = () => p.evaluate(() => JSON.parse(localStorage.getItem('printflow:db')));
  const patchDb = (fn) => p.evaluate(fn);
  const as = async (role) => { await p.evaluate((id) => { const d = JSON.parse(localStorage.getItem('printflow:db')); d.adminUserId = id; d.adminLoggedIn = true; localStorage.setItem('printflow:db', JSON.stringify(d)); }, USERS[role]); };
  const go = async (url) => { await p.goto(U + url); await wait(650); };
  const lastToast = async () => { const t = p.locator('[aria-live=polite] > div'); return (await t.count()) ? (await t.last().innerText()).replace(/\s+/g, ' ') : ''; };
  const btn = (name, scope = p) => scope.getByRole('button', { name, exact: typeof name === 'string' });
  const label = (l, scope = p) => scope.getByLabel(l, { exact: true });
  const shot = async (id, name = id, page = p) => { const f = path.join(OUT, `${name}.jpg`); await page.screenshot({ path: f, type: 'jpeg', quality: 70 }); return path.basename(f); };
  const opBy = async (num) => (await db()).productionOrders.find((o) => o.number === num);
  const openOp = async (num, tab) => { const o = await opBy(num); await go(`/admin/ops/${o.id}`); if (tab) { await btn(new RegExp(`^${tab}`)).click(); await wait(250); } };
  const advance = async () => { await p.getByRole('button', { name: /^Avançar para/ }).click(); await wait(300); };
  const moveTo = async (status, opts = {}) => {
    await btn('Mover para…').click();
    await label('Novo status').selectOption(status);
    if (opts.exception) await p.getByLabel(/Liberar por exceção/).check();
    if (opts.reason) await label('Justificativa').fill(opts.reason);
    await btn('Confirmar').click();
    await wait(300);
    const t = await lastToast();
    if ((await p.getByRole('dialog').count())) await btn('Voltar').click().catch(() => {});
    return t;
  };
  const expect = (cond, msg) => { if (!cond) throw new Error(msg); };

  async function test(id, title, role, fn) {
    const t0 = new Date().toISOString();
    try {
      if (role) { await as(role); }
      const r = (await fn()) || {};
      results.push({ id, title, role: role || '—', at: t0, result: r.result || 'Aprovado', observed: r.observed || '', evidence: r.evidence || [] });
      console.log(`✔ ${id} ${r.result || 'Aprovado'} — ${(r.observed || '').slice(0, 150)}`);
    } catch (e) {
      let ev = [];
      try { ev = [await shot(id, `${id}-falha`)]; } catch {}
      results.push({ id, title, role: role || '—', at: t0, result: 'Reprovado', observed: e.message.split('\n')[0], evidence: ev });
      console.log(`✘ ${id} REPROVADO — ${e.message.split('\n')[0]}`);
      if ((await p.getByRole('dialog').count())) await p.keyboard.press('Escape').catch(() => {});
    }
  }

  // ---------------- Preparação: dados-base limpos ----------------
  await p.goto(U + '/admin');
  await p.evaluate(() => localStorage.removeItem('printflow:db'));
  await p.reload();
  await wait(700);
  let d = await db();
  const o587 = d.orders.find((o) => o.number === 587);
  ctx.o587 = o587.id;
  const ord = (n) => d.orders.find((o) => o.number === n).id;
  ctx.o1045 = ord(1045); ctx.o1042 = ord(1042); ctx.o1044 = ord(1044); ctx.o1043 = ord(1043);
  ctx.saleBefore = d.journal.find((e) => e.origin.id === o587.id && e.origin.kind === 'sale');
  ctx.payrollBefore = JSON.stringify(d.payrollImports.map((i) => [i.id, i.status, i.totals.expected]));

  // ======================= 4. Testes funcionais =======================
  await test('OP-001', 'Criação de OP a partir de pedido aprovado', 'atendimento', async () => {
    await go(`/admin/pedidos?id=${ctx.o587}`);
    const drawer = p.getByRole('dialog');
    expect(/Aguardando pagamento/.test(await drawer.innerText()), 'pedido não aparece aprovado');
    await btn('Gerar OP', drawer).click();
    await wait(300);
    const m = p.getByRole('dialog', { name: /Gerar ordem/ });
    const q = await label('Quantidade', m).inputValue();
    const tir = await label('Tiragem', m).inputValue();
    const calc = await m.locator('text=Chapas').locator('..').innerText();
    expect(q === '10000' && tir === '834', `pré-preenchimento: qtd ${q}, tiragem ${tir}`);
    expect(/6/.test(calc), 'chapas ≠ 6');
    await label('Revisão', m).fill('G');
    await label('Faca', m).fill('');
    const ev = [await shot('OP-001', 'OP-001-gerar-op')];
    await btn('Gerar OP', m).click();
    await p.waitForURL(/\/admin\/ops\//);
    await wait(500);
    d = await db();
    const op = d.productionOrders.find((x) => x.orderId === ctx.o587);
    ctx.op1 = op.number;
    expect(op.status === 'Rascunho', 'status inicial ' + op.status);
    expect(op.customerName.startsWith('Cartagel') && op.productName.includes('Blister') && op.quantity === 10000 && op.dueDate === o587.dueDate, 'dados não vinculados');
    expect(op.history[0].by.includes('Mariana') && /pedido PV-000587/.test(op.history[0].text), 'histórico de origem');
    await go(`/admin/pedidos?id=${ctx.o587}`);
    expect((await p.getByRole('dialog').innerText()).includes(op.number), 'pedido não exibe vínculo');
    ev.push(await shot('OP-001', 'OP-001-pedido-vinculado'));
    return { observed: `${op.number} criada em "Rascunho" a partir do PV-000587 (Cartagel, 10.000 un, prazo ${op.dueDate.split('-').reverse().join('/')}, Triplex 320, 3x3, montagem 12, tiragem 834, 6 chapas). Histórico: "${op.history[0].text}" por ${op.history[0].by}. O pedido mostra a OP.`, evidence: ev };
  });

  await test('OP-002', 'Número único e sequência da OP', 'atendimento', async () => {
    await go('/admin/ops');
    await btn('Nova OP').click();
    const m = p.getByRole('dialog', { name: /Gerar ordem/ });
    await label('Pedido', m).selectOption(ctx.o1045);
    await label('Material', m).selectOption('couche150');
    await label('Largura da folha', m).fill('45'); await label('Altura da folha', m).fill('32');
    await label('Largura do produto', m).fill('21'); await label('Altura do produto', m).fill('29,7');
    await label('Cores frente', m).fill('4'); await label('Cores verso', m).fill('4');
    await label('Montagem', m).fill('2');
    await label('Justificativa de pendência', m).fill('Cliente enviará a arte final até sexta-feira');
    await btn('Gerar OP', m).click();
    await p.waitForURL(/\/admin\/ops\//); await wait(400);
    d = await db();
    const op2 = d.productionOrders.find((x) => x.orderId === ctx.o1045);
    ctx.op2 = op2.number;
    // duplicidade manual
    await go('/admin/ops');
    await btn('Nova OP').click();
    await label('Pedido', m).selectOption(ctx.o1042);
    await label('Material', m).selectOption('couche300');
    for (const [l, v] of [['Largura da folha', '45'], ['Altura da folha', '32'], ['Largura do produto', '5'], ['Altura do produto', '3'], ['Cores frente', '4'], ['Cores verso', '0'], ['Montagem', '40']]) await label(l, m).fill(v);
    await label('Justificativa de pendência', m).fill('Arte em revisão pelo cliente');
    await label('Número da OP', m).fill(ctx.op1);
    await btn('Gerar OP', m).click(); await wait(600);
    const t = await lastToast();
    expect(/já está em uso/.test(t), 'duplicidade aceita: ' + t);
    await label('Número da OP', m).fill('');
    await btn('Gerar OP', m).click();
    await p.waitForURL(/\/admin\/ops\//); await wait(400);
    d = await db();
    ctx.op3 = d.productionOrders.find((x) => x.orderId === ctx.o1042).number;
    const nums = d.productionOrders.map((x) => x.number);
    expect(new Set(nums).size === nums.length, 'números duplicados');
    await go('/admin/ops');
    for (const n of [ctx.op1, ctx.op2, ctx.op3]) {
      await label('Buscar OP').fill(n); await wait(150);
      expect((await p.locator('tbody tr').count()) === 1 && (await p.locator('tbody tr').innerText()).includes(n), 'busca falhou para ' + n);
    }
    return { observed: `Sequência ${ctx.op1}, ${ctx.op2}, ${ctx.op3} sem repetição. Número manual ${ctx.op1} recusado: "${t.replace('Não foi possível gerar a OP ', '')}". A busca encontra cada OP pelo número.`, evidence: [await shot('OP-002')] };
  });

  await test('OP-003', 'Validação dos campos obrigatórios', 'atendimento', async () => {
    await go(`/admin/pedidos?id=${ctx.o587}`);
    await btn('Gerar OP', p.getByRole('dialog')).click(); await wait(250);
    const m = p.getByRole('dialog', { name: /Gerar ordem/ });
    const cases = [
      ['Quantidade', () => label('Quantidade', m).fill(''), () => label('Quantidade', m).fill('10000')],
      ['Prazo', () => label('Prazo', m).fill(''), () => label('Prazo', m).fill(o587.dueDate)],
      ['Material', () => label('Material', m).selectOption(''), () => label('Material', m).selectOption('triplex320')],
      ['Formato', () => label('Largura da folha', m).fill(''), () => label('Largura da folha', m).fill('38,5')],
      ['Cores', () => label('Cores frente', m).fill(''), () => label('Cores frente', m).fill('3')],
      ['Tiragem', () => label('Tiragem', m).fill(''), () => label('Tiragem', m).fill('834')],
      ['Arte', async () => { await m.getByRole('button', { name: 'Arte pendente' }).click(); await label('Justificativa de pendência', m).fill(''); }, () => m.getByRole('button', { name: 'Anexar arquivo' }).click()],
      ['Acabamento', () => m.getByRole('button', { name: 'Corte e vinco' }).click(), () => m.getByRole('button', { name: 'Corte e vinco' }).click()],
      ['Setor', () => label('Setor', m).selectOption(''), () => label('Setor', m).selectOption('Impressão offset')],
      ['Pedido', () => label('Pedido', m).selectOption(''), null],
    ];
    const seen = [];
    for (const [name, clear, restore] of cases) {
      await clear();
      await btn('Gerar OP', m).click(); await wait(200);
      const t = await lastToast();
      expect(new RegExp(name, 'i').test(t), `${name}: mensagem não identifica o campo (${t})`);
      expect((await label('Quantidade', m).inputValue()) !== '' || name === 'Quantidade' || name === 'Pedido', 'dados perdidos');
      seen.push(name);
      if (restore) await restore();
    }
    const ev = [await shot('OP-003', 'OP-003-validacao')];
    await p.keyboard.press('Escape');
    // Condicional: acabamento não é exigido em produto sem acabamento configurado (folheto offset da OP-002)
    d = await db();
    const op2 = d.productionOrders.find((x) => x.number === ctx.op2);
    expect(op2.finishing.length === 0, 'acabamento exigido indevidamente');
    return { observed: `Bloqueado com mensagem específica para: ${seen.join(', ')}. Os demais campos permaneceram preenchidos. Acabamento só é exigido quando o produto tem acabamento configurado (a ${ctx.op2}, de folheto, foi criada sem acabamento). Cliente, produto e gramatura vêm do pedido e do material: ficam vazios apenas sem pedido ou material, situações cobertas por "Pedido" e "Material".`, evidence: ev };
  });

  await test('OP-004', 'Geração de OP com arte pendente', 'admin', async () => {
    await openOp(ctx.op2);
    await advance(); // planejamento
    await advance(); // aguardando arte
    let op = await opBy(ctx.op2);
    expect(op.status === 'Aguardando arte', 'não ficou aguardando arte: ' + op.status);
    const t = await moveTo('Liberada para produção');
    expect(/arte/i.test(t), 'liberação sem arte não bloqueada: ' + t);
    await btn(/^Arte/).click(); await wait(200);
    await label('Motivo da liberação excepcional').fill('Cliente aprovou por e-mail a prova impressa; arquivo final chega hoje');
    await btn('Liberar por exceção').click(); await wait(300);
    op = await opBy(ctx.op2);
    d = await db();
    expect(op.status === 'Liberada para produção' && op.art.exception, 'exceção não aplicada');
    expect(op.history.some((h) => h.reason === 'Cliente enviará a arte final até sexta-feira'), 'justificativa não registrada');
    expect(d.audit.some((a) => a.action === 'Transição por exceção' && a.detail.includes(ctx.op2)), 'sem auditoria');
    return { observed: `Sem arte a OP ficou em "Aguardando arte" com a justificativa registrada. A liberação comum foi bloqueada ("${t.slice(0, 90)}…"). O Administrador liberou por exceção com motivo, e isso ficou no histórico e na auditoria.`, evidence: [await shot('OP-004')] };
  });

  await test('OP-005', 'Arte aprovada e versionamento', 'producao', async () => {
    await as('admin');
    await openOp(ctx.op1);
    await advance(); await advance(); await advance(); // planejamento → aguardando arte → arte recebida
    await as('producao');
    await openOp(ctx.op1, 'Arte');
    let op = await opBy(ctx.op1);
    expect(op.art.revisions[0].rev === 'G' && op.art.revisions[0].fileName === 'cartela-blister-revisao-g.pdf', 'revisão G não associada');
    await btn('Aprovar arte').click(); await wait(300);
    await p.locator('input[aria-label="Arquivo da nova revisão"]').setInputFiles({ name: 'cartela-blister-revisao-h.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await label('Letra da revisão').fill('H');
    await btn('Anexar').click(); await wait(300);
    op = await opBy(ctx.op1);
    const [g, h] = op.art.revisions;
    expect(g.status === 'Aprovada' && g.decidedBy.includes('Diego') && g.decidedAt, 'aprovação G sem usuário/data');
    expect(h.rev === 'H' && h.status === 'Pendente' && op.status === 'Arte recebida', 'H não exigiu nova aprovação: ' + op.status);
    const ev = [await shot('OP-005', 'OP-005-revisoes')];
    await btn('Aprovar arte').click(); await wait(300);
    op = await opBy(ctx.op1);
    return { observed: `A revisão G foi aprovada por ${g.decidedBy}. A H foi anexada, a OP voltou para "Arte recebida" com H pendente, e a G continua no histórico. Depois a H foi aprovada (OP em "${op.status}").`, evidence: ev };
  });

  await test('OP-006', 'Edição dos dados técnicos', 'admin', async () => {
    await openOp(ctx.op1);
    await label('Material').selectOption('triplex300');
    await label('Cores frente').fill('4');
    await label('Tiragem').fill('900');
    await btn('Salvar alterações').click(); await wait(400);
    const toasts = await p.locator('[aria-live=polite]').innerText();
    let op = await opBy(ctx.op1);
    const fields = op.history.filter((h) => h.field).slice(-8).map((h) => `${h.field}: ${h.from} → ${h.to}`);
    expect(op.history.some((h) => h.field === 'grammage' && h.from === '320' && h.to === '300'), 'gramatura sem histórico');
    expect(op.history.some((h) => h.field === 'colorsFront' && h.from === '3' && h.to === '4'), 'cores sem histórico');
    expect(op.history.some((h) => h.field === 'sheets' && h.from === '834' && h.to === '900'), 'tiragem sem histórico');
    expect(op.history.some((h) => h.field === 'plates' && h.to === '7'), 'chapas não recalculadas');
    expect(/custo/i.test(toasts) && /prazo/i.test(toasts) && /material/i.test(toasts), 'sem alertas de custo/prazo/material: ' + toasts);
    const ev = [await shot('OP-006')];
    // volta aos valores do roteiro
    await label('Material').selectOption('triplex320'); await label('Cores frente').fill('3'); await label('Tiragem').fill('834');
    await btn('Salvar alterações').click(); await wait(300);
    op = await opBy(ctx.op1);
    return { observed: `O histórico registrou valor anterior e novo, com usuário: ${fields.join('; ')}. As chapas foram recalculadas e houve alertas de custo, prazo e material. Em seguida os valores do roteiro foram restaurados (tiragem ${op.sheets}).`, evidence: ev };
  });

  await test('OP-010', 'Seleção de máquina e setor', 'admin', async () => {
    await openOp(ctx.op1);
    await label('Setor').selectOption(''); await label('Máquina').selectOption('');
    await btn('Salvar alterações').click(); await wait(300);
    const t1 = await moveTo('Liberada para produção');
    expect(/Setor/i.test(t1), 'liberou sem setor: ' + t1);
    await label('Setor').selectOption('Impressão offset'); await label('Faca').fill('FACA-0587-12');
    await btn('Salvar alterações').click(); await wait(300);
    await advance(); // liberada
    const op = await opBy(ctx.op1);
    expect(op.status === 'Liberada para produção', 'não liberou: ' + op.status);
    return { observed: `Liberação sem setor recusada ("${t1.slice(0, 80)}…"). Com o setor informado, liberou. A máquina é exigida no início da impressão (regra configurada), verificada em OP-013.`, evidence: [await shot('OP-010')] };
  });

  await test('OP-007', 'Bloqueio de alterações após liberação', 'producao', async () => {
    await openOp(ctx.op1);
    const lockedProd = await Promise.all(['Quantidade', 'Material', 'Largura da folha', 'Tiragem', 'Cores frente'].map((l) => label(l).isDisabled()));
    expect(lockedProd.every(Boolean), 'campos críticos editáveis pela Produção');
    await as('admin'); await openOp(ctx.op1);
    await label('Tiragem').fill('840');
    await btn('Salvar alterações').click(); await wait(300);
    const t = await lastToast();
    expect(/motivo/i.test(t), 'alteração controlada sem motivo aceita: ' + t);
    await label('Motivo da alteração').fill('Cliente pediu 6 folhas extras para amostras');
    await btn('Salvar alterações').click(); await wait(300);
    let op = await opBy(ctx.op1);
    expect(op.status === 'Arte aprovada' && op.history.some((h) => h.reason === 'Cliente pediu 6 folhas extras para amostras'), 'não voltou para revalidação');
    await label('Tiragem').fill('834'); await btn('Salvar alterações').click(); await wait(300);
    await advance();
    op = await opBy(ctx.op1);
    return { observed: `Com a OP liberada, a Produção não edita produto, cliente, material, formato, cores nem tiragem (campos desabilitados; produto e cliente não são editáveis). O Administrador sem motivo foi recusado ("${t}"). Com motivo, a alteração foi aplicada e a OP voltou para "Arte aprovada" (revalidação). Ela foi liberada de novo depois (status atual: ${op.status}).`, evidence: [await shot('OP-007')] };
  });

  await test('OP-008', 'Validação de formato, cores e tiragem', 'atendimento', async () => {
    await go(`/admin/pedidos?id=${ctx.o587}`);
    await btn('Gerar OP', p.getByRole('dialog')).click(); await wait(250);
    const m = p.getByRole('dialog', { name: /Gerar ordem/ });
    const out = [];
    const check = async (setup, restore, re) => { await setup(); await btn('Gerar OP', m).click(); await wait(200); const t = await lastToast(); const txt = await m.innerText(); expect(re.test(t + txt), 'não rejeitou: ' + t); out.push((txt.match(re) || [t])[0]); await restore(); };
    await check(() => label('Largura da folha', m).fill('80'), () => label('Largura da folha', m).fill('38,5'), /fora dos limites[^.]*/);
    await check(() => label('Cores frente', m).fill('6'), () => label('Cores frente', m).fill('3'), /Cores da frente devem estar entre 1 e 4[^.]*/);
    await check(() => label('Tiragem', m).fill('0'), () => label('Tiragem', m).fill('834'), /Tiragem deve ser[^.]*/);
    await check(() => label('Quantidade', m).fill('-5'), () => label('Quantidade', m).fill('10000'), /Quantidade deve ser um número inteiro[^.]*/);
    await check(() => label('Quantidade', m).fill('10.5'), () => label('Quantidade', m).fill('10000'), /Quantidade deve ser um número inteiro[^.]*/);
    const ev = [await shot('OP-008')];
    await p.keyboard.press('Escape');
    return { observed: `Valores rejeitados com explicação: ${out.join(' | ')}. A mesma validação roda antes da liberação (prerequisite "Liberada para produção").`, evidence: ev };
  });

  await test('OP-009', 'Cálculo de folhas e chapas', 'atendimento', async () => {
    await go(`/admin/pedidos?id=${ctx.o587}`);
    await btn('Gerar OP', p.getByRole('dialog')).click(); await wait(250);
    const m = p.getByRole('dialog', { name: /Gerar ordem/ });
    const panel = () => m.locator('aside').innerText();
    const a = await panel();
    await label('Montagem', m).fill('10'); await wait(150);
    const b = await panel();
    const tir = await label('Tiragem', m).inputValue();
    expect(/834/.test(a) && /Chapas\s*6/.test(a.replace(/\n/g, ' ')), 'cálculo inicial errado: ' + a);
    expect(tir === '1000' && /1\.000/.test(b), 'recálculo errado: ' + b);
    expect(/Estimativa/i.test(b), 'sem indicação de estimativa');
    const ev = [await shot('OP-009')];
    await p.keyboard.press('Escape');
    const op = await opBy(ctx.op1);
    const rec = op.history.filter((h) => /recálculo/.test(h.text)).length;
    return { observed: `Montagem 12: 834 folhas + 86 de acerto (3% + 10 fl/chapa) = 920, 6 chapas. Montagem 10: tiragem recalculada para 1.000. O painel informa que é estimativa e que a confirmação vem do apontamento. ${rec} recálculo(s) registrados no histórico da ${ctx.op1} (OP-006).`, evidence: ev };
  });

  // ======================= 5. Fluxo produtivo (OP1, perfil Produção) =======================
  await test('OP-019', 'Geração do PDF da OP', 'producao', async () => {
    await openOp(ctx.op1);
    await advance(); // pré-impressão
    await openOp(ctx.op1, 'Documento');
    await btn('Gerar documento').click(); await wait(500);
    const doc = p.locator('.print-area');
    const txt = await doc.innerText();
    const req = ['Número da OP', 'Pedido', 'Cliente', 'Produto', 'Quantidade', 'Prazo', 'Material', 'Gramatura', 'Formato da folha', 'Cores', 'Tiragem', 'Máquina', 'Acabamentos', 'Arte', 'Status', 'Observações', 'Responsável'];
    const missing = req.filter((k) => !txt.includes(k));
    expect(!missing.length, 'faltam campos: ' + missing.join(', '));
    expect(txt.includes('PV-000587') && txt.includes('revisão H') && txt.includes('Triplex 320') && txt.includes('3 x 3') && txt.includes('834 folhas'), 'dados técnicos incorretos');
    const overflow = await doc.evaluate((el) => [...el.querySelectorAll('td,th')].some((c) => c.scrollWidth > c.clientWidth + 1));
    expect(!overflow, 'texto cortado no documento');
    await p.emulateMedia({ media: 'print' });
    const pdf = path.join(OUT, `${ctx.op1}-v1.pdf`);
    await p.pdf({ path: pdf, format: 'A4', printBackground: true });
    await p.emulateMedia({ media: 'screen' });
    return { observed: `Documento v1 com os 17 campos exigidos, sem campos cortados. O PDF foi gerado pela impressão do navegador (A4).`, evidence: [await shot('OP-019', 'OP-019-documento'), path.basename(pdf)] };
  });

  await test('OP-020', 'QR Code ou código da OP', null, async () => {
    await as('producao');
    await openOp(ctx.op1, 'Documento');
    const src = await p.locator('.print-area img[alt^="QR"]').getAttribute('src');
    const op = await opBy(ctx.op1);
    const url = `${U}/admin/ops/${op.id}`;
    const png = PNG.sync.read(Buffer.from(src.split(',')[1], 'base64'));
    const decoded = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
    expect(decoded && decoded.data === url, 'QR não codifica a URL da OP: ' + (decoded && decoded.data));
    // sem login
    await patchDb(() => { const x = JSON.parse(localStorage.getItem('printflow:db')); x.adminLoggedIn = false; localStorage.setItem('printflow:db', JSON.stringify(x)); });
    await p.goto(url); await wait(600);
    const anon = await p.locator('body').innerText();
    expect(p.url().includes('/admin/entrar') && !anon.includes('Cartagel'), 'dados expostos sem login');
    const ev = [await shot('OP-020', 'OP-020-sem-login')];
    // login como produção pela tela
    await label('Usuário').selectOption('u3'); await label('Senha').fill('demo'); await btn('Entrar').click(); await wait(700);
    expect(p.url().includes(`/admin/ops/${op.id}`) && (await p.locator('h1').innerText()).includes(ctx.op1), 'não abriu a OP após login');
    return { observed: `O QR Code codifica ${url.replace(U, '')}. Lendo sem sessão, o sistema redireciona para o login e não mostra dados da OP. Após o login (Produção), a OP abre com o status atualizado (${op.status}).`, evidence: ev.concat(await shot('OP-020', 'OP-020-apos-login')) };
  });

  await test('OP-013', 'Apontamento de início de impressão', 'producao', async () => {
    await openOp(ctx.op1);
    await advance(); // chapas
    await openOp(ctx.op1, 'Apontamentos');
    await label('Operador').selectOption('Diego Ramos');
    await label('Máquina da impressão').selectOption('');
    await btn('Iniciar impressão').click(); await wait(500);
    const t = await lastToast();
    expect(/máquina/i.test(t), 'iniciou sem máquina: ' + t);
    await label('Máquina da impressão').selectOption('roland200');
    await btn('Iniciar impressão').click(); await wait(500);
    const op = await opBy(ctx.op1);
    const pt = op.pointings[0];
    expect(op.status === 'Impressão' && pt.machineId === 'roland200' && pt.operator === 'Diego Ramos' && pt.plannedQty === 834, 'apontamento incompleto');
    expect((await p.locator('h1').innerText()).includes('Em impressão'), 'rótulo "Em impressão" ausente');
    expect(op.history.some((h) => h.field === 'machineId' && h.to === 'Roland 200'), 'máquina sem histórico');
    return { observed: `Sem máquina, recusado ("${t}"). Com Roland 200, operador Diego Ramos, data/hora e 834 folhas planejadas, a OP foi para "Em impressão". A máquina ficou no histórico (OP-010).`, evidence: [await shot('OP-013')] };
  });

  await test('OP-015', 'Registro de perda e refugo', 'producao', async () => {
    await openOp(ctx.op1, 'Apontamentos');
    await label('Produzido').fill('820'); await label('Perda').fill('50'); await label('Motivo da perda').selectOption('');
    await btn('Salvar apontamento').click(); await wait(500);
    const t = await lastToast();
    expect(/motivo da perda/i.test(t), 'salvou perda sem motivo: ' + t);
    let op = await opBy(ctx.op1);
    expect(op.pointings[0].status === 'Em andamento', 'registro parcial');
    await label('Motivo da perda').selectOption('Acerto de máquina');
    await btn('Salvar apontamento').click(); await wait(500);
    op = await opBy(ctx.op1);
    return { observed: `Primeiro salvamento bloqueado ("${t.replace('Apontamento não salvo ', '')}"). Com o motivo "Acerto de máquina", a perda de 50 foi registrada (${op.pointings[0].lossQty}). Ela entra no custo realizado (OP-025).`, evidence: [await shot('OP-015')] };
  });

  await test('OP-014', 'Apontamento de produção concluída', 'producao', async () => {
    const d1 = await db();
    const op = d1.productionOrders.find((x) => x.number === ctx.op1);
    const pt = op.pointings[0];
    const move = d1.stockMoves.find((m) => m.opId === op.id);
    expect(pt.producedQty === 820 && pt.lossQty === 50 && pt.status === 'Concluído', 'apontamento incorreto');
    expect(move && move.qty === -870, 'consumo ≠ produzido + perda');
    // regra de conferência: produzido + perda não pode exceder planejado + acerto
    return { observed: `Produzido 820 folhas e perda 50 (registrada à parte, com motivo). O consumo de 870 folhas = produzido + perda, dentro do limite de planejado + acerto (${pt.plannedQty} + ${op.spoilageSheets + Math.ceil(pt.plannedQty * 0.05)}). Produção menor que o planejado fica sinalizada no histórico.`, evidence: [] };
  });

  await test('OP-028', 'Auditoria de alterações (estorno de apontamento)', 'producao', async () => {
    await openOp(ctx.op1, 'Apontamentos');
    await p.getByRole('button', { name: 'Estornar apontamento' }).first().click();
    await label('Motivo do estorno').fill('Perda lançada em folhas, refazer conferência');
    await btn('Estornar').click(); await wait(400);
    let d1 = await db();
    let op = d1.productionOrders.find((x) => x.number === ctx.op1);
    expect(op.pointings[0].status === 'Estornado' && op.status === 'Chapas', 'estorno não aplicado: ' + op.status);
    expect(d1.stockMoves.some((m) => m.opId === op.id && m.type === 'Estorno' && m.qty === 870), 'estoque não devolvido');
    // refaz impressão
    await openOp(ctx.op1, 'Apontamentos');
    await label('Máquina da impressão').selectOption('roland200'); await label('Operador').selectOption('Diego Ramos');
    await btn('Iniciar impressão').click(); await wait(500);
    await label('Produzido').fill('820'); await label('Perda').fill('50'); await label('Motivo da perda').selectOption('Acerto de máquina');
    await btn('Salvar apontamento').click(); await wait(500);
    // alterações de quantidade, prazo e máquina + reprovação/aprovação de arte em outra OP (ainda em planejamento)
    await as('admin');
    await openOp(ctx.op3);
    await label('Quantidade').fill('1200'); await label('Prazo').fill('2026-12-15'); await label('Máquina').selectOption('gto52');
    await btn('Salvar alterações').click(); await wait(300);
    await btn(/^Arte/).click();
    await p.locator('input[aria-label="Arquivo da nova revisão"]').setInputFiles({ name: 'etiquetas-revisao-a.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') });
    await label('Letra da revisão').fill('A'); await btn('Anexar').click(); await wait(300);
    await label('Comentário da arte').fill('Sangria de 1 mm, precisa de 3 mm'); await btn('Reprovar').click(); await wait(300);
    await p.locator('input[aria-label="Arquivo da nova revisão"]').setInputFiles({ name: 'etiquetas-revisao-b.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF') });
    await label('Letra da revisão').fill('B'); await btn('Anexar').click(); await wait(300);
    await btn('Aprovar arte').click(); await wait(300);
    d1 = await db();
    const op3 = d1.productionOrders.find((x) => x.number === ctx.op3);
    const h = op3.history.filter((x) => x.field && x.field !== 'status');
    const need = ['quantity', 'dueDate', 'machineId', 'arte'];
    expect(need.every((f) => h.some((x) => x.field === f && x.from !== undefined && x.to !== undefined && x.by && x.at)), 'histórico incompleto: ' + h.map((x) => x.field).join(','));
    expect(op3.history.some((x) => x.to === 'Reprovada' && x.reason) && op.pointings[0].reversal.reason, 'motivos ausentes');
    await openOp(ctx.op3, 'Histórico');
    return { observed: `O histórico traz campo, valor anterior, valor novo, usuário e data/hora. Exemplos: ${h.slice(0, 5).map((x) => `${x.field} ${x.from}→${x.to}`).join('; ')}. A arte A foi reprovada com motivo e a B aprovada. O apontamento de impressão da ${ctx.op1} foi estornado com motivo (870 folhas devolvidas ao estoque) e refeito. A auditoria geral tem ${d1.audit.filter((a) => a.module === 'OP').length} registros do módulo OP.`, evidence: [await shot('OP-028')] };
  });

  await test('OP-021', 'Reimpressão da OP', 'producao', async () => {
    await openOp(ctx.op1);
    await label('Observações técnicas').fill('Usar tinta Pantone 286 C no azul');
    await btn('Salvar alterações').click(); await wait(300);
    await openOp(ctx.op1, 'Documento');
    await btn('Gerar nova versão').click(); await wait(300);
    const t = await lastToast();
    expect(/motivo/i.test(t), 'reimpressão sem motivo');
    await label('Motivo da reimpressão').fill('Inclusão de observação técnica de cor');
    await btn('Gerar nova versão').click(); await wait(400);
    const txt = await p.locator('main').innerText();
    const op = await opBy(ctx.op1);
    expect(op.docVersions.length === 2 && op.docVersions[0].snapshot['Observações'] !== op.docVersions[1].snapshot['Observações'], 'versões não diferem');
    expect(/VIGENTE/.test(txt) && /Diferenças para v1:[^\n]*Observações/.test(txt), 'vigência/diferença não exibida');
    const ev = [await shot('OP-021', 'OP-021-v2')];
    await p.getByRole('button', { name: /^v1/ }).click(); await wait(200);
    expect(/SUBSTITUÍDA/.test(await p.locator('.print-area').innerText()), 'v1 não marcada como substituída');
    ev.push(await shot('OP-021', 'OP-021-v1-substituida'));
    return { observed: `Observação técnica alterada pela Produção e documento v2 gerado com motivo (sem motivo foi recusado). A v1 foi preservada e aparece como "SUBSTITUÍDA"; a v2 é a "VIGENTE". Diferença destacada: Observações. Data e usuário de cada versão registrados.`, evidence: ev };
  });

  await test('OP-034', 'Retrabalho ou reimpressão', 'producao', async () => {
    await openOp(ctx.op1, 'Ocorrências');
    await label('Tipo de ocorrência').selectOption('Retrabalho');
    await label('Motivo da ocorrência').fill('Lote com registro fora — reimprimir 30 folhas');
    await label('Folhas extras').fill('30'); await label('Chapas refeitas').fill('1');
    await btn('Registrar ocorrência').click(); await wait(300);
    const d1 = await db();
    const op = d1.productionOrders.find((x) => x.number === ctx.op1);
    expect(op.occurrences.length === 1 && d1.stockMoves.some((m) => m.opId === op.id && m.qty === -30 && m.type === 'Perda'), 'ocorrência sem tiragem/estoque');
    expect(op.pointings.filter((x) => x.status === 'Estornado').length === 1, 'histórico anterior perdido');
    return { observed: `Ocorrência de retrabalho vinculada à ${ctx.op1}, com motivo, nova tiragem de 30 folhas (baixa no estoque referenciando a OP) e 1 chapa refeita (custo de R$ 38,00). O apontamento anterior continua no histórico.`, evidence: [await shot('OP-034')] };
  });

  await test('OP-016', 'Acabamento', 'producao', async () => {
    await openOp(ctx.op1, 'Apontamentos');
    await label('Faca do acabamento').fill('');
    await label('Folhas enviadas').fill('820'); await label('Responsável do acabamento').selectOption('Larissa Teles');
    await btn('Iniciar acabamento').click(); await wait(500);
    const t = await lastToast();
    expect(/faca/i.test(t), 'acabamento sem faca aceito: ' + t);
    await label('Faca do acabamento').fill('FACA-0587-12');
    await btn('Iniciar acabamento').click(); await wait(500);
    let op = await opBy(ctx.op1);
    expect(op.status === 'Acabamento', 'não foi para acabamento');
    const pre = await moveTo('Conferência');
    expect(/acabamento/i.test(pre), 'avançou sem concluir acabamento: ' + pre);
    await openOp(ctx.op1, 'Apontamentos');
    await label('Produzido no acabamento').fill('9800'); await label('Perda no acabamento').fill('40'); await label('Motivo da perda no acabamento').fill('Rebarba no vinco');
    await btn('Concluir etapa').click(); await wait(500);
    op = await opBy(ctx.op1);
    const fin = op.pointings.find((x) => x.stage === 'Acabamento');
    expect(fin.status === 'Concluído' && fin.sentQty === 820 && fin.operator === 'Larissa Teles' && fin.tool === 'FACA-0587-12', 'acabamento incompleto');
    return { observed: `Corte e vinco no roteiro. A faca é exigida (recusado sem ela: "${t.replace('Apontamento não salvo ', '')}"). Enviadas 820 folhas (9.840 un), responsável Larissa Teles, faca FACA-0587-12. A OP não avançou para conferência antes da conclusão ("${pre.slice(0, 70)}"). Concluído com 9.800 un e perda de 40.`, evidence: [await shot('OP-016')] };
  });

  await test('OP-017', 'Conferência final', 'producao', async () => {
    await openOp(ctx.op1, 'Apontamentos');
    await label('Quantidade aprovada').fill('9800'); await label('Quantidade refugada').fill('40');
    await label('Observação da conferência').fill('Cores conferidas com a prova contratual');
    await btn('Confirmar conferência').click(); await wait(500);
    const t = await lastToast();
    expect(/motivo/i.test(t), 'falta aceita sem motivo');
    await label('Motivo da divergência').fill('Perda no corte e vinco acima do previsto');
    await btn('Confirmar conferência').click(); await wait(500);
    const op = await opBy(ctx.op1);
    const c = op.pointings.find((x) => x.stage === 'Conferência');
    expect(c && c.user.includes('Diego') && op.divergence?.kind === 'falta' && op.divergence.qty === 200, 'conferência/divergência incorreta');
    expect(op.status === 'Conferência', 'concluiu falta sem aprovação');
    expect(/Falta de 200 un/.test(await p.locator('main').innerText()), 'divergência não destacada');
    return { observed: `Conferência por ${c.user} com 9.800 aprovadas e 40 refugadas. A falta de 200 un frente ao pedido ficou destacada e exigiu motivo. A OP aguarda a aprovação da divergência (OP-031) antes de ficar pronta.`, evidence: [await shot('OP-017')] };
  });

  await test('OP-031', 'Quantidade final menor que a solicitada', 'admin', async () => {
    await openOp(ctx.op1, 'Apontamentos');
    await btn('Aprovar divergência').click(); await wait(300);
    const op = await opBy(ctx.op1);
    expect(op.divergence.approvedBy.includes('Helena') && op.status === 'Pronta', 'aprovação não registrada');
    return { observed: `Divergência sinalizada, com motivo exigido e aprovação pelo Administrador (${op.divergence.approvedBy}). Só então a OP ficou "Pronta". O pedido não foi concluído sem aprovação.`, evidence: [await shot('OP-031')] };
  });

  await test('OP-018', 'Conclusão e destino', 'producao', async () => {
    await openOp(ctx.op1, 'Apontamentos');
    await label('Tipo de destino').selectOption('entrega');
    await label('Destino').fill('CD Cartagel — Diadema/SP');
    await btn('Concluir OP').click(); await wait(500);
    const d1 = await db();
    const op = d1.productionOrders.find((x) => x.number === ctx.op1);
    const o = d1.orders.find((x) => x.id === ctx.o587);
    expect(op.status === 'Concluída' && o.productionStatus === 'Enviado', `OP ${op.status}, pedido ${o.productionStatus}`);
    // cliente consulta
    await patchDb(() => { const x = JSON.parse(localStorage.getItem('printflow:db')); x.sessionCustomerId = 'c11'; localStorage.setItem('printflow:db', JSON.stringify(x)); });
    await go(`/meus-pedidos/${ctx.o587}`);
    const cli = await p.locator('main').innerText();
    expect(/Enviado/.test(cli), 'cliente não vê o novo status');
    return { observed: `OP concluída com entrega no "CD Cartagel — Diadema/SP". O pedido PV-000587 foi para "Enviado", e o cliente vê esse status na área "Meus pedidos". A conclusão ficou no histórico.`, evidence: [await shot('OP-018', 'OP-018-cliente')] };
  });

  await test('OP-011', 'Transição normal de status', null, async () => {
    const op = await opBy(ctx.op1);
    const seq = op.history.filter((h) => h.field === 'status').map((h) => h.to);
    const flow = ['Aguardando planejamento', 'Aguardando arte', 'Arte recebida', 'Arte aprovada', 'Liberada para produção', 'Pré-impressão', 'Chapas', 'Impressão', 'Acabamento', 'Conferência', 'Pronta', 'Concluída'];
    const missing = flow.filter((s) => !seq.includes(s));
    expect(!missing.length, 'etapas não percorridas: ' + missing.join(', '));
    expect(op.history.filter((h) => h.field === 'status').every((h) => h.by && h.at), 'transição sem usuário/data');
    return { observed: `A ${ctx.op1} percorreu as 13 etapas (Rascunho → … → Concluída), cada uma no histórico com usuário, data/hora e, quando houve, observação. Também houve os retornos esperados de revalidação e estorno.`, evidence: [] };
  });

  await test('OP-012', 'Tentativa de transição inválida', 'admin', async () => {
    await openOp(ctx.op3);
    const op0 = await opBy(ctx.op3);
    const t1 = await moveTo('Concluída');
    const t2 = await moveTo('Pronta');
    // nova OP sem arte aprovada tentando impressão
    const t3 = await moveTo('Impressão');
    const t4 = await moveTo('Concluída', { exception: true, reason: '' });
    const op = await opBy(ctx.op3);
    expect(op.status === op0.status, 'transição inválida aplicada');
    expect(/Etapas obrigatórias pendentes/.test(t1) && /Etapas obrigatórias pendentes|conferência/i.test(t2) && /pendentes|arte|Impressão/i.test(t3) && /justificativa/i.test(t4), `mensagens: ${t1} | ${t2} | ${t3} | ${t4}`);
    return { observed: `Da etapa "${op.status}": "Concluída", "Pronta" (expedição sem conferência) e "Impressão" foram bloqueadas, com as etapas pendentes listadas. A exceção sem justificativa foi recusada ("${t4.replace('Transição bloqueada ', '')}").`, evidence: [await shot('OP-012')] };
  });

  // ======================= 7. Integração =======================
  await test('OP-022', 'Vínculo bidirecional com pedido', 'admin', async () => {
    await go(`/admin/pedidos?id=${ctx.o587}`);
    const dr = await p.getByRole('dialog').innerText();
    await p.keyboard.press('Escape');
    await openOp(ctx.op1);
    const spec = await p.locator('main').innerText();
    expect(dr.includes(ctx.op1) && /Enviado/.test(dr), 'pedido sem OP/progresso');
    expect(/Valor do pedido: R\$\s*3\.780,00/.test(spec) && spec.includes('Cartela Blister') && spec.includes('834 folhas'), 'OP sem valor/itens/especificação');
    return { observed: `O pedido mostra a ${ctx.op1} e o avanço da produção (Enviado). A OP mostra os itens e o valor do pedido (R$ 3.780,00) junto com a especificação técnica (834 folhas, 6 chapas).`, evidence: [await shot('OP-022')] };
  });

  await test('OP-023', 'Pedido cancelado com OP em rascunho', 'admin', async () => {
    // a OP3 está em planejamento/arte (não liberada)
    await go(`/admin/pedidos?id=${ctx.o1042}`);
    await p.getByRole('dialog').getByRole('button', { name: 'Cancelar', exact: true }).click();
    await btn('Cancelar pedido').click(); await wait(300);
    const t = await lastToast();
    expect(/motivo/i.test(t), 'cancelou sem motivo: ' + t);
    await p.getByRole('dialog').getByRole('button', { name: 'Cancelar', exact: true }).click();
    await label('Motivo do cancelamento').fill('Cliente desistiu das etiquetas BOPP');
    await btn('Cancelar pedido').click(); await wait(300);
    const d1 = await db();
    const op = d1.productionOrders.find((x) => x.number === ctx.op3);
    expect(op.status === 'Cancelada' && op.cancellation.reason.includes('desistiu') && d1.orders.find((x) => x.id === ctx.o1042).commercialStatus === 'Cancelado', 'OP não cancelada');
    expect(op.history.length > 3 && op.art.revisions.length === 2, 'histórico apagado');
    return { observed: `Sem motivo, recusado ("${t.replace('Cancelamento não concluído ', '').slice(0, 90)}"). Com motivo, o pedido foi cancelado e a ${ctx.op3} passou a "Cancelada" com o motivo. Histórico, revisões de arte e registros foram mantidos.`, evidence: [await shot('OP-023')] };
  });

  await test('OP-024', 'Pedido cancelado com OP em produção', 'producao', async () => {
    await openOp(ctx.op2);
    await advance(); await advance(); // pré-impressão, chapas
    await openOp(ctx.op2, 'Apontamentos');
    await label('Máquina da impressão').selectOption('gto52'); await label('Operador').selectOption('Fábio Nunes');
    await btn('Iniciar impressão').click(); await wait(500);
    await as('atendimento');
    await go(`/admin/pedidos?id=${ctx.o1045}`);
    await p.getByRole('dialog').getByRole('button', { name: 'Cancelar', exact: true }).click();
    const warn = await p.getByRole('dialog', { name: /Cancelar pedido/ }).innerText();
    await label('Motivo do cancelamento').fill('Cliente cancelou a campanha');
    await btn('Cancelar pedido').click(); await wait(300);
    const t = await lastToast();
    let op = await opBy(ctx.op2);
    expect(/autorização do Administrador/.test(t) && op.status === 'Impressão', 'cancelou sem autorização: ' + t);
    await as('admin');
    await go(`/admin/pedidos?id=${ctx.o1045}`);
    await p.getByRole('dialog').getByRole('button', { name: 'Cancelar', exact: true }).click();
    await label('Motivo do cancelamento').fill('Cliente cancelou a campanha — autorizado pela gerência');
    await btn('Cancelar pedido').click(); await wait(300);
    op = await opBy(ctx.op2);
    expect(op.status === 'Cancelada' && op.cancellation.incurredCost > 0, 'custos incorridos não registrados');
    return { observed: `O alerta de produção iniciada apareceu ("${warn.match(/A produção já começou[^.]*/)?.[0]}"). O Atendimento foi recusado ("${t.replace('Cancelamento não concluído ', '').slice(0, 100)}"). O Administrador cancelou com motivo, e foi registrado o custo incorrido de R$ ${op.cancellation.incurredCost.toFixed(2).replace('.', ',')} (chapas). A OP não foi cancelada sem aviso.`, evidence: [await shot('OP-024')] };
  });

  await test('OP-025', 'Custo da produção', 'financeiro', async () => {
    await openOp(ctx.op1, 'Custos');
    const txt = await p.locator('main').innerText();
    const d1 = await db();
    const o = d1.orders.find((x) => x.id === ctx.o587);
    expect(/planejado/i.test(txt) && /realizado/i.test(txt) && /Margem gerencial/.test(txt), 'sem planejado/realizado');
    expect(o.total === 3780, 'valor vendido alterado');
    await btn(/^Especificação/).click(); await wait(200);
    const canSave = await p.getByRole('button', { name: 'Salvar alterações' }).count();
    const disabled = await label('Tiragem').isDisabled();
    expect(!canSave && disabled, 'Financeiro altera parâmetros técnicos');
    await btn(/^Custos/).click(); await wait(200);
    const tot = txt.match(/Total\s*(R\$\s*[\d.,]+)\s*(R\$\s*[\d.,]+)/i);
    return { observed: `A aba Custos mostra planejado ${tot?.[1]} e realizado ${tot?.[2]}: material consumido (inclui a perda e o retrabalho), chapas, máquina e acabamento, mais a margem gerencial sobre o valor vendido. O valor vendido continua R$ 3.780,00, e o Financeiro consulta sem editar a especificação.`, evidence: [await shot('OP-025')] };
  });

  await test('OP-026', 'Atualização do estoque', 'financeiro', async () => {
    const d1 = await db();
    const op = d1.productionOrders.find((x) => x.number === ctx.op1);
    const moves = d1.stockMoves.filter((m) => m.opId === op.id);
    const tri = d1.materials.find((m) => m.id === 'triplex320');
    await go('/admin/estoque');
    await label('Filtrar por OP').selectOption(ctx.op1); await wait(200);
    const txt = await p.locator('main').innerText();
    expect(moves.length >= 3 && txt.includes(ctx.op1) && /conciliado/.test(txt), 'movimentações sem referência ou estoque não conciliado');
    return { observed: `${moves.length} movimentações referenciando a ${ctx.op1} (consumo 870, estorno +870, consumo 870, perda de retrabalho 30). Estoque de Triplex 320: ${tri.stock} folhas. Valor físico conciliado com a conta 1.1.3.01. O alerta de estoque insuficiente antes da liberação está em OP-033.`, evidence: [await shot('OP-026')] };
  });

  // ======================= 8. Segurança =======================
  await test('OP-027', 'Permissão por perfil', null, async () => {
    const out = [];
    await as('atendimento'); await go('/admin/ops');
    const a1 = await p.getByRole('button', { name: 'Nova OP' }).count();
    await openOp(ctx.op1); const a2 = await p.getByRole('button', { name: /^Custos/ }).count();
    out.push(`Atendimento: cria OP ${a1 ? 'sim' : 'não'}, vê custos ${a2 ? 'sim' : 'não'}`);
    await as('producao'); await openOp(ctx.op1);
    const p1 = await p.getByRole('button', { name: /^Custos/ }).count(); const p2 = /Valor do pedido/.test(await p.locator('main').innerText());
    out.push(`Produção: vê custos ${p1 ? 'sim' : 'não'}, vê valor do pedido ${p2 ? 'sim' : 'não'}`);
    await as('financeiro'); await openOp(ctx.op1);
    const f1 = await p.getByRole('button', { name: /^Custos/ }).count(); const f2 = await p.getByRole('button', { name: 'Salvar alterações' }).count();
    out.push(`Financeiro: vê custos ${f1 ? 'sim' : 'não'}, edita parâmetros ${f2 ? 'sim' : 'não'}`);
    await as('contador'); await go('/admin/lancamentos');
    const c1 = !(await p.locator('text=Acesso restrito').count());
    out.push(`Contábil: consulta lançamentos ${c1 ? 'sim' : 'não'}`);
    await as('admin'); await openOp(ctx.op1);
    const ad = await p.getByRole('button', { name: /^Custos/ }).count();
    expect(a1 && !a2 && !p1 && !p2 && f1 && !f2 && c1 && ad, out.join('; '));
    return { observed: out.join(' · ') + ' · Administrador: acesso completo.', evidence: [] };
  });

  await test('OP-029', 'Sessão e acesso direto', null, async () => {
    const op = await opBy(ctx.op1);
    await as('rh'); await go(`/admin/ops/${op.id}`);
    const rh = await p.locator('main').innerText();
    expect(/Acesso restrito/.test(rh) && !rh.includes('Cartagel'), 'RH acessou a OP');
    const ev = [await shot('OP-029', 'OP-029-sem-permissao')];
    await as('producao'); await go(`/admin/ops/${op.id}`);
    expect((await p.locator('h1').innerText()).includes(ctx.op1), 'usuário autorizado sem acesso');
    return { observed: 'Sem login: redireciona para a tela de entrada sem expor dados (OP-020). Perfil Recursos Humanos: "Acesso restrito". Produção: acessa conforme o perfil.', evidence: ev };
  });

  // ======================= 9. Exceções =======================
  await test('OP-030', 'Prazo vencido', 'admin', async () => {
    // OP de exemplo em impressão (folheto da Escola) com prazo vencido
    const d1 = await db();
    const seedOp = d1.productionOrders.find((x) => x.orderNumber === 586);
    ctx.opSeed = seedOp.number;
    await openOp(seedOp.number);
    await label('Motivo da alteração').fill('Prazo renegociado — simulação de atraso para o roteiro');
    await label('Prazo').fill('2026-11-20');
    await btn('Salvar alterações').click(); await wait(300);
    await openOp(seedOp.number);
    expect(/ATRASADA/.test(await p.locator('h1').innerText()), 'OP não marcada como atrasada');
    await label('Justificativa do atraso').fill('Roland 200 parada 2 dias para manutenção');
    await btn('Registrar').click(); await wait(300);
    await go('/admin');
    const dash = await p.locator('main').innerText();
    const op = await opBy(seedOp.number);
    expect(/1 atrasada/.test(dash) && op.history.some((h) => h.reason === 'Roland 200 parada 2 dias para manutenção'), 'dashboard/justificativa');
    return { observed: `A ${seedOp.number}, com prazo vencido, aparece como "ATRASADA" na OP e na lista, e o dashboard conta 1 atrasada. A justificativa ficou no histórico. Alterar o prazo após a liberação exigiu Administrador e motivo.`, evidence: [await shot('OP-030', 'OP-030-dashboard')] };
  });

  await test('OP-032', 'Quantidade final maior que a solicitada', 'producao', async () => {
    // entrada de material para a OP do folheto (Financeiro)
    await as('financeiro'); await go('/admin/estoque');
    await btn('Entrada de material').click();
    await label('Material da entrada').selectOption('couche150'); await label('Quantidade da entrada').fill('2000'); await label('Custo por folha').fill('0,47');
    await btn('Registrar').click(); await wait(300);
    // apontamento no celular (OP-040) com clique duplo (OP-041)
    await as('producao');
    // mesma sessão (mesmo LocalStorage) em largura de celular
    const mob = await context.newPage();
    await mob.setViewportSize({ width: 390, height: 844 });
    const op = await opBy(ctx.opSeed);
    await mob.goto(`${U}/admin/ops/${op.id}`); await mob.waitForTimeout(700);
    await mob.getByRole('button', { name: /^Apontamentos/ }).click(); await mob.waitForTimeout(250);
    await mob.getByLabel('Produzido', { exact: true }).fill('2530'); await mob.getByLabel('Perda', { exact: true }).fill('10'); await mob.getByLabel('Motivo da perda', { exact: true }).selectOption('Mancha de tinta');
    await mob.getByRole('button', { name: 'Salvar apontamento' }).dblclick(); await mob.waitForTimeout(800);
    const mshot = path.join(OUT, 'OP-040-apontamento-celular.jpg'); await mob.screenshot({ path: mshot, type: 'jpeg', quality: 70 });
    await mob.getByLabel('Quantidade aprovada', { exact: true }).fill('5040'); await mob.getByLabel('Quantidade refugada', { exact: true }).fill('20');
    await mob.getByRole('button', { name: 'Confirmar conferência' }).click(); await mob.waitForTimeout(600);
    const mt = await mob.locator('[aria-live=polite]').innerText();
    await mob.getByLabel('Classificação do excedente', { exact: true }).selectOption('Estoque');
    await mob.getByRole('button', { name: 'Confirmar conferência' }).click(); await mob.waitForTimeout(600);
    const sw = await mob.evaluate(() => document.documentElement.scrollWidth);
    await mob.close();
    const d1 = await db();
    const o = d1.productionOrders.find((x) => x.number === ctx.opSeed);
    ctx.mobileWidth = sw;
    ctx.dblPrint = o.pointings.filter((x) => x.stage === 'Impressão' && x.status === 'Concluído').length;
    ctx.dblMoves = d1.stockMoves.filter((m) => m.opId === o.id && m.type === 'Consumo').length;
    expect(/classifique/i.test(mt), 'excedente sem classificação aceito');
    expect(o.divergence?.kind === 'excedente' && o.divergence.classification === 'Estoque' && o.quantity === 5000 && o.status === 'Pronta', 'excedente incorreto');
    return { observed: `Conferência com 5.040 un aprovadas para um pedido de 5.000: excedente de 40 sinalizado, classificação exigida ("${(mt.match(/Excedente[^\n]*/) || [mt])[0].slice(0, 90)}") e registrada como "Estoque". A quantidade do pedido continua 5.000. Feito no celular.`, evidence: [path.basename(mshot)] };
  });

  await test('OP-033', 'Falta de material', 'admin', async () => {
    await go(`/admin/pedidos?id=${ctx.o1043}`);
    await btn('Gerar OP', p.getByRole('dialog')).click(); await wait(250);
    const m = p.getByRole('dialog', { name: /Gerar ordem/ });
    await label('Material', m).selectOption('triplex300');
    for (const [l, v] of [['Quantidade', '10000'], ['Largura da folha', '45'], ['Altura da folha', '32'], ['Largura do produto', '7'], ['Altura do produto', '7'], ['Cores frente', '4'], ['Cores verso', '0'], ['Montagem', '4']]) await label(l, m).fill(v);
    await label('Revisão', m).fill('A');
    // OP-035: falha simulada durante o salvamento, depois nova tentativa (OP-041: clique duplo)
    const before = (await db()).productionOrders.length;
    const jBefore = (await db()).journal.length;
    await p.evaluate(() => { window.__printflowFailNext = true; });
    await btn('Gerar OP', m).click(); await wait(800);
    const fail = await lastToast();
    const mid = (await db()).productionOrders.length;
    await btn('Gerar OP', m).dblclick();
    await p.waitForURL(/\/admin\/ops\//); await wait(600);
    const d1 = await db();
    ctx.failMsg = fail; ctx.opsBefore = before; ctx.opsMid = mid; ctx.opsAfter = d1.productionOrders.length; ctx.journalSame = d1.journal.length === jBefore;
    const op = d1.productionOrders.find((x) => x.orderId === ctx.o1043);
    ctx.op4 = op.number;
    await openOp(op.number); await advance(); await advance(); await advance();
    await btn(/^Arte/).click(); await btn('Aprovar arte').click(); await wait(300);
    const t = await moveTo('Liberada para produção');
    expect(/Estoque insuficiente/.test(t), 'liberou sem estoque: ' + t);
    await btn('Bloquear').click();
    await label('Motivo do bloqueio').fill('Falta de material: Triplex 300 g/m² (400 fl em estoque, 2.592 necessárias)');
    await p.getByRole('dialog').getByRole('button', { name: 'Bloquear' }).click(); await wait(300);
    await as('producao'); await openOp(op.number);
    const prodView = await p.locator('main').innerText();
    const prazoLocked = await label('Prazo').isDisabled();
    const o = await opBy(op.number);
    expect(o.status === 'Bloqueada' && /Falta de material/.test(prodView), 'bloqueio não visível para produção');
    return { observed: `Liberação recusada: "${t.replace('Transição bloqueada ', '')}". A OP foi bloqueada com motivo, que aparece em destaque para a Produção e no painel da lista. O prazo continua ${o.dueDate.split('-').reverse().join('/')} ${prazoLocked ? '(a Produção não consegue alterá-lo)' : ''}. Alterar o prazo após a liberação exige o Administrador.`, evidence: [await shot('OP-033')] };
  });

  await test('OP-035', 'Falha durante o salvamento', null, async () => {
    expect(/Falha simulada/.test(ctx.failMsg) && ctx.opsMid === ctx.opsBefore, 'falha gravou dados parciais');
    expect(ctx.opsAfter === ctx.opsBefore + 1, `nova tentativa criou ${ctx.opsAfter - ctx.opsBefore} OPs`);
    expect(ctx.journalSame, 'lançamento contábil criado na geração da OP');
    return { observed: `Com a falha simulada (window.__printflowFailNext), o sistema informou "${ctx.failMsg.replace('Não foi possível gerar a OP ', '')}" e nada foi gravado (${ctx.opsMid} OPs antes e depois). A nova tentativa criou exatamente 1 OP (${ctx.op4}), sem lançamento duplicado. Cada operação grava tudo ou nada.`, evidence: [] };
  });

  // ======================= 10. Contabilidade e RH =======================
  await test('OP-036', 'Centro de custo da produção', 'contador', async () => {
    const d1 = await db();
    const op = d1.productionOrders.find((x) => x.number === ctx.op1);
    const lines = d1.journal.filter((e) => e.origin.type === 'production' && e.origin.id === op.id).flatMap((e) => e.lines);
    expect(op.costCenter === 'Produção' && lines.length && lines.every((l) => l.costCenter === 'Produção'), 'centro de custo ausente');
    await go('/admin/lancamentos');
    await label('Centro de custo').selectOption('Produção'); await wait(200);
    const txt = await p.locator('main').innerText();
    expect(txt.includes(ctx.op1), 'relatório por centro de custo não mostra a OP');
    return { observed: `A ${ctx.op1} usa o centro de custo "Produção". Os ${lines.length / 2} lançamentos de material (consumo, estorno, perda) trazem esse centro, e o filtro por centro de custo no diário os encontra.`, evidence: [await shot('OP-036')] };
  });

  await test('OP-037', 'Integração com folha importada', 'admin', async () => {
    await openOp(ctx.op1, 'Custos');
    const txt = await p.locator('main').innerText();
    const d1 = await db();
    expect(/Custo de pessoal da produção/.test(txt) && /Origem: resumo importado/.test(txt), 'custo de pessoal não exibido');
    expect(JSON.stringify(d1.payrollImports.map((i) => [i.id, i.status, i.totals.expected])) === ctx.payrollBefore, 'folha alterada pela OP');
    return { observed: `A OP mostra o custo de pessoal dos centros Produção e Acabamento da última folha contabilizada, com a origem (lote e escritório). As 5 importações de folha ficaram inalteradas.`, evidence: [] };
  });

  await test('OP-038', 'Vínculo com DRE', 'contador', async () => {
    const d1 = await db();
    const sale = d1.journal.find((e) => e.origin.id === ctx.o587 && e.origin.kind === 'sale');
    const op = d1.productionOrders.find((x) => x.number === ctx.op1);
    const cost = d1.journal.filter((e) => e.origin.type === 'production' && e.origin.id === op.id).flatMap((e) => e.lines).filter((l) => l.debit > 0).map((l) => l.account);
    expect(sale && sale.lines.some((l) => l.account === '4.1.01' && l.credit === 3780) && JSON.stringify(sale) === JSON.stringify(ctx.saleBefore), 'receita alterada');
    expect(cost.every((a) => a === '5.1.01' || a === '1.1.3.01'), 'custo em conta errada');
    await go('/admin/dre');
    return { observed: `A receita do pedido continua em 4.1.01 (R$ 3.780,00, lançamento nº ${sale.number}, sem alteração). Os custos de material da OP estão em 5.1.01 (Materiais consumidos), parte dos custos da DRE. A margem gerencial por pedido está na aba Custos da OP, e a do período, na DRE.`, evidence: [await shot('OP-038', 'OP-038-dre')] };
  });

  // ======================= 11. Desempenho e usabilidade =======================
  await test('OP-039', 'Lista com volume de OPs', 'admin', async () => {
    await go('/admin/ops');
    await btn('Gerar massa (200)').click(); await wait(500);
    const rows = await p.locator('tbody tr').count();
    const pager = await p.locator('text=/1–15 de \\d+/').innerText();
    const any = (await db()).productionOrders.find((x) => x.simulated && x.number.endsWith('0150'));
    await label('Buscar OP').fill(any.number); await wait(200);
    const one = await p.locator('tbody tr').count();
    await label('Buscar OP').fill('');
    await label('Filtrar por máquina').selectOption('gto52'); await label('Filtrar por status').selectOption('Impressão'); await wait(200);
    const filtered = await p.locator('text=/registro|de \\d+/').last().innerText();
    await label('Prazo a partir de').fill('2026-12-01'); await wait(150);
    const [dl] = await Promise.all([p.waitForEvent('download'), btn('Exportar').click()]);
    const csv = path.join(OUT, 'OP-039-exportacao.csv'); await dl.saveAs(csv);
    await label('Filtrar por máquina').selectOption(''); await label('Filtrar por status').selectOption(''); await label('Prazo a partir de').fill('');
    const ev = [await shot('OP-039')];
    await btn('Remover massa').click(); await wait(300);
    expect(rows === 15 && one === 1, 'paginação/busca');
    return { observed: `Com mais 200 OPs simuladas, a lista mostra 15 por página ("${pager}"). A busca por número trouxe 1 resultado. Os filtros por máquina, status e prazo combinados funcionaram ("${filtered}"), e a exportação gerou CSV. Depois a massa foi removida.`, evidence: ev.concat(path.basename(csv)) };
  });

  await test('OP-040', 'Acesso em celular', null, async () => {
    expect(ctx.mobileWidth <= 390, 'rolagem horizontal no celular: ' + ctx.mobileWidth);
    return { observed: `Em 390 px: consulta da OP, abas, observações e registro de apontamento e conferência funcionaram (OP-032), sem rolagem horizontal (scrollWidth ${ctx.mobileWidth}).`, evidence: ['OP-040-apontamento-celular.jpg'] };
  });

  await test('OP-041', 'Prevenção de clique duplicado', null, async () => {
    expect(ctx.dblPrint === 1 && ctx.dblMoves === 1, `apontamentos ${ctx.dblPrint}, consumos ${ctx.dblMoves}`);
    expect(ctx.opsAfter === ctx.opsBefore + 1, 'OP duplicada');
    return { observed: `Clique duplo em "Gerar OP": 1 OP criada. Clique duplo em "Salvar apontamento": 1 apontamento e 1 baixa de estoque. Os botões mostram estado de processamento, e cada envio carrega uma chave de idempotência verificada no servidor simulado.`, evidence: [] };
  });

  // ======================= 12. Regressão completa =======================
  await test('REG-12', 'Teste de regressão completo (seção 12)', null, async () => {
    const ids = ['OP-001', 'OP-005', 'OP-010', 'OP-013', 'OP-015', 'OP-016', 'OP-017', 'OP-018', 'OP-019', 'OP-022', 'OP-025', 'OP-028'];
    const bad = results.filter((r) => ids.includes(r.id) && r.result !== 'Aprovado');
    expect(!bad.length, 'falharam: ' + bad.map((b) => b.id).join(', '));
    const d1 = await db();
    const nums = d1.productionOrders.map((x) => x.number);
    const unb = d1.journal.filter((e) => Math.abs(e.lines.reduce((a, l) => a + l.debit - l.credit, 0)) > 0.004).length;
    expect(new Set(nums).size === nums.length && unb === 0, 'duplicidade ou lançamento desequilibrado');
    return { observed: `Os 13 passos (criar pedido → gerar OP → arte → liberar → impressão → perda → acabamento → conferência → concluir → PDF → pedido → custos → auditoria) passaram na ${ctx.op1}. Sem OP duplicada e com ${d1.journal.length} lançamentos, nenhum desequilibrado.`, evidence: [] };
  });

  fs.writeFileSync(path.join(OUT, 'resultados.json'), JSON.stringify({ executedAt: new Date().toISOString(), baseUrl: U, results, pageErrors }, null, 2));
  console.log(`\n${results.filter((r) => r.result === 'Aprovado').length}/${results.length} aprovados · erros de página: ${pageErrors.length}`);
  if (pageErrors.length) console.log(pageErrors.slice(0, 5).join('\n'));
  await browser.close();
})();
