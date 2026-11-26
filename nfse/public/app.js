// Forvant NFS-e: interface web (sem framework).
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const moeda = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBR = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '-');
const dataHoraBR = (d) => (d ? new Date(d).toLocaleString('pt-BR') : '-');
const digitos = (v) => String(v || '').replace(/\D/g, '');
function docFmt(d) {
  const s = digitos(d);
  if (s.length === 14) return s.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (s.length === 11) return s.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return s;
}
const hojeBR = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);

const ROTULO_STATUS = { autorizada: 'Autorizada', rejeitada: 'Rejeitada', pendente: 'Pendente', processando: 'Processando', cancelada: 'Cancelada' };
const ROTULO_AMB = { simulacao: 'Simulação', homologacao: 'Homologação', producao: 'Produção' };
const selo = (s, rot) => `<span class="selo ${esc(s)}">${esc(rot || ROTULO_STATUS[s] || ROTULO_AMB[s] || s)}</span>`;

const estado = { usuario: null, empresas: [], empresaId: null };
const lembrar = {
  get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* sem armazenamento */ } },
};

async function api(metodo, url, corpo, { form } = {}) {
  const r = await fetch(`/api${url}`, {
    method: metodo,
    headers: corpo && !form ? { 'Content-Type': 'application/json' } : {},
    body: form || (corpo ? JSON.stringify(corpo) : undefined),
    credentials: 'same-origin',
  });
  const dados = r.headers.get('content-type')?.includes('json') ? await r.json() : await r.text();
  if (r.status === 401 && !url.startsWith('/auth/')) {
    estado.usuario = null;
    telaEntrada();
    throw new Error('Sessão expirada');
  }
  if (!r.ok) {
    const e = new Error(dados?.erro || 'Erro inesperado');
    e.detalhes = dados?.detalhes;
    throw e;
  }
  return dados;
}

function aviso(msg) {
  const el = $('#aviso');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(aviso.t);
  aviso.t = setTimeout(() => (el.hidden = true), 3500);
}

function erroHtml(e) {
  const lista = e.detalhes && e.detalhes.length > 1 ? `<ul>${e.detalhes.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : '';
  return `<div class="caixa-msg erro">${lista ? 'Corrija os campos:' : esc(e.message)}${lista}</div>`;
}

function abrirModal(html) {
  const m = $('#modal');
  $('.modal-caixa', m).innerHTML = html;
  m.hidden = false;
  // Atenção: um handler onclick que devolve false cancela o clique; por isso o corpo em bloco.
  m.onclick = (ev) => {
    if (ev.target === m) fecharModal();
  };
  $('.modal-caixa [autofocus]', m)?.focus();
  return $('.modal-caixa', m);
}
const fecharModal = () => ($('#modal').hidden = true);
document.addEventListener('keydown', (e) => e.key === 'Escape' && fecharModal());

function lerForm(form) {
  const o = {};
  for (const el of form.elements) {
    if (!el.name || el.disabled) continue;
    if (el.type === 'checkbox') o[el.name] = el.checked;
    else if (el.type === 'file') continue;
    else o[el.name] = el.value.trim();
  }
  return o;
}

async function comBotao(botao, fn) {
  const texto = botao.textContent;
  botao.disabled = true;
  botao.textContent = 'Aguarde...';
  try {
    return await fn();
  } finally {
    botao.disabled = false;
    botao.textContent = texto;
  }
}

// ------------------------------------------------------------------ Campos de endereço

function camposEndereco(v = {}) {
  return `
    <label>CEP<input name="cep" value="${esc(v.cep)}" inputmode="numeric" maxlength="9" data-cep></label>
    <label class="duplo sugestoes">Município
      <input data-municipio-busca value="${esc(v.municipio_rotulo || '')}" placeholder="Digite o nome da cidade" autocomplete="off">
      <input type="hidden" name="codigo_municipio" value="${esc(v.codigo_municipio)}">
    </label>
    <label class="duplo">Logradouro<input name="logradouro" value="${esc(v.logradouro)}"></label>
    <label>Número<input name="numero" value="${esc(v.numero)}"></label>
    <label>Complemento<input name="complemento" value="${esc(v.complemento)}"></label>
    <label>Bairro<input name="bairro" value="${esc(v.bairro)}"></label>`;
}

async function rotuloMunicipio(codigo) {
  if (!codigo) return '';
  const [m] = await api('GET', `/municipios?q=${codigo}`).catch(() => []);
  return m ? `${m.nome} - ${m.uf}` : codigo;
}

function ligarEndereco(raiz) {
  const busca = $('[data-municipio-busca]', raiz);
  const codigo = $('[name=codigo_municipio]', raiz);
  if (busca) {
    let lista;
    busca.addEventListener('input', async () => {
      codigo.value = '';
      const q = busca.value.trim();
      lista?.remove();
      if (q.length < 2) return;
      const itens = await api('GET', `/municipios?q=${encodeURIComponent(q)}`);
      lista?.remove();
      lista = document.createElement('ul');
      lista.innerHTML = itens.map((m) => `<li data-c="${m.codigo}">${esc(m.nome)} - ${m.uf}</li>`).join('') || '<li>Nenhum município encontrado</li>';
      busca.parentElement.appendChild(lista);
      lista.onclick = (ev) => {
        const li = ev.target.closest('li[data-c]');
        if (!li) return;
        codigo.value = li.dataset.c;
        busca.value = li.textContent;
        lista.remove();
      };
    });
    busca.addEventListener('blur', () => setTimeout(() => lista?.remove(), 200));
  }
  const cep = $('[data-cep]', raiz);
  cep?.addEventListener('blur', async () => {
    const c = digitos(cep.value);
    if (c.length !== 8) return;
    try {
      const r = await fetch(`https://viacep.com.br/ws/${c}/json/`).then((x) => x.json());
      if (r.erro) return;
      const f = cep.form;
      if (r.logradouro && !f.logradouro.value) f.logradouro.value = r.logradouro;
      if (r.bairro && !f.bairro.value) f.bairro.value = r.bairro;
      if (r.ibge) {
        codigo.value = r.ibge;
        busca.value = `${r.localidade} - ${r.uf}`;
      }
    } catch {
      /* consulta de CEP é só uma ajuda */
    }
  });
}

