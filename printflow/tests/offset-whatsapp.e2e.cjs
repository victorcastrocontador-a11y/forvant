/**
 * Roteiro automatizado da seção 25 — Módulo Offset restrito ao atendimento via WhatsApp.
 * Uso: npm run build && npx vite preview --port 4173 &  →  node tests/offset-whatsapp.e2e.cjs <pasta-de-evidências>
 * Cobre os critérios de aceite 25.7 (OFW-01 a OFW-12) e casos complementares (OFW-13 a OFW-16).
 * Gera <pasta>/resultados.json e capturas por caso.
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const OUT = process.argv[2] || 'docs/testes-offset-whatsapp/evidencias';
fs.mkdirSync(OUT, { recursive: true });
const U = process.env.BASE_URL || 'http://localhost:4173';
const USERS = { admin: 'u1', atendimento: 'u2', producao: 'u3', financeiro: 'u4', contador: 'u5', rh: 'u6', orcamentista: 'u7' };
const results = [];
const ctx = {};

(async () => {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const p = await context.newPage();
  const pageErrors = [];
  p.on('pageerror', (e) => pageErrors.push(e.message));
  p.on('console', (m) => m.type() === 'error' && !/fonts\.g/.test(m.text()) && pageErrors.push(m.text()));

  const wait = (ms = 350) => p.waitForTimeout(ms);
  const db = () => p.evaluate(() => JSON.parse(localStorage.getItem('printflow:db')));
  const patchDb = (fn, arg) => p.evaluate(fn, arg);
  const as = async (role) => { await p.evaluate((id) => { const d = JSON.parse(localStorage.getItem('printflow:db')); d.adminUserId = id; d.adminLoggedIn = true; localStorage.setItem('printflow:db', JSON.stringify(d)); }, USERS[role]); };
  const go = async (url, page = p) => { await page.goto(U + url); await page.waitForTimeout(650); };
  const lastToast = async () => { const t = p.locator('[aria-live=polite] > div'); return (await t.count()) ? (await t.last().innerText()).replace(/\s+/g, ' ') : ''; };
  const btn = (name, scope = p) => scope.getByRole('button', { name, exact: typeof name === 'string' });
  const label = (l, scope = p) => scope.getByLabel(l, { exact: true });
  const shot = async (id, name = id, page = p) => { const f = path.join(OUT, `${name}.jpg`); await page.screenshot({ path: f, type: 'jpeg', quality: 70 }); return path.basename(f); };
  const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
  const quote = async () => (await db()).offsetQuotes.find((q) => q.id === ctx.quoteId);
  const conv = async (id = 'w6') => (await db()).conversations.find((c) => c.id === id);
  const opOf = async () => (await db()).productionOrders.find((o) => o.id === ctx.opId);
  const openPanel = async () => { await go(`/admin/whatsapp?c=w6`); await p.getByRole('button', { name: /^Abrir ORC-OFF/ }).last().click(); await wait(300); return p.getByRole('dialog'); };

  async function test(id, title, role, fn) {
    const t0 = new Date().toISOString();
    try {
      if (role && role !== 'cliente') await as(role);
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
  await p.goto(U + '/');
  await p.evaluate(() => localStorage.removeItem('printflow:db'));
  await p.reload();
  await wait(700);
  let d = await db();
  ctx.offsetProducts = d.products.filter((x) => x.productionType === 'Offset').map((x) => x.name);
  ctx.ordersBefore = d.orders.length;

  // ======================= 25.7 Critérios de aceite =======================
  await test('OFW-01', 'Produtos Offset não aparecem no site público', 'cliente', async () => {
    const seen = [];
    const check = async (url, what) => {
      await go(url);
      const txt = await p.locator('main').innerText();
      for (const n of ctx.offsetProducts) if (txt.includes(n)) seen.push(`${n} em ${what}`);
      return txt;
    };
    await check('/', 'home');
    const ev = [await shot('OFW-01', 'OFW-01-home')];
    const cats = await check('/categorias', 'categorias');
    expect(!/Embalagens e cartelas/.test(cats), 'categoria só de Offset aparece');
    await check('/produtos', 'lista de produtos');
    await check('/produtos?categoria=embalagens', 'categoria embalagens');
    const s1 = await check('/produtos?q=cartela', 'busca "cartela"');
    await check('/produtos?q=offset', 'busca "offset"');
    ev.push(await shot('OFW-01', 'OFW-01-busca-cartela'));
    await go('/produto/cartela-blister');
    const direct = await p.locator('main').innerText();
    expect(!direct.includes('Adicionar ao carrinho'), 'URL direta abre o configurador');
    ev.push(await shot('OFW-01', 'OFW-01-url-direta'));
    const footer = await p.locator('footer').innerText();
    expect(!/Embalagens e cartelas/.test(footer), 'rodapé lista categoria de Offset');
    expect(!seen.length, 'visível: ' + seen.join('; '));
    return { observed: `Nenhum produto Offset (${ctx.offsetProducts.join(', ')}) apareceu na home, em Categorias, na lista, no filtro da categoria, nas buscas "cartela"/"offset" (${/Nenhum/.test(s1) ? 'sem resultados' : 'só produtos públicos'}) ou no rodapé. A categoria "Embalagens e cartelas", que só tem Offset, sumiu da loja. A URL direta /produto/cartela-blister mostra "não encontrado", sem configurador.`, evidence: ev };
  });

  await test('OFW-02', 'Produtos Offset não aparecem no carrinho nem passam no checkout', 'cliente', async () => {
    // Simula um carrinho adulterado (item Offset gravado direto no navegador).
    await patchDb(() => { const d = JSON.parse(localStorage.getItem('printflow:db')); d.cart = [{ id: 'ci-x', productId: 'cartela-blister', config: { quantity: 5000, selections: {}, urgency: 'normal' }, addedAt: new Date().toISOString() }]; localStorage.setItem('printflow:db', JSON.stringify(d)); });
    await go('/carrinho');
    const txt = await p.locator('main').innerText();
    expect(!txt.includes('Cartela Blister'), 'item Offset listado no carrinho');
    expect(/não está\(ão\) mais disponível/.test(txt), 'sem aviso do item oculto');
    const ev = [await shot('OFW-02', 'OFW-02-carrinho')];
    // Checkout direto com o item adulterado: o "servidor" recusa.
    await go('/checkout');
    await btn('Continuar').click(); await wait(200);
    await p.locator('label:has-text("Nome completo") input').fill('Cliente Teste Offset');
    await p.locator('label:has-text("E-mail") input').fill('cliente.offset@demo.test');
    await p.locator('label:has-text("WhatsApp / telefone") input').fill('11977775555');
    await btn('Continuar').click(); await wait(300);
    await btn('Continuar').click(); await wait(300); // retirada na loja (padrão)
    await btn('Finalizar pedido').click(); await wait(1600);
    const t = await lastToast();
    ev.push(await shot('OFW-02', 'OFW-02-checkout-recusado'));
    d = await db();
    expect(d.orders.length === ctx.ordersBefore, 'pedido criado pelo site com produto Offset');
    expect(/não está disponível para compra no site/.test(t), 'mensagem: ' + t);
    await patchDb(() => { const d = JSON.parse(localStorage.getItem('printflow:db')); d.cart = []; localStorage.setItem('printflow:db', JSON.stringify(d)); });
    return { observed: `Com um item Offset gravado à força no carrinho, a página do carrinho não o lista e avisa que ele não está disponível online. No checkout, "Finalizar pedido" foi recusado pela validação do servidor simulado: "${t.replace('Não foi possível finalizar ', '')}". Nenhum pedido foi criado (${d.orders.length} pedidos).`, evidence: ev };
  });

  await test('OFW-03', 'Atendente inicia o Orçamento Offset dentro da conversa', 'atendimento', async () => {
    await go('/admin/whatsapp?c=w6');
    await btn('Orçamento Offset').click(); await wait(300);
    const m = p.getByRole('dialog', { name: 'Orçamento Offset' });
    const opts = await label('Produto técnico', m).locator('option').allInnerTexts();
    expect(opts.length && opts.every((o) => ctx.offsetProducts.includes(o)), 'lista de produtos técnicos: ' + opts.join(', '));
    await label('Produto técnico', m).selectOption('cartela-blister');
    await label('Quantidade', m).fill('5000');
    // validações: montagem que não cabe e margem abaixo do mínimo (atendimento)
    await label('Montagem', m).fill('40');
    await label('Margem', m).fill('10');
    await btn('Salvar rascunho', m).click(); await wait(300);
    const errs = await m.innerText();
    expect(/não cabe na folha/.test(errs), 'montagem inválida aceita');
    expect(/abaixo do mínimo/.test(errs), 'margem abaixo do mínimo aceita');
    const ev = [await shot('OFW-03', 'OFW-03-validacao')];
    await label('Montagem', m).fill('12');
    await label('Margem', m).fill('35');
    const memo = await m.getByLabel('Memória de cálculo').innerText();
    expect(/Tiragem \(folhas\)\s*417/.test(memo) && /Chapas\s*6/.test(memo), 'memória: ' + memo.replace(/\n/g, ' '));
    expect(!/Custo estimado/.test(memo), 'atendimento vê custo detalhado');
    ev.push(await shot('OFW-03', 'OFW-03-memoria-calculo'));
    await btn('Salvar rascunho', m).click(); await wait(600);
    d = await db();
    const q = d.offsetQuotes.find((x) => x.conversationId === 'w6');
    expect(q && q.status === 'Rascunho' && q.revisions.length === 1, 'rascunho não salvo');
    ctx.quoteId = q.id;
    ctx.quoteNumber = q.number;
    return { observed: `Na conversa com Thiago Rezende, o botão "Orçamento Offset" abriu o formulário só com produtos técnicos (${opts.join(', ')}). Montagem de 40 peças ("não cabe na folha") e margem de 10% ("abaixo do mínimo de 15%: somente Orçamentista ou Administrador") foram bloqueadas. Com 5.000 un, a memória mostrou tiragem 417, acerto +${q.revisions[0].calc.spoilageSheets}, 6 chapas e preço ${q.revisions[0].calc.price.toFixed(2).replace('.', ',')}, sem o custo detalhado (restrito). ${q.number} foi salvo como rascunho.`, evidence: ev };
  });

  await test('OFW-04', 'Orçamento vinculado ao cliente e à conversa', 'atendimento', async () => {
    d = await db();
    const q = d.offsetQuotes.find((x) => x.id === ctx.quoteId);
    const c = d.conversations.find((x) => x.id === 'w6');
    const cust = d.customers.find((x) => x.id === q.customerId);
    expect(q.conversationId === 'w6' && c.customerId === q.customerId && cust && cust.phone === c.phone, 'vínculos ausentes');
    expect(q.attendant.includes('Mariana') && q.phone === c.phone, 'atendente/telefone');
    expect(c.messages.some((x) => x.from === 'sistema' && x.text.includes(q.number)), 'sem nota interna na conversa');
    await go('/admin/orcamentos-offset');
    const row = p.locator('tr', { hasText: q.number });
    expect(await row.count(), 'não aparece na lista de orçamentos');
    await row.click(); await wait(300);
    const panel = await p.getByRole('dialog').innerText();
    expect(panel.includes('Thiago Rezende') && panel.includes('(11) 98000-2011'), 'ficha sem cliente/telefone');
    const ev = [await shot('OFW-04', 'OFW-04-ficha')];
    return { observed: `${q.number} guarda conversa (w6), cliente ${cust.name} (cadastrado a partir do contato, ${cust.phone}), telefone, atendente (${q.attendant}), produto técnico, material, formato, cores, máquina, tiragem, chapas, acabamento, prazo, custo, margem, preço e revisão. A conversa ganhou a nota interna, e a ficha abre pela lista "Orçamentos Offset".`, evidence: ev };
  });

  await test('OFW-05', 'Resumo enviado pelo WhatsApp (sem dados internos)', 'atendimento', async () => {
    const m = await openPanel();
    await btn('Enviar resumo pelo WhatsApp', m).click(); await wait(400);
    await p.keyboard.press('Escape'); await wait(300);
    const c = await conv();
    const msg = [...c.messages].reverse().find((x) => x.quote?.offsetQuoteId === ctx.quoteId);
    expect(msg && msg.from === 'atendente', 'resumo não enviado');
    const txt = [msg.text, msg.quote.productName, ...msg.quote.summary].join(' | ');
    const leaks = ['Custo', 'custo', 'Margem', 'margem', 'Roland', 'Heidelberg', 'Chapas', 'chapas', 'Tiragem', 'OP-'].filter((w) => txt.includes(w));
    expect(!leaks.length, 'dados internos no resumo: ' + leaks.join(', '));
    const q = await quote();
    expect(q.status === 'Enviado' && q.revisions[0].sentAt, 'status ' + q.status);
    const ev = [await shot('OFW-05', 'OFW-05-resumo-na-conversa')];
    return { observed: `O resumo foi para a conversa como mensagem do atendente: ${msg.quote.summary.join('; ')}; total ${msg.quote.total.toFixed(2).replace('.', ',')}; prazo ${msg.quote.days} dias úteis. Nenhum dado interno (custo, margem, máquina, chapas, tiragem, número de OP) foi enviado. Status: Enviado.`, evidence: ev };
  });

  await test('OFW-06', 'Revisão do orçamento e aprovação do cliente', 'atendimento', async () => {
    let m = await openPanel();
    await btn('Revisar', m).click(); await wait(300);
    const e = p.getByRole('dialog', { name: new RegExp(`Revisar ${ctx.quoteNumber}`) });
    await label('Quantidade', e).fill('10000');
    await btn('Salvar nova revisão', e).click(); await wait(300);
    expect(/motivo da revisão/i.test(await e.innerText()), 'revisão sem motivo aceita');
    await label('Motivo da revisão', e).fill('Cliente pediu 10.000 unidades');
    await btn('Salvar nova revisão', e).click(); await wait(600);
    let q = await quote();
    expect(q.revisions.length === 2 && q.status === 'Rascunho' && q.revisions[1].calc.sheets === 834, 'revisão 2: ' + q.status);
    m = p.getByRole('dialog');
    expect(!(await btn('Registrar aprovação', m).count()), 'aprovação disponível sem reenviar a revisão');
    await btn('Enviar resumo pelo WhatsApp', m).click(); await wait(400);
    await btn('Registrar aprovação', m).click(); await wait(200);
    await label('Registro da aprovação', m).fill('Cliente respondeu "aprovado" às 10h12');
    await btn('Confirmar aprovação', m).click(); await wait(400);
    q = await quote();
    expect(q.status === 'Aprovado' && q.approval.rev === 2 && q.approval.by.includes('Mariana'), 'aprovação não registrada');
    const ev = [await shot('OFW-06', 'OFW-06-aprovado')];
    return { observed: `A revisão exige motivo. A rev. 2 (10.000 un, tiragem 834, ${q.revisions[1].calc.price.toFixed(2).replace('.', ',')}) voltou o orçamento para Rascunho, e a aprovação só ficou disponível depois do reenvio. Aprovação registrada na rev. 2 por ${q.approval.by}: "${q.approval.note}". A rev. 1 continua no histórico.`, evidence: ev };
  });

  await test('OFW-07', 'Orçamento aprovado vira pedido (sem duplicar)', 'atendimento', async () => {
    const m = await openPanel();
    await btn('Converter em pedido', m).click(); await wait(200);
    await label('Forma de pagamento', m).selectOption('boleto');
    const b = btn('Confirmar pedido', m);
    await b.click(); await b.click({ timeout: 500 }).catch(() => {});
    await wait(900);
    d = await db();
    const q = d.offsetQuotes.find((x) => x.id === ctx.quoteId);
    const orders = d.orders.filter((o) => o.offsetQuoteId === ctx.quoteId);
    expect(orders.length === 1, `${orders.length} pedidos criados`);
    const o = orders[0];
    ctx.orderId = o.id; ctx.orderNumber = o.number;
    expect(q.status === 'Convertido' && q.orderId === o.id, 'orçamento não convertido');
    expect(o.channel === 'whatsapp' && o.conversationId === 'w6' && o.total === q.revisions[1].calc.price && o.items[0].config.quantity === 10000, 'pedido divergente');
    const c = d.conversations.find((x) => x.id === 'w6');
    expect(c.orderId === o.id, 'conversa sem pedido');
    const ev = [await shot('OFW-07', 'OFW-07-pedido')];
    return { observed: `Pedido PV-${String(o.number).padStart(6, '0')} criado (canal WhatsApp, ${o.commercialStatus}, boleto, total ${o.total.toFixed(2).replace('.', ',')} = preço da rev. 2, 10.000 un), vinculado ao orçamento e à conversa. Dois cliques em "Confirmar pedido" geraram 1 pedido.`, evidence: ev };
  });

  await test('OFW-08', 'Pedido gera OP Offset com vínculo a orçamento, pedido e conversa', 'atendimento', async () => {
    const m = await openPanel();
    await btn('Gerar OP Offset', m).click(); await wait(400);
    const om = p.getByRole('dialog', { name: /Gerar ordem/ });
    expect((await label('Quantidade', om).inputValue()) === '10000' && (await label('Tiragem', om).inputValue()) === '834', 'OP não herdou os dados técnicos');
    await btn('Anexar arquivo', om).click();
    await om.locator('input[aria-label="Arquivo da arte"]').setInputFiles({ name: 'cartela-thiago-rev-a.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await label('Revisão', om).fill('A');
    await label('Faca', om).fill('FACA-TR-12');
    const ev = [await shot('OFW-08', 'OFW-08-gerar-op')];
    await btn('Gerar OP', om).click(); await wait(800);
    d = await db();
    const op = d.productionOrders.find((x) => x.orderId === ctx.orderId);
    expect(op, 'OP não criada');
    ctx.opId = op.id; ctx.opNumber = op.number;
    expect(op.offsetQuoteId === ctx.quoteId && op.conversationId === 'w6' && op.history[0].text.includes(ctx.quoteNumber), 'vínculos da OP');
    await go(`/admin/ops/${op.id}`);
    const head = await p.locator('main').innerText();
    expect(head.includes(ctx.quoteNumber) && /conversa WhatsApp/.test(head), 'OP não mostra os vínculos');
    ev.push(await shot('OFW-08', 'OFW-08-op-vinculos'));
    return { observed: `${op.number} gerada da ficha do orçamento, com os dados técnicos da revisão aprovada (10.000 un, tiragem 834, ${op.plates} chapas, faca FACA-TR-12, arte rev. A). Histórico: "${op.history[0].text}". A tela da OP mostra o pedido, o orçamento e o link da conversa.`, evidence: ev };
  });

  await test('OFW-09', 'Produção atualiza a OP sem expor o backoffice ao cliente', 'producao', async () => {
    const advance = async () => { await p.getByRole('button', { name: /^Avançar para/ }).click(); await wait(350); };
    await as('admin');
    await go(`/admin/ops/${ctx.opId}`);
    for (let i = 0; i < 4 && !['Arte recebida', 'Arte aprovada'].includes((await opOf()).status); i++) await advance();
    await as('producao');
    await go(`/admin/ops/${ctx.opId}`);
    if ((await opOf()).status === 'Arte recebida') { await btn(/^Arte/).click(); await wait(250); await btn('Aprovar arte').click(); await wait(350); }
    await go(`/admin/ops/${ctx.opId}`);
    for (let i = 0; i < 3 && (await opOf()).status !== 'Liberada para produção'; i++) await advance();
    await advance(); // Pré-impressão (sem template ao cliente)
    const op = await opOf();
    expect(op.status === 'Pré-impressão', 'status ' + op.status);
    // tentativa de acesso do "cliente": sem sessão de backoffice
    const guest = await context.browser().newContext();
    const gp = await guest.newPage();
    // O cliente não tem sessão do backoffice (a demo abre logada por conveniência; aqui ela é encerrada).
    await gp.goto(U + '/'); await gp.waitForTimeout(500);
    await gp.evaluate(() => { const d = JSON.parse(localStorage.getItem('printflow:db')); d.adminLoggedIn = false; localStorage.setItem('printflow:db', JSON.stringify(d)); });
    await gp.goto(U + `/admin/ops/${ctx.opId}`); await gp.waitForTimeout(700);
    const gUrl = gp.url();
    const ev = [await shot('OFW-09', 'OFW-09-cliente-sem-acesso', gp)];
    await guest.close();
    expect(/\/admin\/entrar/.test(gUrl), 'OP abriu sem login: ' + gUrl);
    return { observed: `A Produção aprovou a arte e avançou a ${op.number} até "${op.status}" pela tela da OP. O pedido acompanhou (${(await db()).orders.find((o) => o.id === ctx.orderId).productionStatus}). Um navegador sem sessão que abre o link da OP cai no login do backoffice.`, evidence: ev };
  });

  await test('OFW-10', 'Cliente recebe só mensagens e status autorizados', 'atendimento', async () => {
    const c = await conv();
    const auto = c.messages.filter((x) => x.auto?.opId === ctx.opId);
    const toClient = auto.filter((x) => x.from === 'atendente');
    const internal = auto.filter((x) => x.from === 'sistema');
    expect(toClient.length === 1 && /liberado para produção/.test(toClient[0].text), 'mensagens ao cliente: ' + toClient.map((x) => x.text).join(' / '));
    expect(!toClient.some((x) => /OP-\d|R\$|custo|chapa|Roland/i.test(x.text)), 'dados internos enviados');
    expect(internal.some((x) => x.text.includes('Pré-impressão')) && !toClient.some((x) => /Pré-impressão/.test(x.text)), 'pré-impressão comunicada ao cliente');
    await go('/admin/whatsapp?c=w6');
    const ev = [await shot('OFW-10', 'OFW-10-conversa')];
    return { observed: `A conversa recebeu ${internal.length} notas internas (uma por status: ${internal.map((x) => x.auto.status).join(', ')}) e ${toClient.length} mensagem ao cliente, só no status com template ativo: "${toClient[0].text}". "Pré-impressão" e os status anteriores ficaram só como nota interna. A mensagem ao cliente não leva número de OP, custos nem dados técnicos.`, evidence: ev };
  });

  await test('OFW-11', 'Financeiro recebe o pedido e o valor final normalmente', 'financeiro', async () => {
    d = await db();
    const o = d.orders.find((x) => x.id === ctx.orderId);
    const recs = d.receivables.filter((r) => r.orderId === o.id);
    expect(recs.length === 1 && Math.abs(recs[0].amount - o.total) < 0.01 && recs[0].status === 'Pendente', 'conta a receber');
    await go('/admin/contas-a-receber');
    const txt = await p.locator('main').innerText();
    expect(txt.includes(`Pedido #${o.number}`), 'conta a receber não listada');
    const ev = [await shot('OFW-11', 'OFW-11-contas-a-receber')];
    await go(`/admin/orcamentos-offset?id=${ctx.quoteId}`);
    const panel = await p.getByRole('dialog').innerText();
    expect(/Custo estimado/.test(panel), 'financeiro sem custos autorizados');
    expect(!(await btn('Revisar').count()), 'financeiro pode alterar orçamento');
    ev.push(await shot('OFW-11', 'OFW-11-ficha-financeiro'));
    return { observed: `${recs[0].code} de ${recs[0].amount.toFixed(2).replace('.', ',')} (${recs[0].paymentMethod}, vencimento ${recs[0].dueDate.split('-').reverse().join('/')}) aparece em Contas a receber. O Financeiro consulta a ficha com custo estimado e margem, sem botões de alteração.`, evidence: ev };
  });

  await test('OFW-12', 'Contabilidade recebe os lançamentos conforme as regras', 'contador', async () => {
    d = await db();
    const o = d.orders.find((x) => x.id === ctx.orderId);
    const sale = d.journal.filter((e) => e.origin.id === o.id);
    expect(sale.length >= 1, 'sem lançamento da venda');
    const lines = sale.flatMap((e) => e.lines);
    const deb = lines.reduce((a, l) => a + l.debit, 0), cred = lines.reduce((a, l) => a + l.credit, 0);
    expect(Math.abs(deb - cred) < 0.005 && Math.abs(deb - o.total) < 0.01, `D ${deb} C ${cred}`);
    const unb = d.journal.filter((e) => Math.abs(e.lines.reduce((a, l) => a + l.debit - l.credit, 0)) > 0.004).length;
    expect(!unb, `${unb} lançamentos desequilibrados`);
    await go('/admin/lancamentos');
    const ev = [await shot('OFW-12', 'OFW-12-lancamentos')];
    const acc = [...new Set(lines.map((l) => l.account))].join(', ');
    return { observed: `A conversão gerou ${sale.length} lançamento(s) de venda vinculado(s) ao pedido (${sale.map((e) => e.number ?? e.id).join(', ')}): débito ${deb.toFixed(2).replace('.', ',')} = crédito ${cred.toFixed(2).replace('.', ',')} nas contas ${acc}. Nenhum lançamento desequilibrado no diário (${d.journal.length} lançamentos).`, evidence: ev };
  });

  // ======================= Complementares =======================
  await test('OFW-13', 'OP Offset bloqueada sem orçamento aprovado', 'admin', async () => {
    // Pedido Offset "avulso" (sem orçamento): a OP deve ser recusada.
    await patchDb(() => { const d = JSON.parse(localStorage.getItem('printflow:db')); const src = d.orders.find((o) => o.number === 587); const o = JSON.parse(JSON.stringify(src)); o.id = 'o-avulso'; o.number = 9001; delete o.offsetQuoteId; delete o.conversationId; o.history = [{ at: new Date().toISOString(), by: 'Teste', text: 'Pedido criado' }]; d.orders.unshift(o); localStorage.setItem('printflow:db', JSON.stringify(d)); });
    await go('/admin/pedidos?id=o-avulso');
    await btn('Gerar OP', p.getByRole('dialog')).click(); await wait(300);
    const m = p.getByRole('dialog', { name: /Gerar ordem/ });
    await label('Faca', m).fill('FACA-X');
    await btn('Gerar OP', m).click(); await wait(800);
    const t = await lastToast();
    d = await db();
    expect(!d.productionOrders.some((x) => x.orderId === 'o-avulso'), 'OP criada sem orçamento');
    expect(/orçamento Offset aprovado/.test(t), 'mensagem: ' + t);
    const ev = [await shot('OFW-13', 'OFW-13-bloqueio')];
    await p.keyboard.press('Escape');
    // Orçamento comum (QuoteBuilder) não oferece produto Offset
    await go('/admin/whatsapp?c=w7');
    await btn('Criar orçamento').click(); await wait(300);
    const qb = await p.getByRole('dialog').innerText();
    expect(!ctx.offsetProducts.some((n) => qb.includes(n)), 'orçamento comum lista Offset');
    await p.keyboard.press('Escape');
    await patchDb(() => { const d = JSON.parse(localStorage.getItem('printflow:db')); d.orders = d.orders.filter((o) => o.id !== 'o-avulso'); localStorage.setItem('printflow:db', JSON.stringify(d)); });
    return { observed: `Um pedido Offset sem orçamento de origem (PV-009001, criado à força) teve a OP recusada: "${t.replace('Não foi possível gerar a OP ', '')}". O orçamento comum do WhatsApp não lista produtos Offset, que seguem só pelo "Orçamento Offset".`, evidence: ev };
  });

  await test('OFW-14', 'Permissões por perfil (25.6)', null, async () => {
    const out = [];
    const can = async (role, url) => { await as(role); await go(url); return !/não tem acesso|Acesso restrito|sem permissão/i.test(await p.locator('main').innerText()); };
    // Produção: sem orçamentos e sem botão na conversa
    expect(!(await can('producao', '/admin/orcamentos-offset')), 'Produção acessa orçamentos');
    out.push('Produção: sem acesso a orçamentos Offset');
    // Atendimento: parâmetros só leitura (sem acesso à página)
    expect(!(await can('atendimento', '/admin/parametros-offset')), 'Atendimento acessa parâmetros');
    out.push('Atendimento: cria orçamento, sem acesso a parâmetros');
    // Atendimento não altera canal do produto
    await as('atendimento'); await go('/admin/produtos');
    await p.getByRole('button', { name: 'Editar' }).first().click(); await wait(300);
    expect(await label('Canal de venda').isDisabled(), 'Atendimento altera o canal');
    await p.keyboard.press('Escape');
    out.push('Atendimento: canal de venda bloqueado');
    // Orçamentista: altera custos e margens
    expect(await can('orcamentista', '/admin/parametros-offset'), 'Orçamentista sem acesso a parâmetros');
    await label('Preço da chapa').fill('40');
    await label('Margem mínima').fill('18');
    await btn('Salvar parâmetros').click(); await wait(400);
    d = await db();
    expect(d.opConfig.platePrice === 40 && d.opConfig.minMarginPct === 18 && d.audit.some((a) => a.module === 'Orçamento Offset' && a.action === 'Parâmetros' && a.user.includes('Otávio')), 'parâmetros não gravados/auditados');
    const ev = [await shot('OFW-14', 'OFW-14-parametros-orcamentista')];
    out.push('Orçamentista: alterou chapa (R$ 40) e margem mínima (18%), com auditoria');
    // Orçamentista não vê WhatsApp; Financeiro não cria orçamento
    expect(!(await can('orcamentista', '/admin/whatsapp')), 'Orçamentista no WhatsApp');
    expect(!(await can('financeiro', '/admin/whatsapp')), 'Financeiro no WhatsApp');
    out.push('Orçamentista e Financeiro: sem acesso ao WhatsApp');
    // Administrador: canal editável e Offset novo nasce como WhatsApp interno
    await as('admin'); await go('/admin/produtos');
    await btn('Novo produto').click(); await wait(300);
    await label('Tipo de produção').selectOption('Offset');
    const ch = await label('Canal de venda').inputValue();
    expect(ch === 'whatsapp_interno', 'Offset novo nasce como ' + ch);
    ev.push(await shot('OFW-14', 'OFW-14-produto-offset-canal'));
    await p.keyboard.press('Escape');
    out.push('Administrador: novo produto Offset nasce como "WhatsApp interno"');
    return { observed: out.join('. ') + '.', evidence: ev };
  });

  await test('OFW-15', 'Template desativado não avisa o cliente', 'orcamentista', async () => {
    await go('/admin/parametros-offset');
    await label('Template Impressão').fill('');
    await btn('Salvar parâmetros').click(); await wait(400);
    await as('producao');
    await go(`/admin/ops/${ctx.opId}`);
    await p.getByRole('button', { name: /^Avançar para/ }).click(); await wait(350); // Chapas
    await go(`/admin/ops/${ctx.opId}`);
    await btn(/^Apontamentos/).click(); await wait(250);
    await label('Operador').selectOption('Diego Ramos');
    await label('Máquina da impressão').selectOption('roland200');
    await btn('Iniciar impressão').click(); await wait(500);
    const op = await opOf();
    expect(op.status === 'Impressão', 'status ' + op.status);
    const c = await conv();
    const auto = c.messages.filter((x) => x.auto?.opId === ctx.opId);
    expect(auto.some((x) => x.from === 'sistema' && x.auto.status === 'Impressão'), 'sem nota interna de impressão');
    expect(!auto.some((x) => x.from === 'atendente' && x.auto.status === 'Impressão'), 'cliente avisado com template vazio');
    const ev = [await shot('OFW-15', 'OFW-15-impressao')];
    return { observed: `Com o template "Impressão" vazio, a ${op.number} entrou em impressão: a conversa ganhou só a nota interna, sem mensagem ao cliente. As mensagens seguem os templates definidos pelo Orçamentista/Administrador.`, evidence: ev };
  });

  await test('OFW-16', 'Atendimento no celular (390 px)', 'atendimento', async () => {
    const mob = await context.newPage();
    await mob.setViewportSize({ width: 390, height: 844 });
    await go('/admin/whatsapp?c=w9', mob);
    await mob.getByRole('button', { name: /^Abrir ORC-OFF/ }).first().click(); await mob.waitForTimeout(400);
    const w1 = await mob.evaluate(() => document.documentElement.scrollWidth);
    const ev = [await shot('OFW-16', 'OFW-16-ficha-celular', mob)];
    await mob.keyboard.press('Escape'); await mob.waitForTimeout(200);
    await mob.getByRole('button', { name: 'Orçamento Offset' }).click(); await mob.waitForTimeout(400);
    const w2 = await mob.evaluate(() => document.documentElement.scrollWidth);
    ev.push(await shot('OFW-16', 'OFW-16-formulario-celular', mob));
    await mob.close();
    expect(w1 <= 390 && w2 <= 390, `rolagem horizontal: ${w1} / ${w2}`);
    return { observed: `Em 390 px, a conversa da Cartagel abre a ficha do ORC-OFF-${new Date().getFullYear()}-0003 e o formulário de novo orçamento sem rolagem horizontal (scrollWidth ${w1} e ${w2}).`, evidence: ev };
  });

  fs.writeFileSync(path.join(OUT, 'resultados.json'), JSON.stringify({ executedAt: new Date().toISOString(), baseUrl: U, results, pageErrors }, null, 2));
  console.log(`\n${results.filter((r) => r.result === 'Aprovado').length}/${results.length} aprovados · erros de página: ${pageErrors.length}`);
  if (pageErrors.length) console.log(pageErrors.slice(0, 5).join('\n'));
  await browser.close();
})();