async function consultarCnpj(form) {
  const cnpj = digitos(form.documento.value);
  if (cnpj.length !== 14) return;
  try {
    const r = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`);
    if (!r.ok) return;
    const d = await r.json();
    const preencher = (campo, valor) => form[campo] && !form[campo].value && valor && (form[campo].value = valor);
    preencher('nome', d.razao_social);
    preencher('razao_social', d.razao_social);
    preencher('nome_fantasia', d.nome_fantasia);
    preencher('cep', d.cep);
    preencher('logradouro', [d.descricao_tipo_de_logradouro, d.logradouro].filter(Boolean).join(' '));
    preencher('numero', d.numero);
    preencher('complemento', d.complemento);
    preencher('bairro', d.bairro);
    preencher('email', d.email?.toLowerCase());
    preencher('telefone', digitos(d.ddd_telefone_1));
    if (d.codigo_municipio_ibge && !form.codigo_municipio.value) {
      form.codigo_municipio.value = d.codigo_municipio_ibge;
      $('[data-municipio-busca]', form).value = `${d.municipio} - ${d.uf}`;
    }
    aviso('Dados preenchidos a partir da Receita Federal');
  } catch {
    /* consulta é só uma ajuda */
  }
}

// ------------------------------------------------------------------ Entrada (login e cadastro)

function telaEntrada(modo = 'login') {
  const cadastro = modo === 'cadastro';
  $('#app').innerHTML = `
    <div class="entrada"><div class="cartao">
      <h1>Forvant <span style="color:var(--marca)">NFS-e</span></h1>
      <p class="suave">${cadastro ? 'Crie a conta do seu escritório ou empresa.' : 'Emissão de nota fiscal de serviço pelo padrão nacional.'}</p>
      <form>
        ${cadastro ? '<label>Nome do escritório ou empresa<input name="conta" required></label><label>Seu nome<input name="nome" required></label>' : ''}
        <label>E-mail<input name="email" type="email" autocomplete="username" required autofocus></label>
        <label>Senha<input name="senha" type="password" autocomplete="${cadastro ? 'new-password' : 'current-password'}" minlength="${cadastro ? 8 : 1}" required></label>
        <div class="msg"></div>
        <button class="primario">${cadastro ? 'Criar conta' : 'Entrar'}</button>
      </form>
      <p class="pequeno" style="margin-top:14px">${cadastro ? '<a href="#" data-modo="login">Já tenho conta</a>' : '<a href="#" data-modo="cadastro">Criar uma conta</a>'}</p>
    </div></div>`;
  $('[data-modo]').onclick = (e) => {
    e.preventDefault();
    telaEntrada(e.target.dataset.modo);
  };
  const form = $('.entrada form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    try {
      await comBotao($('button', form), () => api('POST', cadastro ? '/auth/cadastro' : '/auth/login', lerForm(form)));
      await iniciar();
    } catch (err) {
      $('.msg', form).innerHTML = erroHtml(err);
    }
  };
}

// ------------------------------------------------------------------ Estrutura

const PAGINAS = [
  ['painel', 'Painel'],
  ['notas', 'Notas fiscais'],
  ['tomadores', 'Tomadores'],
  ['servicos', 'Serviços'],
  ['empresas', 'Empresas'],
  ['usuarios', 'Usuários'],
  ['conta', 'Minha conta'],
];

const empresaAtual = () => estado.empresas.find((e) => e.id === estado.empresaId);

function estrutura() {
  $('#app').innerHTML = `
    <div class="layout">
      <nav class="menu">
        <div class="logo">Forvant <span>NFS-e</span></div>
        ${PAGINAS.map(([id, nome]) => `<a href="#/${id}" data-pag="${id}">${nome}</a>`).join('')}
        <div class="rodape">${esc(estado.usuario.conta_nome)}<br>${esc(estado.usuario.nome)} · <a href="#" id="sair">Sair</a></div>
      </nav>
      <main class="conteudo" id="pagina"></main>
    </div>`;
  $('#sair').onclick = async (e) => {
    e.preventDefault();
    await api('POST', '/auth/logout');
    telaEntrada();
  };
}

function seletorEmpresa() {
  if (!estado.empresas.length) return '';
  const e = empresaAtual();
  return `<label style="min-width:260px">Empresa emissora
    <select id="troca-empresa">${estado.empresas.map((x) => `<option value="${x.id}" ${x.id === estado.empresaId ? 'selected' : ''}>${esc(x.nome_fantasia || x.razao_social)} (${docFmt(x.documento)})</option>`).join('')}</select>
  </label>${e ? selo(e.ambiente) : ''}`;
}
function ligarSeletor() {
  const s = $('#troca-empresa');
  if (s)
    s.onchange = () => {
      estado.empresaId = Number(s.value);
      lembrar.set('empresa', s.value);
      rotear();
    };
}

function semEmpresa() {
  return `<div class="cartao"><h2>Cadastre a primeira empresa</h2><p>Para emitir notas, cadastre a empresa prestadora do serviço (CNPJ, município e regime tributário).</p>
    ${estado.usuario.papel === 'admin' ? '<a class="botao primario" href="#/empresas/nova">Cadastrar empresa</a>' : '<p class="suave">Peça a um administrador da conta para cadastrar a empresa.</p>'}</div>`;
}

async function rotear() {
  if (!estado.usuario) return;
  const [pag, sub] = location.hash.replace(/^#\/?/, '').split('/');
  const atual = PAGINAS.some(([id]) => id === pag) ? pag : 'painel';
  $$('.menu a[data-pag]').forEach((a) => a.classList.toggle('ativo', a.dataset.pag === atual));
  const el = $('#pagina');
  el.innerHTML = '<p class="suave">Carregando...</p>';
  fecharModal();
  try {
    await ({ painel: telaPainel, notas: telaNotas, tomadores: telaTomadores, servicos: telaServicos, empresas: telaEmpresas, usuarios: telaUsuarios, conta: telaConta })[atual](el, sub);
  } catch (e) {
    el.innerHTML = erroHtml(e);
  }
}

// ------------------------------------------------------------------ Painel

async function telaPainel(el) {
  if (!estado.empresas.length) return (el.innerHTML = `<h1>Painel</h1>${semEmpresa()}`);
  const p = await api('GET', `/painel?empresa=${estado.empresaId}`);
  const max = Math.max(1, ...p.meses.map((m) => m.total));
  const e = empresaAtual();
  el.innerHTML = `
    <div class="topo"><h1 style="margin:0">Painel</h1><span class="espaco"></span>${seletorEmpresa()}<a class="botao primario" href="#/notas/nova">Emitir nota</a></div>
    ${e.ambiente === 'simulacao' ? '<div class="caixa-msg alerta">Esta empresa está em <b>simulação</b>: as notas não são enviadas ao governo e não têm valor fiscal. Quando estiver pronto, envie o certificado A1 e mude para homologação em <a href="#/empresas">Empresas</a>.</div>' : ''}
    ${p.certificadosVencendo.map((c) => `<div class="caixa-msg ${new Date(c.cert_validade) < new Date() ? 'erro' : 'alerta'}">Certificado de <b>${esc(c.razao_social)}</b> ${new Date(c.cert_validade) < new Date() ? 'venceu' : 'vence'} em ${dataBR(c.cert_validade)}.</div>`).join('')}
    <div class="indicadores">
      <div class="indicador"><div class="suave pequeno">Faturado no mês</div><div class="valor">${moeda(p.mes.faturado)}</div></div>
      <div class="indicador"><div class="suave pequeno">Notas autorizadas</div><div class="valor">${p.mes.autorizadas}</div></div>
      <div class="indicador"><div class="suave pequeno">Rejeitadas</div><div class="valor">${p.mes.rejeitadas}</div></div>
      <div class="indicador"><div class="suave pequeno">Pendentes</div><div class="valor">${p.mes.pendentes}</div></div>
      <div class="indicador"><div class="suave pequeno">Canceladas</div><div class="valor">${p.mes.canceladas}</div></div>
    </div>
    <div class="cartao"><h2>Faturamento dos últimos 12 meses</h2>
      ${p.meses.length ? `<div class="barras">${p.meses.map((m) => `<div class="col" title="${moeda(m.total)} em ${m.qtd} nota(s)"><div class="barra" style="height:${(m.total / max) * 100}%"></div><span class="rot">${m.mes.slice(5)}/${m.mes.slice(2, 4)}</span></div>`).join('')}</div>` : '<p class="suave">Sem notas autorizadas em homologação ou produção ainda. Notas de simulação não entram nos indicadores.</p>'}
    </div>`;
  ligarSeletor();
}

// ------------------------------------------------------------------ Notas

async function telaNotas(el, sub) {
  if (!estado.empresas.length) return (el.innerHTML = `<h1>Notas fiscais</h1>${semEmpresa()}`);
  if (sub === 'nova') return telaNovaNota(el);
  const filtros = telaNotas.filtros || (telaNotas.filtros = { status: '', q: '', de: '', ate: '', pagina: 1 });
  el.innerHTML = `
    <div class="topo"><h1 style="margin:0">Notas fiscais</h1><span class="espaco"></span>${seletorEmpresa()}<a class="botao primario" href="#/notas/nova">Emitir nota</a></div>
    <div class="cartao">
      <form class="grade" id="filtros">
        <label>Buscar<input name="q" value="${esc(filtros.q)}" placeholder="Tomador, CNPJ, número ou descrição"></label>
        <label>Situação<select name="status"><option value="">Todas</option>${Object.entries(ROTULO_STATUS).map(([k, v]) => `<option value="${k}" ${filtros.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label>Competência de<input type="date" name="de" value="${esc(filtros.de)}"></label>
        <label>até<input type="date" name="ate" value="${esc(filtros.ate)}"></label>
      </form>
      <div id="lista-notas" class="rolagem"></div>
    </div>`;
  ligarSeletor();
  const form = $('#filtros');
  let t;
  form.oninput = () => {
    clearTimeout(t);
    t = setTimeout(() => {
      Object.assign(filtros, lerForm(form), { pagina: 1 });
      carregar();
    }, 300);
  };
  async function carregar() {
    const qs = new URLSearchParams({ empresa: estado.empresaId, ...Object.fromEntries(Object.entries(filtros).filter(([, v]) => v)) });
    const r = await api('GET', `/notas?${qs}`);
    const paginas = Math.max(1, Math.ceil(r.total / 50));
    $('#lista-notas').innerHTML = r.notas.length
      ? `<table class="tabela"><thead><tr><th>Nº NFS-e</th><th>DPS</th><th>Competência</th><th>Tomador</th><th class="num">Valor</th><th>Situação</th></tr></thead><tbody>
        ${r.notas.map((n) => `<tr class="clicavel" data-id="${n.id}"><td>${esc(n.numero_nfse || '-')}</td><td>${esc(n.serie)}/${n.ndps}</td><td>${dataBR(n.competencia)}</td><td>${esc(n.tomador_nome || 'Não identificado')}<div class="suave pequeno">${docFmt(n.tomador_documento)}</div></td><td class="num">${moeda(n.valor_servico)}</td><td>${selo(n.status)} ${n.ambiente !== 'producao' ? selo(n.ambiente) : ''}</td></tr>`).join('')}
        </tbody></table>
        <div class="topo" style="margin-top:12px"><span class="suave pequeno">${r.total} nota(s) · autorizadas somam ${moeda(r.somaAutorizadas)}</span><span class="espaco"></span>
          ${paginas > 1 ? `<button data-pg="-1" ${filtros.pagina <= 1 ? 'disabled' : ''}>Anterior</button><span class="pequeno">Página ${filtros.pagina} de ${paginas}</span><button data-pg="1" ${filtros.pagina >= paginas ? 'disabled' : ''}>Próxima</button>` : ''}</div>`
      : '<p class="suave">Nenhuma nota encontrada.</p>';
    $$('#lista-notas tr[data-id]').forEach((tr) => (tr.onclick = () => detalheNota(tr.dataset.id, carregar)));
    $$('#lista-notas [data-pg]').forEach((b) => (b.onclick = () => { filtros.pagina += Number(b.dataset.pg); carregar(); }));
  }
  await carregar();
}

async function detalheNota(id, aoMudar) {
  const n = await api('GET', `/notas/${id}`);
  const e = n.dados?.entrada || {};
  const caixa = abrirModal(`
    <div class="topo"><h2 style="margin:0">NFS-e ${esc(n.numero_nfse || '(sem número)')}</h2>${selo(n.status)}${selo(n.ambiente)}<span class="espaco"></span><button data-fechar>Fechar</button></div>
    ${n.erros?.length && n.status !== 'autorizada' ? `<div class="caixa-msg ${n.status === 'pendente' ? 'alerta' : 'erro'}">${n.status === 'pendente' ? 'A Sefin não respondeu. Use "Verificar situação" para consultar se a nota foi gerada.' : 'A Sefin recusou a nota:'}<ul>${n.erros.map((x) => `<li>${x.codigo ? `<b>${esc(x.codigo)}</b> ` : ''}${esc(x.descricao)}${x.complemento ? ` (${esc(x.complemento)})` : ''}</li>`).join('')}</ul></div>` : ''}
    ${n.alertas?.length ? `<div class="caixa-msg alerta">Alertas da Sefin:<ul>${n.alertas.map((x) => `<li>${esc(x.codigo)} ${esc(x.descricao)}</li>`).join('')}</ul></div>` : ''}
    ${n.cancel_motivo ? `<div class="caixa-msg alerta">Cancelada em ${dataHoraBR(n.cancelada_em)}. ${esc(n.cancel_motivo)}</div>` : ''}
    <div class="resumo">
      <div><span class="suave pequeno">Tomador</span><b>${esc(n.tomador_nome || 'Não identificado')}</b></div>
      <div><span class="suave pequeno">Competência</span><b>${dataBR(n.competencia)}</b></div>
      <div><span class="suave pequeno">Valor do serviço</span><b>${moeda(n.valor_servico)}</b></div>
      <div><span class="suave pequeno">Valor líquido</span><b>${moeda(n.valor_liquido)}</b></div>
      <div><span class="suave pequeno">DPS</span><b>${esc(n.serie)}/${n.ndps}</b></div>
      <div><span class="suave pequeno">${n.emitida_em ? 'Emitida em' : 'Criada em'}</span><b>${dataHoraBR(n.emitida_em || n.criado_em)}</b></div>
    </div>
    ${n.chave ? `<p class="pequeno"><span class="suave">Chave de acesso</span><br><code>${esc(n.chave)}</code></p>` : ''}
    <p style="white-space:pre-wrap">${esc(n.descricao)}</p>
    <div class="acoes">
      ${n.chave ? `<a class="botao" href="/api/notas/${n.id}/danfse" target="_blank" rel="noopener">DANFSe (imprimir)</a>` : ''}
      ${n.chave && n.ambiente !== 'simulacao' ? `<a class="botao" href="/api/notas/${n.id}/danfse.pdf">DANFSe oficial (PDF)</a>` : ''}
      ${n.chave ? `<a class="botao" href="/api/notas/${n.id}/xml?tipo=nfse">XML da NFS-e</a>` : ''}
      <a class="botao" href="/api/notas/${n.id}/xml?tipo=dps">XML da DPS</a>
      ${n.status === 'cancelada' ? `<a class="botao" href="/api/notas/${n.id}/xml?tipo=evento">XML do cancelamento</a>` : ''}
      ${['pendente', 'processando'].includes(n.status) ? '<button class="primario" data-verificar>Verificar situação</button>' : ''}
      <button data-duplicar>${n.status === 'rejeitada' ? 'Corrigir e emitir de novo' : 'Emitir outra igual'}</button>
      ${n.status === 'autorizada' ? '<button class="perigo" data-cancelar>Cancelar NFS-e</button>' : ''}
    </div>
    <div class="msg"></div>`);
  $('[data-fechar]', caixa).onclick = fecharModal;
  $('[data-duplicar]', caixa).onclick = () => {
    telaNovaNota.base = { ...e, tomadorId: n.tomador_id };
    location.hash = '#/notas/nova';
  };
  const verificar = $('[data-verificar]', caixa);
  if (verificar)
    verificar.onclick = () =>
      comBotao(verificar, async () => {
        try {
          await api('POST', `/notas/${n.id}/verificar`);
          await detalheNota(n.id, aoMudar);
          aoMudar?.();
        } catch (err) {
          $('.msg', caixa).innerHTML = erroHtml(err);
        }
      });
  const cancelar = $('[data-cancelar]', caixa);
  if (cancelar) cancelar.onclick = () => formCancelamento(n, aoMudar);
}

function formCancelamento(n, aoMudar) {
  const caixa = abrirModal(`
    <h2>Cancelar NFS-e ${esc(n.numero_nfse)}</h2>
    <p class="suave">O cancelamento é registrado na Sefin Nacional e não pode ser desfeito. Alguns municípios limitam o prazo de cancelamento; depois dele é preciso pedir à prefeitura.</p>
    <form class="grade">
      <label class="largo">Motivo<select name="cMotivo" required><option value="1">Erro na emissão</option><option value="2">Serviço não prestado</option><option value="9">Outros</option></select></label>
      <label class="largo">Justificativa (mínimo de 15 caracteres)<textarea name="xMotivo" minlength="15" maxlength="255" required autofocus></textarea></label>
      <div class="largo msg"></div>
      <div class="acoes largo"><button class="perigo">Confirmar cancelamento</button><button type="button" data-voltar>Voltar</button></div>
    </form>`);
  $('[data-voltar]', caixa).onclick = () => detalheNota(n.id, aoMudar);
  const form = $('form', caixa);
  form.onsubmit = (ev) => {
    ev.preventDefault();
    comBotao($('button', form), async () => {
      try {
        await api('POST', `/notas/${n.id}/cancelar`, lerForm(form));
        aviso('NFS-e cancelada');
        aoMudar?.();
        await detalheNota(n.id, aoMudar);
      } catch (err) {
        $('.msg', form).innerHTML = erroHtml(err);
      }
    });
  };
}

async function telaNovaNota(el) {
  const emp = empresaAtual();
  const [tomadores, servicos] = await Promise.all([api('GET', `/empresas/${emp.id}/tomadores`), api('GET', `/empresas/${emp.id}/servicos`)]);
  const base = telaNovaNota.base || {};
  telaNovaNota.base = null;
  const sn = emp.op_simp_nac === 3;
  el.innerHTML = `
    <div class="topo"><h1 style="margin:0">Emitir NFS-e</h1><span class="espaco"></span>${seletorEmpresa()}</div>
    ${emp.ambiente === 'simulacao' ? '<div class="caixa-msg alerta">Modo <b>simulação</b>: a nota não será enviada ao governo.</div>' : ''}
    ${emp.ambiente === 'producao' ? '<div class="caixa-msg ok">Ambiente de <b>produção</b>: a nota terá validade fiscal.</div>' : ''}
    <form class="cartao" id="form-nota">
      <div class="grade">
        <label class="duplo">Tomador do serviço
          <select name="tomadorId"><option value="">Não identificado (consumidor sem CPF)</option>${tomadores.map((t) => `<option value="${t.id}" ${Number(base.tomadorId) === t.id ? 'selected' : ''}>${esc(t.nome)} - ${docFmt(t.documento)}</option>`).join('')}</select>
        </label>
        <div style="display:flex;align-items:flex-end"><button type="button" id="novo-tomador">+ Novo tomador</button></div>
        <label>Serviço cadastrado
          <select id="servico"><option value="">Preencher manualmente</option>${servicos.map((s) => `<option value="${s.id}">${esc(s.nome)}</option>`).join('')}</select>
        </label>
        <label>Código de tributação nacional<input name="cTribNac" value="${esc(base.cTribNac)}" placeholder="Ex.: 170101" maxlength="8" required></label>
        <label>Código NBS<input name="cNBS" value="${esc(base.cNBS)}" placeholder="9 dígitos (opcional)" maxlength="11"></label>
        <label>Código municipal<input name="cTribMun" value="${esc(base.cTribMun)}" placeholder="Se o município exigir" maxlength="3"></label>
        <label>Competência<input type="date" name="competencia" value="${esc(base.competencia || hojeBR())}" required></label>
        <label>Valor do serviço (R$)<input name="valor" value="${esc(base.valor)}" inputmode="decimal" placeholder="0,00" required></label>
        <label class="largo">Descrição do serviço<textarea name="descricao" maxlength="2000" required>${esc(base.descricao)}</textarea></label>
        <label class="check"><input type="checkbox" name="issRetido" ${base.issRetido ? 'checked' : ''}> ISS retido pelo tomador</label>
        <label>Alíquota do ISS (%)<input name="aliquota" value="${esc(base.aliquota)}" inputmode="decimal" placeholder="${sn ? 'Obrigatória se houver retenção' : 'Definida pelo município'}"></label>
      </div>
      <details ${base.retIRRF || base.retCSLL || base.retCP || base.piscofins?.CST ? 'open' : ''}><summary>Retenções federais e descontos</summary>
        <div class="grade">
          <label>IRRF retido (R$)<input name="retIRRF" value="${esc(base.retIRRF)}" inputmode="decimal"></label>
          <label>CSLL retida (R$)<input name="retCSLL" value="${esc(base.retCSLL)}" inputmode="decimal"></label>
          <label>INSS retido (R$)<input name="retCP" value="${esc(base.retCP)}" inputmode="decimal"></label>
          <label>Desconto incondicionado (R$)<input name="descontoIncond" value="${esc(base.descontoIncond)}" inputmode="decimal"></label>
          <label>Desconto condicionado (R$)<input name="descontoCond" value="${esc(base.descontoCond)}" inputmode="decimal"></label>
          <label>CST PIS/COFINS<select name="pcCST"><option value="">Não informar</option>${['01', '02', '06', '07', '08', '09', '49', '99'].map((c) => `<option ${base.piscofins?.CST === c ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
          <label>Alíquota PIS (%)<input name="pcPis" value="${esc(base.piscofins?.pPis ?? '0,65')}" inputmode="decimal"></label>
          <label>Alíquota COFINS (%)<input name="pcCofins" value="${esc(base.piscofins?.pCofins ?? '3,00')}" inputmode="decimal"></label>
          <label>Retenção PIS/COFINS<select name="pcRet">${[['2', 'Não retidos'], ['1', 'PIS/COFINS retidos'], ['3', 'PIS/COFINS/CSLL retidos'], ['0', 'PIS/COFINS/CSLL não retidos']].map(([v, r]) => `<option value="${v}" ${base.piscofins?.tpRet === v ? 'selected' : ''}>${r}</option>`).join('')}</select></label>
        </div>
      </details>
      <details ${base.ibscbs?.cClassTrib ? 'open' : ''}><summary>IBS/CBS (Reforma Tributária)</summary>
        <p class="suave pequeno">Opcional em 2026, ano de teste. Exige o código NBS. Confirme os códigos com seu contador.</p>
        <div class="grade">
          <label>CST IBS/CBS<input name="ibsCST" value="${esc(base.ibscbs?.CST)}" placeholder="Ex.: 000" maxlength="3"></label>
          <label>cClassTrib<input name="ibsClass" value="${esc(base.ibscbs?.cClassTrib)}" placeholder="6 dígitos" maxlength="6"></label>
          <label>Indicador da operação<input name="ibsIndOp" value="${esc(base.ibscbs?.cIndOp)}" placeholder="6 dígitos" maxlength="6"></label>
          <label class="check"><input type="checkbox" name="ibsFinal" ${base.ibscbs?.indFinal ? 'checked' : ''}> Uso ou consumo pessoal</label>
        </div>
      </details>
      <details ${base.infComplementar || base.pedido ? 'open' : ''}><summary>Informações complementares</summary>
        <div class="grade">
          <label>Pedido / ordem de compra<input name="pedido" value="${esc(base.pedido)}" maxlength="60"></label>
          <label class="largo">Informações complementares<textarea name="infComplementar" maxlength="2000">${esc(base.infComplementar)}</textarea></label>
        </div>
      </details>
      <div id="previa"></div>
      <div class="msg"></div>
      <div class="acoes"><button class="primario" id="emitir">Emitir NFS-e</button><button type="button" id="ver-previa">Conferir valores e XML</button><a class="botao" href="#/notas">Voltar</a></div>
    </form>`;
  ligarSeletor();
  const form = $('#form-nota');
  $('#servico').onchange = (ev) => {
    const s = servicos.find((x) => x.id === Number(ev.target.value));
    if (!s) return;
    form.cTribNac.value = s.c_trib_nac || '';
    form.cNBS.value = s.c_nbs || '';
    form.cTribMun.value = s.c_trib_mun || '';
    form.descricao.value = s.descricao || '';
    form.aliquota.value = s.aliquota != null ? String(s.aliquota).replace('.', ',') : '';
    form.issRetido.checked = !!s.iss_retido;
    if (s.valor_padrao) form.valor.value = String(s.valor_padrao).replace('.', ',');
    form.ibsCST.value = s.ibscbs_cst || '';
    form.ibsClass.value = s.ibscbs_cclasstrib || '';
    form.ibsIndOp.value = s.ibscbs_cindop || '';
  };
  $('#novo-tomador').onclick = () =>
    formTomador(null, async (t) => {
      const sel = form.tomadorId;
      sel.insertAdjacentHTML('beforeend', `<option value="${t.id}">${esc(t.nome)} - ${docFmt(t.documento)}</option>`);
      sel.value = t.id;
    });

  const montar = () => {
    const f = lerForm(form);
    return {
      empresaId: emp.id,
      tomadorId: f.tomadorId || null,
      nota: {
        descricao: f.descricao, valor: f.valor, competencia: f.competencia, cTribNac: f.cTribNac, cNBS: f.cNBS, cTribMun: f.cTribMun,
        issRetido: f.issRetido, aliquota: f.aliquota, retIRRF: f.retIRRF, retCSLL: f.retCSLL, retCP: f.retCP,
        descontoIncond: f.descontoIncond, descontoCond: f.descontoCond, pedido: f.pedido, infComplementar: f.infComplementar,
        piscofins: f.pcCST ? { CST: f.pcCST, pPis: f.pcPis, pCofins: f.pcCofins, tpRet: f.pcRet } : null,
        ibscbs: f.ibsClass ? { CST: f.ibsCST, cClassTrib: f.ibsClass, cIndOp: f.ibsIndOp, indFinal: f.ibsFinal } : null,
      },
    };
  };
  $('#ver-previa').onclick = (ev) =>
    comBotao(ev.target, async () => {
      $('.msg', form).innerHTML = '';
      try {
        const p = await api('POST', '/notas/previa', montar());
        const r = p.resumo;
        $('#previa').innerHTML = `<div class="resumo">
          <div><span class="suave pequeno">Valor do serviço</span><b>${moeda(r.vServ / 100)}</b></div>
          <div><span class="suave pequeno">Base de cálculo</span><b>${moeda(r.base / 100)}</b></div>
          <div><span class="suave pequeno">ISS estimado${r.aliquota ? ` (${r.aliquota}%)` : ''}</span><b>${r.aliquota ? moeda(r.vISS / 100) : 'Calculado pela Sefin'}</b></div>
          <div><span class="suave pequeno">Retenções</span><b>${moeda(r.retencoes / 100)}</b></div>
          <div><span class="suave pequeno">Valor líquido estimado</span><b>${moeda(r.vLiq / 100)}</b></div>
          <div><span class="suave pequeno">Próxima DPS</span><b>${esc(emp.serie_dps)}/${emp.prox_ndps}</b></div>
        </div><details><summary>XML da DPS (antes da assinatura)</summary><pre class="xml">${esc(p.xml.replace(/></g, '>\n<'))}</pre></details>`;
      } catch (err) {
        $('.msg', form).innerHTML = erroHtml(err);
      }
    });
  form.onsubmit = (ev) => {
    ev.preventDefault();
    comBotao($('#emitir'), async () => {
      $('.msg', form).innerHTML = '';
      try {
        const n = await api('POST', '/notas', montar());
        estado.empresas = await api('GET', '/empresas');
        if (n.status === 'autorizada') aviso(`NFS-e ${n.numero_nfse || ''} autorizada`);
        location.hash = '#/notas';
        setTimeout(() => detalheNota(n.id), 50);
      } catch (err) {
        $('.msg', form).innerHTML = erroHtml(err);
      }
    });
  };
}

// ------------------------------------------------------------------ Tomadores

async function telaTomadores(el) {
  if (!estado.empresas.length) return (el.innerHTML = `<h1>Tomadores</h1>${semEmpresa()}`);
  const lista = await api('GET', `/empresas/${estado.empresaId}/tomadores`);
  el.innerHTML = `
    <div class="topo"><h1 style="margin:0">Tomadores</h1><span class="espaco"></span>${seletorEmpresa()}<button class="primario" id="novo">+ Novo tomador</button></div>
    <div class="cartao rolagem">${lista.length ? `<table class="tabela"><thead><tr><th>Nome</th><th>CNPJ/CPF</th><th>E-mail</th><th></th></tr></thead><tbody>
      ${lista.map((t) => `<tr class="clicavel" data-id="${t.id}"><td>${esc(t.nome)}</td><td>${docFmt(t.documento)}</td><td>${esc(t.email || '-')}</td><td class="num"><button data-excluir="${t.id}">Excluir</button></td></tr>`).join('')}
      </tbody></table>` : '<p class="suave">Nenhum tomador cadastrado. Os tomadores são os clientes que recebem a nota.</p>'}</div>`;
  ligarSeletor();
  $('#novo').onclick = () => formTomador(null, () => rotear());
  $$('tr[data-id]').forEach((tr) => (tr.onclick = (ev) => !ev.target.dataset.excluir && formTomador(lista.find((t) => t.id === Number(tr.dataset.id)), () => rotear())));
  $$('[data-excluir]').forEach(
    (b) =>
      (b.onclick = async () => {
        if (!confirm('Excluir este tomador? As notas já emitidas continuam guardadas.')) return;
        await api('DELETE', `/empresas/${estado.empresaId}/tomadores/${b.dataset.excluir}`);
        rotear();
      }),
  );
}

async function formTomador(t, aoSalvar) {
  const v = { ...(t || {}), municipio_rotulo: await rotuloMunicipio(t?.codigo_municipio) };
  const caixa = abrirModal(`
    <h2>${t ? 'Editar tomador' : 'Novo tomador'}</h2>
    <form class="grade">
      <label>CNPJ ou CPF<input name="documento" value="${esc(docFmt(v.documento))}" required autofocus></label>
      <label class="duplo">Nome / razão social<input name="nome" value="${esc(v.nome)}" required></label>
      <label>Inscrição municipal<input name="inscricao_municipal" value="${esc(v.inscricao_municipal)}"></label>
      <label class="duplo">E-mail<input name="email" type="email" value="${esc(v.email)}"></label>
      <label>Telefone<input name="telefone" value="${esc(v.telefone)}"></label>
      ${camposEndereco(v)}
      <p class="largo suave pequeno">Para tomador pessoa jurídica o endereço é obrigatório. Digite o CNPJ para preencher os dados automaticamente.</p>
      <div class="largo msg"></div>
      <div class="acoes largo"><button class="primario">Salvar</button><button type="button" data-fechar>Cancelar</button></div>
    </form>`);
  const form = $('form', caixa);
  ligarEndereco(form);
  form.documento.addEventListener('blur', () => !t && consultarCnpj(form));
  $('[data-fechar]', caixa).onclick = fecharModal;
  form.onsubmit = (ev) => {
    ev.preventDefault();
    comBotao($('button', form), async () => {
      try {
        const dados = lerForm(form);
        const r = t ? await api('PUT', `/empresas/${estado.empresaId}/tomadores/${t.id}`, dados) : await api('POST', `/empresas/${estado.empresaId}/tomadores`, dados);
        fecharModal();
        aviso('Tomador salvo');
        aoSalvar?.(r);
      } catch (err) {
        $('.msg', form).innerHTML = erroHtml(err);
      }
    });
  };
}

// ------------------------------------------------------------------ Serviços

async function telaServicos(el) {
  if (!estado.empresas.length) return (el.innerHTML = `<h1>Serviços</h1>${semEmpresa()}`);
  const lista = await api('GET', `/empresas/${estado.empresaId}/servicos`);
  el.innerHTML = `
    <div class="topo"><h1 style="margin:0">Serviços</h1><span class="espaco"></span>${seletorEmpresa()}<button class="primario" id="novo">+ Novo serviço</button></div>
    <div class="cartao rolagem">${lista.length ? `<table class="tabela"><thead><tr><th>Nome</th><th>Cód. nacional</th><th>NBS</th><th class="num">Alíquota</th><th></th></tr></thead><tbody>
      ${lista.map((s) => `<tr class="clicavel" data-id="${s.id}"><td>${esc(s.nome)}</td><td>${esc(s.c_trib_nac)}</td><td>${esc(s.c_nbs || '-')}</td><td class="num">${s.aliquota != null ? `${s.aliquota}%` : '-'}</td><td class="num"><button data-excluir="${s.id}">Excluir</button></td></tr>`).join('')}
      </tbody></table>` : '<p class="suave">Cadastre os serviços que a empresa costuma prestar para preencher as notas mais rápido.</p>'}</div>`;
  ligarSeletor();
  $('#novo').onclick = () => formServico(null);
  $$('tr[data-id]').forEach((tr) => (tr.onclick = (ev) => !ev.target.dataset.excluir && formServico(lista.find((s) => s.id === Number(tr.dataset.id)))));
  $$('[data-excluir]').forEach(
    (b) =>
      (b.onclick = async () => {
        if (!confirm('Excluir este serviço?')) return;
        await api('DELETE', `/empresas/${estado.empresaId}/servicos/${b.dataset.excluir}`);
        rotear();
      }),
  );
}

function formServico(s) {
  const v = s || {};
  const caixa = abrirModal(`
    <h2>${s ? 'Editar serviço' : 'Novo serviço'}</h2>
    <form class="grade">
      <label class="duplo">Nome (para você identificar)<input name="nome" value="${esc(v.nome)}" required autofocus></label>
      <label>Valor padrão (R$)<input name="valor_padrao" value="${esc(v.valor_padrao)}" inputmode="decimal"></label>
      <label>Código de tributação nacional<input name="c_trib_nac" value="${esc(v.c_trib_nac)}" placeholder="Item + subitem + desdobro, ex.: 170101" required></label>
      <label>Código NBS<input name="c_nbs" value="${esc(v.c_nbs)}" placeholder="9 dígitos"></label>
      <label>Código municipal<input name="c_trib_mun" value="${esc(v.c_trib_mun)}"></label>
      <label>Alíquota do ISS (%)<input name="aliquota" value="${esc(v.aliquota)}" inputmode="decimal"></label>
      <label class="check"><input type="checkbox" name="iss_retido" ${v.iss_retido ? 'checked' : ''}> ISS normalmente retido</label>
      <label class="largo">Descrição padrão<textarea name="descricao" required>${esc(v.descricao)}</textarea></label>
      <label>CST IBS/CBS<input name="ibscbs_cst" value="${esc(v.ibscbs_cst)}" maxlength="3"></label>
      <label>cClassTrib<input name="ibscbs_cclasstrib" value="${esc(v.ibscbs_cclasstrib)}" maxlength="6"></label>
      <label>Indicador da operação<input name="ibscbs_cindop" value="${esc(v.ibscbs_cindop)}" maxlength="6"></label>
      <p class="largo suave pequeno">O código de tributação nacional segue a lista de serviços da LC 116/2003 com 6 dígitos. Consulte a tabela no Portal da NFS-e ou com seu contador.</p>
      <div class="largo msg"></div>
      <div class="acoes largo"><button class="primario">Salvar</button><button type="button" data-fechar>Cancelar</button></div>
    </form>`);
  const form = $('form', caixa);
  $('[data-fechar]', caixa).onclick = fecharModal;
  form.onsubmit = (ev) => {
    ev.preventDefault();
    comBotao($('button', form), async () => {
      try {
        const d = lerForm(form);
        for (const k of ['aliquota', 'valor_padrao']) d[k] = d[k] ? d[k].replace(/\./g, '').replace(',', '.') : '';
        if (s) await api('PUT', `/empresas/${estado.empresaId}/servicos/${s.id}`, d);
        else await api('POST', `/empresas/${estado.empresaId}/servicos`, d);
        fecharModal();
        aviso('Serviço salvo');
        rotear();
      } catch (err) {
        $('.msg', form).innerHTML = erroHtml(err);
      }
    });
  };
}

// ------------------------------------------------------------------ Empresas

async function telaEmpresas(el, sub) {
  const admin = estado.usuario.papel === 'admin';
  if (sub === 'nova' && admin) return formEmpresa(el, null);
  if (sub && admin) return formEmpresa(el, estado.empresas.find((e) => e.id === Number(sub)));
  el.innerHTML = `
    <div class="topo"><h1 style="margin:0">Empresas</h1><span class="espaco"></span>${admin ? '<a class="botao primario" href="#/empresas/nova">+ Nova empresa</a>' : ''}</div>
    <div class="cartao rolagem">${estado.empresas.length ? `<table class="tabela"><thead><tr><th>Empresa</th><th>Município</th><th>Ambiente</th><th>Certificado</th></tr></thead><tbody>
      ${estado.empresas.map((e) => {
        const vencido = e.cert_validade && new Date(e.cert_validade) < new Date();
        return `<tr class="clicavel" data-id="${e.id}"><td>${esc(e.razao_social)}<div class="suave pequeno">${docFmt(e.documento)}</div></td><td>${esc(e.municipio ? `${e.municipio.nome} - ${e.municipio.uf}` : e.codigo_municipio)}</td><td>${selo(e.ambiente)}</td>
          <td>${e.tem_certificado ? `${selo(vencido ? 'vencido' : 'autorizada', vencido ? 'Vencido' : 'Válido')} <span class="pequeno suave">até ${dataBR(e.cert_validade)}</span>` : '<span class="suave">Não enviado</span>'}</td></tr>`;
      }).join('')}</tbody></table>` : semEmpresa()}</div>`;
  if (admin) $$('tr[data-id]').forEach((tr) => (tr.onclick = () => (location.hash = `#/empresas/${tr.dataset.id}`)));
}

async function formEmpresa(el, e) {
  const v = { serie_dps: '1', prox_ndps: 1, op_simp_nac: 3, reg_ap_trib_sn: 1, reg_esp_trib: 0, ambiente: 'simulacao', ...(e || {}) };
  v.municipio_rotulo = e?.municipio ? `${e.municipio.nome} - ${e.municipio.uf}` : '';
  const opt = (lista, atual) => lista.map(([val, rot]) => `<option value="${val}" ${String(atual) === String(val) ? 'selected' : ''}>${rot}</option>`).join('');
  el.innerHTML = `
    <div class="topo"><h1 style="margin:0">${e ? esc(e.razao_social) : 'Nova empresa'}</h1><span class="espaco"></span><a class="botao" href="#/empresas">Voltar</a></div>
    <form class="cartao" id="form-empresa">
      <h2>Dados cadastrais</h2>
      <div class="grade">
        <label>CNPJ ou CPF<input name="documento" value="${esc(docFmt(v.documento))}" ${e ? 'disabled' : 'required autofocus'}></label>
        <label class="duplo">Razão social<input name="razao_social" value="${esc(v.razao_social)}" required></label>
        <label>Nome fantasia<input name="nome_fantasia" value="${esc(v.nome_fantasia)}"></label>
        <label>Inscrição municipal<input name="inscricao_municipal" value="${esc(v.inscricao_municipal)}"></label>
        <label>Telefone<input name="telefone" value="${esc(v.telefone)}"></label>
        <label class="duplo">E-mail<input name="email" type="email" value="${esc(v.email)}"></label>
        ${camposEndereco(v)}
      </div>
      <h3>Regime tributário</h3>
      <div class="grade">
        <label class="duplo">Situação no Simples Nacional<select name="op_simp_nac">${opt([[1, 'Não optante'], [2, 'MEI'], [3, 'Optante ME/EPP']], v.op_simp_nac)}</select></label>
        <label class="duplo" data-sn>Apuração dos tributos (ME/EPP)<select name="reg_ap_trib_sn">${opt([[1, 'Federais e ISS pelo Simples'], [2, 'Federais pelo Simples, ISS por fora'], [3, 'Federais e ISS por fora do Simples']], v.reg_ap_trib_sn)}</select></label>
        <label class="duplo">Regime especial de tributação<select name="reg_esp_trib">${opt([[0, 'Nenhum'], [1, 'Ato cooperado'], [2, 'Estimativa'], [3, 'Microempresa municipal'], [4, 'Notário ou registrador'], [5, 'Profissional autônomo'], [6, 'Sociedade de profissionais'], [9, 'Outros']], v.reg_esp_trib)}</select></label>
        <label data-sn>Alíquota do Simples p/ tributos aproximados (%)<input name="p_tot_trib_sn" value="${esc(v.p_tot_trib_sn ?? 0)}" inputmode="decimal"></label>
        <label data-nsn>Tributos aproximados federais (%)<input name="p_tot_trib_fed" value="${esc(v.p_tot_trib_fed ?? 0)}" inputmode="decimal"></label>
        <label data-nsn>Estaduais (%)<input name="p_tot_trib_est" value="${esc(v.p_tot_trib_est ?? 0)}" inputmode="decimal"></label>
        <label data-nsn>Municipais (%)<input name="p_tot_trib_mun" value="${esc(v.p_tot_trib_mun ?? 0)}" inputmode="decimal"></label>
      </div>
      <h3>Emissão</h3>
      <div class="grade">
        <label class="duplo">Ambiente<select name="ambiente">${opt([['simulacao', 'Simulação (sem envio ao governo)'], ['homologacao', 'Homologação - produção restrita (testes, sem valor fiscal)'], ['producao', 'Produção (com valor fiscal)']], v.ambiente)}</select></label>
        <label>Série da DPS<input name="serie_dps" value="${esc(v.serie_dps)}" maxlength="5" required></label>
        <label>Próximo número da DPS<input name="prox_ndps" type="number" min="1" value="${esc(v.prox_ndps)}" required></label>
      </div>
      <p class="suave pequeno">Se a empresa já emitiu notas por outro sistema com a mesma série, continue a numeração a partir do último número usado, ou use uma série diferente.</p>
      <div class="msg"></div>
      <div class="acoes"><button class="primario">Salvar</button>${e ? '<button type="button" class="perigo" id="desativar">Desativar empresa</button>' : ''}</div>
    </form>
    ${e ? `<div class="cartao"><h2>Certificado digital A1</h2>
      ${e.tem_certificado ? `<p>${esc(e.cert_titular)}<br><span class="suave pequeno">Válido até ${dataBR(e.cert_validade)}</span></p>` : '<p class="suave">Nenhum certificado enviado. Ele é necessário para homologação e produção.</p>'}
      <form id="form-cert" class="grade">
        <label class="duplo">Arquivo (.pfx ou .p12)<input type="file" name="arquivo" accept=".pfx,.p12" required></label>
        <label>Senha do certificado<input type="password" name="senha" autocomplete="off" required></label>
        <div class="largo msg"></div>
        <div class="acoes largo"><button class="primario">${e.tem_certificado ? 'Substituir certificado' : 'Enviar certificado'}</button>${e.tem_certificado ? '<button type="button" id="remover-cert">Remover</button>' : ''}</div>
      </form>
      <p class="suave pequeno">O arquivo e a senha ficam guardados criptografados e são usados apenas para assinar as notas e se conectar à Sefin Nacional.</p>
    </div>` : ''}`;
  const form = $('#form-empresa');
  ligarEndereco(form);
  if (!e) form.documento.addEventListener('blur', () => consultarCnpj(form));
  const ajustarRegime = () => {
    const op = form.op_simp_nac.value;
    $$('[data-sn]', form).forEach((x) => (x.hidden = op !== '3'));
    $$('[data-nsn]', form).forEach((x) => (x.hidden = op !== '1'));
  };
  form.op_simp_nac.onchange = ajustarRegime;
  ajustarRegime();
  form.onsubmit = (ev) => {
    ev.preventDefault();
    const dados = lerForm(form);
    for (const k of ['p_tot_trib_sn', 'p_tot_trib_fed', 'p_tot_trib_est', 'p_tot_trib_mun']) dados[k] = String(dados[k] || '0').replace(',', '.');
    if (dados.ambiente === 'producao' && e?.ambiente !== 'producao' && !confirm('Em produção as notas têm validade fiscal. Confirma a mudança?')) return;
    comBotao($('button', form), async () => {
      try {
        const r = e ? await api('PUT', `/empresas/${e.id}`, dados) : await api('POST', '/empresas', dados);
        estado.empresas = await api('GET', '/empresas');
        if (!e) {
          estado.empresaId = r.id;
          lembrar.set('empresa', r.id);
        }
        aviso('Empresa salva');
        location.hash = `#/empresas/${r.id}`;
        if (e) rotear();
      } catch (err) {
        $('.msg', form).innerHTML = erroHtml(err);
      }
    });
  };
  $('#desativar')?.addEventListener('click', async () => {
    if (!confirm('Desativar a empresa? O certificado será apagado; as notas continuam guardadas.')) return;
    await api('DELETE', `/empresas/${e.id}`);
    estado.empresas = await api('GET', '/empresas');
    estado.empresaId = estado.empresas[0]?.id || null;
    location.hash = '#/empresas';
  });
  const fc = $('#form-cert');
  if (fc)
    fc.onsubmit = (ev) => {
      ev.preventDefault();
      comBotao($('button', fc), async () => {
        try {
          const r = await api('POST', `/empresas/${e.id}/certificado`, true, { form: new FormData(fc) });
          estado.empresas = await api('GET', '/empresas');
          aviso(`Certificado de ${r.titular} salvo`);
          rotear();
        } catch (err) {
          $('.msg', fc).innerHTML = erroHtml(err);
        }
      });
    };
  $('#remover-cert')?.addEventListener('click', async () => {
    if (!confirm('Remover o certificado desta empresa?')) return;
    try {
      await api('DELETE', `/empresas/${e.id}/certificado`);
      estado.empresas = await api('GET', '/empresas');
      rotear();
    } catch (err) {
      $('.msg', fc).innerHTML = erroHtml(err);
    }
  });
}

// ------------------------------------------------------------------ Usuários e conta

async function telaUsuarios(el) {
  const admin = estado.usuario.papel === 'admin';
  const lista = await api('GET', '/usuarios');
  el.innerHTML = `
    <div class="topo"><h1 style="margin:0">Usuários</h1></div>
    <div class="cartao rolagem"><table class="tabela"><thead><tr><th>Nome</th><th>E-mail</th><th>Perfil</th><th>Situação</th><th></th></tr></thead><tbody>
      ${lista.map((u) => `<tr><td>${esc(u.nome)}</td><td>${esc(u.email)}</td><td>${u.papel === 'admin' ? 'Administrador' : 'Operador'}</td><td>${u.ativo ? 'Ativo' : 'Inativo'}</td>
        <td class="num">${admin && u.id !== estado.usuario.id ? `<button data-alternar="${u.id}" data-ativo="${u.ativo}">${u.ativo ? 'Desativar' : 'Reativar'}</button>` : ''}</td></tr>`).join('')}
    </tbody></table></div>
    ${admin ? `<form class="cartao" id="form-usuario"><h2>Novo usuário</h2><div class="grade">
      <label>Nome<input name="nome" required></label><label>E-mail<input name="email" type="email" required></label>
      <label>Senha inicial<input name="senha" type="password" minlength="8" required autocomplete="new-password"></label>
      <label>Perfil<select name="papel"><option value="operador">Operador (emite notas)</option><option value="admin">Administrador (tudo)</option></select></label>
      </div><div class="msg"></div><div class="acoes"><button class="primario">Adicionar</button></div></form>` : ''}`;
  $$('[data-alternar]').forEach(
    (b) =>
      (b.onclick = async () => {
        await api('PUT', `/usuarios/${b.dataset.alternar}`, { ativo: b.dataset.ativo !== 'true' });
        rotear();
      }),
  );
  const f = $('#form-usuario');
  if (f)
    f.onsubmit = (ev) => {
      ev.preventDefault();
      comBotao($('button', f), async () => {
        try {
          await api('POST', '/usuarios', lerForm(f));
          aviso('Usuário criado');
          rotear();
        } catch (err) {
          $('.msg', f).innerHTML = erroHtml(err);
        }
      });
    };
}

async function telaConta(el) {
  el.innerHTML = `
    <h1>Minha conta</h1>
    <div class="cartao"><p><b>${esc(estado.usuario.nome)}</b><br>${esc(estado.usuario.email)}<br><span class="suave">${esc(estado.usuario.conta_nome)} · ${estado.usuario.papel === 'admin' ? 'Administrador' : 'Operador'}</span></p></div>
    <form class="cartao" id="form-senha"><h2>Trocar senha</h2><div class="grade">
      <label>Senha atual<input type="password" name="atual" required autocomplete="current-password"></label>
      <label>Nova senha<input type="password" name="nova" minlength="8" required autocomplete="new-password"></label>
    </div><div class="msg"></div><div class="acoes"><button class="primario">Salvar</button></div></form>`;
  const f = $('#form-senha');
  f.onsubmit = (ev) => {
    ev.preventDefault();
    comBotao($('button', f), async () => {
      try {
        await api('PUT', '/auth/senha', lerForm(f));
        f.reset();
        aviso('Senha alterada');
      } catch (err) {
        $('.msg', f).innerHTML = erroHtml(err);
      }
    });
  };
}

// ------------------------------------------------------------------ Início

async function iniciar() {
  try {
    estado.usuario = await api('GET', '/auth/eu');
  } catch {
    return telaEntrada();
  }
  estado.empresas = await api('GET', '/empresas');
  const salva = Number(lembrar.get('empresa'));
  estado.empresaId = estado.empresas.some((e) => e.id === salva) ? salva : estado.empresas[0]?.id || null;
  estrutura();
  if (!location.hash) location.hash = estado.empresas.length ? '#/painel' : '#/empresas';
  rotear();
}

window.addEventListener('hashchange', rotear);
iniciar();
