import express from 'express';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exigirLogin, exigirAdmin, emitirToken, hashSenha, conferirSenha, COOKIE, opcoesCookie, limiteLogin, limparLimite } from './auth.js';
import { transacao } from './db.js';
import { cifrar } from './segredos.js';
import { lerPfx } from './nfse/certificado.js';
import { documento, soDigitos } from './nfse/util.js';
import { ErroValidacao } from './nfse/regras.js';
import { municipio, buscarMunicipios } from './nfse/municipios.js';
import { emitir, previa, verificar, cancelar, buscarNota, certificadoDaEmpresa, MOTIVOS_CANCELAMENTO } from './emissao.js';
import { clienteSefin } from './nfse/sefin.js';
import { danfseHtml } from './danfse.js';

const publico = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 64 * 1024 } });

const assincrono = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const CAMPOS_EMPRESA = ['razao_social', 'nome_fantasia', 'documento', 'inscricao_municipal', 'codigo_municipio', 'cep', 'logradouro', 'numero', 'complemento', 'bairro', 'telefone', 'email', 'op_simp_nac', 'reg_ap_trib_sn', 'reg_esp_trib', 'p_tot_trib_sn', 'p_tot_trib_fed', 'p_tot_trib_est', 'p_tot_trib_mun', 'ambiente', 'serie_dps', 'prox_ndps'];
const CAMPOS_TOMADOR = ['documento', 'nome', 'inscricao_municipal', 'email', 'telefone', 'cep', 'codigo_municipio', 'logradouro', 'numero', 'complemento', 'bairro'];
const CAMPOS_SERVICO = ['nome', 'descricao', 'c_trib_nac', 'c_trib_mun', 'c_nbs', 'aliquota', 'iss_retido', 'valor_padrao', 'ibscbs_cst', 'ibscbs_cclasstrib', 'ibscbs_cindop'];

const vazioParaNull = (v) => (v === '' || v === undefined ? null : v);
function filtrar(body, campos) {
  const o = {};
  for (const c of campos) if (c in body) o[c] = typeof body[c] === 'string' ? vazioParaNull(body[c].trim()) : vazioParaNull(body[c]);
  return o;
}

function validarEmpresa(e, parcial = false) {
  const erros = [];
  if (!parcial || 'razao_social' in e) if (!e.razao_social) erros.push('Informe a razão social');
  if (!parcial || 'documento' in e) {
    const d = documento(e.documento);
    if (!d) erros.push('CNPJ ou CPF inválido');
    else e.documento = d.doc;
  }
  if (!parcial || 'codigo_municipio' in e) {
    e.codigo_municipio = soDigitos(e.codigo_municipio);
    if (!municipio(e.codigo_municipio)) erros.push('Código IBGE do município não encontrado');
  }
  if ('cep' in e && e.cep) e.cep = soDigitos(e.cep);
  if ('serie_dps' in e && !/^\d{1,5}$/.test(String(e.serie_dps ?? ''))) erros.push('Série da DPS deve ter de 1 a 5 dígitos');
  if ('prox_ndps' in e && !(Number(e.prox_ndps) >= 1)) erros.push('Próximo número da DPS deve ser maior que zero');
  if ('ambiente' in e && !['simulacao', 'homologacao', 'producao'].includes(e.ambiente)) erros.push('Ambiente inválido');
  if (erros.length) throw new ErroValidacao(erros);
  return e;
}

function validarTomador(t) {
  const erros = [];
  const d = documento(t.documento);
  if (!d) erros.push('CNPJ ou CPF do tomador inválido');
  else t.documento = d.doc;
  if (!t.nome) erros.push('Informe o nome do tomador');
  if (t.cep) t.cep = soDigitos(t.cep);
  if (t.codigo_municipio) {
    t.codigo_municipio = soDigitos(t.codigo_municipio);
    if (!municipio(t.codigo_municipio)) erros.push('Código IBGE do município do tomador não encontrado');
  }
  if (erros.length) throw new ErroValidacao(erros);
  return t;
}

function validarServico(s) {
  const erros = [];
  if (!s.nome) erros.push('Informe um nome para o serviço');
  if (!s.descricao) erros.push('Informe a descrição padrão');
  s.c_trib_nac = soDigitos(s.c_trib_nac);
  if (!/^\d{6}$/.test(s.c_trib_nac)) erros.push('Código de tributação nacional deve ter 6 dígitos');
  if (s.c_nbs && !/^\d{9}$/.test(soDigitos(s.c_nbs))) erros.push('Código NBS deve ter 9 dígitos');
  if (s.aliquota != null && !(Number(s.aliquota) >= 0 && Number(s.aliquota) <= 5)) erros.push('Alíquota do ISS deve ficar entre 0 e 5%');
  if (erros.length) throw new ErroValidacao(erros);
  return s;
}

function insertSql(tabela, obj) {
  const cols = Object.keys(obj);
  return { sql: `INSERT INTO ${tabela} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`, valores: Object.values(obj) };
}
function updateSql(tabela, obj, where) {
  const cols = Object.keys(obj);
  const sets = cols.map((c, i) => `${c} = $${i + 1}`).join(', ');
  const n = cols.length;
  return { sql: `UPDATE ${tabela} SET ${sets} WHERE ${where.map((w, i) => `${w} = $${n + i + 1}`).join(' AND ')} RETURNING *` };
}

function empresaPublica(e) {
  if (!e) return e;
  const { cert_pfx, cert_senha, ...resto } = e;
  return { ...resto, tem_certificado: !!cert_pfx, municipio: municipio(e.codigo_municipio) };
}

export function criarApp({ pool }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    next();
  });

  const api = express.Router();
  const idNumerico = (req, res, next, valor) => (/^\d{1,15}$/.test(valor) ? next() : res.status(404).json({ erro: 'Registro não encontrado' }));
  api.param('id', idNumerico);
  api.param('empresaId', idNumerico);
  const logado = exigirLogin(pool);
  const auditar = (req, acao, alvo, detalhes) =>
    pool.query('INSERT INTO auditoria (conta_id, usuario_id, acao, alvo, detalhes) VALUES ($1,$2,$3,$4,$5)', [req.contaId, req.usuario?.id, acao, alvo, detalhes ? JSON.stringify(detalhes) : null]);

  api.get('/saude', assincrono(async (req, res) => {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  }));

  // ---------------- Autenticação ----------------
  api.post('/auth/cadastro', assincrono(async (req, res) => {
    if (process.env.CADASTRO_ABERTO === 'false') return res.status(403).json({ erro: 'Cadastro de novas contas desativado' });
    const { conta, nome, email, senha } = req.body || {};
    const erros = [];
    if (!conta?.trim()) erros.push('Informe o nome do escritório ou empresa');
    if (!nome?.trim()) erros.push('Informe seu nome');
    if (!/^\S+@\S+\.\S+$/.test(email || '')) erros.push('E-mail inválido');
    if (!senha || senha.length < 8) erros.push('A senha deve ter pelo menos 8 caracteres');
    if (erros.length) throw new ErroValidacao(erros);
    const emailN = email.trim().toLowerCase();
    if ((await pool.query('SELECT 1 FROM usuarios WHERE email = $1', [emailN])).rowCount) throw new ErroValidacao('Este e-mail já está cadastrado');
    const hash = await hashSenha(senha);
    const u = await transacao(pool, async (c) => {
      const { rows: [ct] } = await c.query('INSERT INTO contas (nome) VALUES ($1) RETURNING id', [conta.trim()]);
      const { rows: [us] } = await c.query(`INSERT INTO usuarios (conta_id, nome, email, senha_hash, papel) VALUES ($1,$2,$3,$4,'admin') RETURNING *`, [ct.id, nome.trim(), emailN, hash]);
      return us;
    });
    res.cookie(COOKIE, emitirToken(u), opcoesCookie()).status(201).json({ ok: true });
  }));

  api.post('/auth/login', assincrono(async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const chave = `${req.ip}:${email}`;
    if (!limiteLogin(chave)) return res.status(429).json({ erro: 'Muitas tentativas. Aguarde 15 minutos.' });
    const { rows } = await pool.query('SELECT u.* FROM usuarios u JOIN contas c ON c.id = u.conta_id WHERE u.email = $1 AND u.ativo AND c.ativo', [email]);
    if (!rows[0] || !(await conferirSenha(String(req.body?.senha || ''), rows[0].senha_hash))) return res.status(401).json({ erro: 'E-mail ou senha incorretos' });
    limparLimite(chave);
    res.cookie(COOKIE, emitirToken(rows[0]), opcoesCookie()).json({ ok: true, token: req.body?.token ? emitirToken(rows[0]) : undefined });
  }));

  api.post('/auth/logout', (req, res) => res.clearCookie(COOKIE, { path: '/' }).json({ ok: true }));
  api.get('/auth/eu', logado, (req, res) => res.json(req.usuario));

  api.put('/auth/senha', logado, assincrono(async (req, res) => {
    const { atual, nova } = req.body || {};
    const { rows } = await pool.query('SELECT senha_hash FROM usuarios WHERE id = $1', [req.usuario.id]);
    if (!(await conferirSenha(String(atual || ''), rows[0].senha_hash))) throw new ErroValidacao('Senha atual incorreta');
    if (!nova || nova.length < 8) throw new ErroValidacao('A nova senha deve ter pelo menos 8 caracteres');
    await pool.query('UPDATE usuarios SET senha_hash = $2 WHERE id = $1', [req.usuario.id, await hashSenha(nova)]);
    res.json({ ok: true });
  }));

  api.use(logado);

  // ---------------- Usuários da conta ----------------
  api.get('/usuarios', assincrono(async (req, res) => {
    const { rows } = await pool.query('SELECT id, nome, email, papel, ativo, criado_em FROM usuarios WHERE conta_id = $1 ORDER BY nome', [req.contaId]);
    res.json(rows);
  }));
  api.post('/usuarios', exigirAdmin, assincrono(async (req, res) => {
    const { nome, email, senha, papel } = req.body || {};
    if (!nome || !/^\S+@\S+\.\S+$/.test(email || '') || !senha || senha.length < 8) throw new ErroValidacao('Informe nome, e-mail válido e senha com 8 caracteres ou mais');
    const emailN = email.trim().toLowerCase();
    if ((await pool.query('SELECT 1 FROM usuarios WHERE email = $1', [emailN])).rowCount) throw new ErroValidacao('Este e-mail já está cadastrado');
    const { rows } = await pool.query('INSERT INTO usuarios (conta_id, nome, email, senha_hash, papel) VALUES ($1,$2,$3,$4,$5) RETURNING id, nome, email, papel, ativo', [
      req.contaId, nome.trim(), emailN, await hashSenha(senha), papel === 'admin' ? 'admin' : 'operador',
    ]);
    await auditar(req, 'usuario.criar', `usuario:${rows[0].id}`);
    res.status(201).json(rows[0]);
  }));
  api.put('/usuarios/:id', exigirAdmin, assincrono(async (req, res) => {
    const { papel, ativo, senha } = req.body || {};
    if (Number(req.params.id) === req.usuario.id && (ativo === false || papel === 'operador')) throw new ErroValidacao('Você não pode remover o próprio acesso de administrador');
    const sets = [];
    const vals = [req.params.id, req.contaId];
    if (papel) { vals.push(papel === 'admin' ? 'admin' : 'operador'); sets.push(`papel = $${vals.length}`); }
    if (typeof ativo === 'boolean') { vals.push(ativo); sets.push(`ativo = $${vals.length}`); }
    if (senha) {
      if (senha.length < 8) throw new ErroValidacao('A senha deve ter pelo menos 8 caracteres');
      vals.push(await hashSenha(senha)); sets.push(`senha_hash = $${vals.length}`);
    }
    if (!sets.length) return res.json({ ok: true });
    const { rows } = await pool.query(`UPDATE usuarios SET ${sets.join(', ')} WHERE id = $1 AND conta_id = $2 RETURNING id, nome, email, papel, ativo`, vals);
    if (!rows[0]) return res.status(404).json({ erro: 'Usuário não encontrado' });
    await auditar(req, 'usuario.alterar', `usuario:${rows[0].id}`, { papel, ativo, senha: senha ? 'alterada' : undefined });
    res.json(rows[0]);
  }));

  // ---------------- Municípios ----------------
  api.get('/municipios', (req, res) => res.json(buscarMunicipios(String(req.query.q || ''))));

  // ---------------- Empresas (prestadores) ----------------
  async function carregarEmpresa(req, res, next) {
    const id = Number(req.params.empresaId || req.params.id);
    const { rows } = await pool.query('SELECT * FROM empresas WHERE id = $1 AND conta_id = $2', [id, req.contaId]);
    if (!rows[0]) return res.status(404).json({ erro: 'Empresa não encontrada' });
    req.empresa = rows[0];
    next();
  }

  api.get('/empresas', assincrono(async (req, res) => {
    const { rows } = await pool.query('SELECT * FROM empresas WHERE conta_id = $1 AND ativo ORDER BY razao_social', [req.contaId]);
    res.json(rows.map(empresaPublica));
  }));
  api.get('/empresas/:id', assincrono(carregarEmpresa), (req, res) => res.json(empresaPublica(req.empresa)));
  api.post('/empresas', exigirAdmin, assincrono(async (req, res) => {
    const e = validarEmpresa(filtrar(req.body || {}, CAMPOS_EMPRESA));
    if ((await pool.query('SELECT 1 FROM empresas WHERE conta_id = $1 AND documento = $2', [req.contaId, e.documento])).rowCount) throw new ErroValidacao('Empresa já cadastrada');
    const { sql, valores } = insertSql('empresas', { ...e, conta_id: req.contaId });
    const { rows } = await pool.query(sql, valores);
    await auditar(req, 'empresa.criar', `empresa:${rows[0].id}`);
    res.status(201).json(empresaPublica(rows[0]));
  }));
  api.put('/empresas/:id', exigirAdmin, assincrono(carregarEmpresa), assincrono(async (req, res) => {
    const e = validarEmpresa(filtrar(req.body || {}, CAMPOS_EMPRESA), true);
    delete e.documento; // o CNPJ/CPF não muda: a numeração e o histórico pertencem a ele
    if (e.ambiente === 'producao' && req.empresa.ambiente !== 'producao' && !req.empresa.cert_pfx) throw new ErroValidacao('Cadastre o certificado digital antes de mudar para produção');
    if (!Object.keys(e).length) return res.json(empresaPublica(req.empresa));
    const { sql } = updateSql('empresas', e, ['id', 'conta_id']);
    const { rows } = await pool.query(sql, [...Object.values(e), req.empresa.id, req.contaId]);
    await auditar(req, 'empresa.alterar', `empresa:${req.empresa.id}`, e.ambiente ? { ambiente: e.ambiente } : null);
    res.json(empresaPublica(rows[0]));
  }));
  api.delete('/empresas/:id', exigirAdmin, assincrono(carregarEmpresa), assincrono(async (req, res) => {
    await pool.query('UPDATE empresas SET ativo = FALSE, cert_pfx = NULL, cert_senha = NULL WHERE id = $1', [req.empresa.id]);
    await auditar(req, 'empresa.desativar', `empresa:${req.empresa.id}`);
    res.json({ ok: true });
  }));

  api.post('/empresas/:id/certificado', exigirAdmin, assincrono(carregarEmpresa), upload.single('arquivo'), assincrono(async (req, res) => {
    if (!req.file) throw new ErroValidacao('Envie o arquivo .pfx do certificado A1');
    const senha = String(req.body?.senha ?? '');
    const c = lerPfx(req.file.buffer, senha);
    if (new Date(c.validoAte) < new Date()) throw new ErroValidacao(`Certificado vencido em ${new Date(c.validoAte).toLocaleDateString('pt-BR')}`);
    const doc = req.empresa.documento;
    const confere = doc.length === 14 ? c.cnpj && c.cnpj.slice(0, 8) === doc.slice(0, 8) : c.cpf === doc;
    if (!confere && req.body?.ignorarDocumento !== 'true') {
      throw new ErroValidacao(`O certificado é de ${c.titular} (${c.cnpj || c.cpf || 'documento não identificado'}), diferente do CNPJ/CPF da empresa`);
    }
    await pool.query(
      'UPDATE empresas SET cert_pfx = $2, cert_senha = $3, cert_titular = $4, cert_documento = $5, cert_validade = $6, cert_atualizado_em = now() WHERE id = $1',
      [req.empresa.id, cifrar(req.file.buffer), cifrar(senha), c.titular, c.cnpj || c.cpf, c.validoAte],
    );
    await auditar(req, 'certificado.enviar', `empresa:${req.empresa.id}`, { titular: c.titular, validade: c.validoAte });
    res.json({ titular: c.titular, documento: c.cnpj || c.cpf, emissor: c.emissor, validade: c.validoAte });
  }));
  api.delete('/empresas/:id/certificado', exigirAdmin, assincrono(carregarEmpresa), assincrono(async (req, res) => {
    if (req.empresa.ambiente !== 'simulacao') throw new ErroValidacao('Volte a empresa para o modo simulação antes de remover o certificado');
    await pool.query('UPDATE empresas SET cert_pfx = NULL, cert_senha = NULL, cert_titular = NULL, cert_documento = NULL, cert_validade = NULL, cert_atualizado_em = now() WHERE id = $1', [req.empresa.id]);
    await auditar(req, 'certificado.remover', `empresa:${req.empresa.id}`);
    res.json({ ok: true });
  }));

  // ---------------- Tomadores e serviços (por empresa) ----------------
  function crud(rota, tabela, campos, validar, ordem) {
    api.get(`/empresas/:empresaId/${rota}`, assincrono(carregarEmpresa), assincrono(async (req, res) => {
      const q = `%${String(req.query.q || '').trim()}%`;
      const busca = tabela === 'tomadores' ? 'AND (nome ILIKE $3 OR documento LIKE $3)' : 'AND (nome ILIKE $3 OR descricao ILIKE $3)';
      const { rows } = await pool.query(`SELECT * FROM ${tabela} WHERE empresa_id = $1 AND conta_id = $2 ${busca} ORDER BY ${ordem} LIMIT 500`, [req.empresa.id, req.contaId, q]);
      res.json(rows);
    }));
    api.post(`/empresas/:empresaId/${rota}`, assincrono(carregarEmpresa), assincrono(async (req, res) => {
      const o = validar(filtrar(req.body || {}, campos));
      if (tabela === 'tomadores' && (await pool.query('SELECT 1 FROM tomadores WHERE empresa_id = $1 AND documento = $2', [req.empresa.id, o.documento])).rowCount) throw new ErroValidacao('Tomador já cadastrado para esta empresa');
      const { sql, valores } = insertSql(tabela, { ...o, conta_id: req.contaId, empresa_id: req.empresa.id });
      const { rows } = await pool.query(sql, valores);
      res.status(201).json(rows[0]);
    }));
    api.put(`/empresas/:empresaId/${rota}/:id`, assincrono(carregarEmpresa), assincrono(async (req, res) => {
      const o = validar(filtrar(req.body || {}, campos));
      const { sql } = updateSql(tabela, o, ['id', 'empresa_id', 'conta_id']);
      const { rows } = await pool.query(sql, [...Object.values(o), req.params.id, req.empresa.id, req.contaId]);
      if (!rows[0]) return res.status(404).json({ erro: 'Registro não encontrado' });
      res.json(rows[0]);
    }));
    api.delete(`/empresas/:empresaId/${rota}/:id`, assincrono(carregarEmpresa), assincrono(async (req, res) => {
      await pool.query(`DELETE FROM ${tabela} WHERE id = $1 AND empresa_id = $2 AND conta_id = $3`, [req.params.id, req.empresa.id, req.contaId]);
      res.json({ ok: true });
    }));
  }
  crud('tomadores', 'tomadores', CAMPOS_TOMADOR, validarTomador, 'nome');
  crud('servicos', 'servicos', CAMPOS_SERVICO, validarServico, 'nome');

  // ---------------- Notas ----------------
  async function prepararEmissao(req) {
    const b = req.body || {};
    const { rows: [empresa] } = await pool.query('SELECT * FROM empresas WHERE id = $1 AND conta_id = $2 AND ativo', [Number(b.empresaId) || 0, req.contaId]);
    if (!empresa) throw Object.assign(new ErroValidacao('Empresa não encontrada'), { status: 404 });
    let tomador = null;
    if (b.tomadorId) {
      tomador = (await pool.query('SELECT * FROM tomadores WHERE id = $1 AND empresa_id = $2 AND conta_id = $3', [Number(b.tomadorId) || 0, empresa.id, req.contaId])).rows[0];
      if (!tomador) throw new ErroValidacao('Tomador não encontrado');
    }
    return { empresa, tomador, entrada: b.nota || {} };
  }

  api.post('/notas/previa', assincrono(async (req, res) => {
    res.json(previa(await prepararEmissao(req)));
  }));

  api.post('/notas', assincrono(async (req, res) => {
    const p = await prepararEmissao(req);
    const nota = await emitir(pool, { contaId: req.contaId, usuarioId: req.usuario.id, ...p });
    await auditar(req, 'nota.emitir', `nota:${nota.id}`, { status: nota.status, ambiente: nota.ambiente });
    res.status(201).json(nota);
  }));

  api.get('/notas', assincrono(async (req, res) => {
    const filtros = ['n.conta_id = $1'];
    const vals = [req.contaId];
    const add = (cond, v) => { vals.push(v); filtros.push(cond.replace('?', `$${vals.length}`)); };
    const data = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : null);
    if (req.query.empresa) add('n.empresa_id = ?', Number(req.query.empresa) || 0);
    if (req.query.status) add('n.status = ?', String(req.query.status));
    if (data(req.query.de)) add('n.competencia >= ?', data(req.query.de));
    if (data(req.query.ate)) add('n.competencia <= ?', data(req.query.ate));
    if (req.query.q) {
      vals.push(`%${String(req.query.q).trim()}%`);
      const i = `$${vals.length}`;
      filtros.push(`(n.tomador_nome ILIKE ${i} OR n.tomador_documento LIKE ${i} OR n.numero_nfse LIKE ${i} OR n.descricao ILIKE ${i})`);
    }
    const pagina = Math.max(1, Number(req.query.pagina) || 1);
    const where = filtros.join(' AND ');
    const [lista, total] = await Promise.all([
      pool.query(
        `SELECT n.id, n.empresa_id, e.razao_social AS empresa_nome, n.ambiente, n.serie, n.ndps, n.status, n.competencia, n.valor_servico, n.valor_liquido,
                n.tomador_nome, n.tomador_documento, n.numero_nfse, n.chave, n.criado_em
         FROM notas n JOIN empresas e ON e.id = n.empresa_id WHERE ${where} ORDER BY n.criado_em DESC LIMIT 50 OFFSET ${(pagina - 1) * 50}`,
        vals,
      ),
      pool.query(`SELECT count(*)::int AS total, COALESCE(sum(valor_servico) FILTER (WHERE status = 'autorizada'), 0) AS soma FROM notas n WHERE ${where}`, vals),
    ]);
    res.json({ notas: lista.rows, total: total.rows[0].total, somaAutorizadas: total.rows[0].soma, pagina });
  }));

  api.get('/notas/:id', assincrono(async (req, res) => {
    const n = await buscarNota(pool, req.contaId, req.params.id);
    if (!n) return res.status(404).json({ erro: 'Nota não encontrada' });
    res.json(n);
  }));

  api.get('/notas/:id/xml', assincrono(async (req, res) => {
    const n = await buscarNota(pool, req.contaId, req.params.id, { comXml: true });
    if (!n) return res.status(404).json({ erro: 'Nota não encontrada' });
    const tipo = req.query.tipo || (n.nfse_xml ? 'nfse' : 'dps');
    const xml = { nfse: n.nfse_xml, dps: n.dps_xml, evento: n.evento_xml }[tipo];
    if (!xml) return res.status(404).json({ erro: 'XML não disponível' });
    const nome = tipo === 'nfse' ? `NFSe_${n.chave || n.id}.xml` : tipo === 'evento' ? `Cancelamento_${n.chave}.xml` : `${n.id_dps}.xml`;
    res.type('application/xml').attachment(nome).send(`<?xml version="1.0" encoding="UTF-8"?>${xml.replace(/^<\?xml[^>]*>/, '')}`);
  }));

  api.get('/notas/:id/danfse', assincrono(async (req, res) => {
    const n = await buscarNota(pool, req.contaId, req.params.id, { comXml: true });
    if (!n) return res.status(404).send('Nota não encontrada');
    const { rows: [empresa] } = await pool.query('SELECT * FROM empresas WHERE id = $1', [n.empresa_id]);
    const tomador = n.tomador_id ? (await pool.query('SELECT * FROM tomadores WHERE id = $1', [n.tomador_id])).rows[0] : null;
    res.type('html').send(await danfseHtml({ nota: n, empresa, tomador }));
  }));

  api.get('/notas/:id/danfse.pdf', assincrono(async (req, res) => {
    const n = await buscarNota(pool, req.contaId, req.params.id);
    if (!n?.chave || n.ambiente === 'simulacao') return res.status(404).json({ erro: 'DANFSe oficial disponível apenas para notas autorizadas em homologação ou produção' });
    const { rows: [empresa] } = await pool.query('SELECT * FROM empresas WHERE id = $1', [n.empresa_id]);
    const pdf = await clienteSefin(n.ambiente, certificadoDaEmpresa(empresa)).baixarDanfse(n.chave);
    res.type('application/pdf').attachment(`DANFSe_${n.chave}.pdf`).send(pdf);
  }));

  async function empresaDaNota(req) {
    const { rows } = await pool.query('SELECT e.* FROM empresas e JOIN notas n ON n.empresa_id = e.id WHERE n.id = $1 AND n.conta_id = $2', [req.params.id, req.contaId]);
    return rows[0];
  }

  api.post('/notas/:id/verificar', assincrono(async (req, res) => {
    const empresa = await empresaDaNota(req);
    if (!empresa) return res.status(404).json({ erro: 'Nota não encontrada' });
    res.json(await verificar(pool, { contaId: req.contaId, notaId: req.params.id, empresa }));
  }));

  api.get('/cancelamento/motivos', (req, res) => res.json(MOTIVOS_CANCELAMENTO));
  api.post('/notas/:id/cancelar', assincrono(async (req, res) => {
    const empresa = await empresaDaNota(req);
    if (!empresa) return res.status(404).json({ erro: 'Nota não encontrada' });
    const n = await cancelar(pool, { contaId: req.contaId, notaId: req.params.id, empresa, cMotivo: Number(req.body?.cMotivo), xMotivo: req.body?.xMotivo });
    await auditar(req, 'nota.cancelar', `nota:${n.id}`, { motivo: n.cancel_motivo });
    res.json(n);
  }));

  // ---------------- Painel ----------------
  api.get('/painel', assincrono(async (req, res) => {
    const vals = [req.contaId];
    let filtro = '';
    if (req.query.empresa) {
      vals.push(Number(req.query.empresa) || 0);
      filtro = 'AND empresa_id = $2';
    }
    const { rows: [mes] } = await pool.query(
      `SELECT count(*) FILTER (WHERE status = 'autorizada')::int AS autorizadas,
              count(*) FILTER (WHERE status = 'rejeitada')::int AS rejeitadas,
              count(*) FILTER (WHERE status IN ('pendente','processando'))::int AS pendentes,
              count(*) FILTER (WHERE status = 'cancelada')::int AS canceladas,
              COALESCE(sum(valor_servico) FILTER (WHERE status = 'autorizada'), 0) AS faturado
       FROM notas WHERE conta_id = $1 ${filtro} AND ambiente <> 'simulacao' AND competencia >= date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo')::date`,
      vals,
    );
    const { rows: meses } = await pool.query(
      `SELECT to_char(date_trunc('month', competencia), 'YYYY-MM') AS mes, COALESCE(sum(valor_servico), 0) AS total, count(*)::int AS qtd
       FROM notas WHERE conta_id = $1 ${filtro} AND status = 'autorizada' AND ambiente <> 'simulacao' AND competencia >= (date_trunc('month', now()) - interval '11 months')::date
       GROUP BY 1 ORDER BY 1`,
      vals,
    );
    const { rows: certs } = await pool.query(
      `SELECT id, razao_social, cert_validade FROM empresas WHERE conta_id = $1 AND ativo AND cert_validade IS NOT NULL AND cert_validade < now() + interval '30 days' ORDER BY cert_validade`,
      [req.contaId],
    );
    res.json({ mes, meses, certificadosVencendo: certs });
  }));

  app.use('/api', api);
  app.use('/api', (req, res) => res.status(404).json({ erro: 'Rota não encontrada' }));

  app.use(express.static(publico, { index: 'index.html', maxAge: '1h' }));
  app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(path.join(publico, 'index.html')));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof multer.MulterError) return res.status(400).json({ erro: 'Arquivo muito grande ou inválido' });
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ erro: status >= 500 ? 'Erro interno. Tente novamente.' : err.message, detalhes: err.mensagens });
  });

  return app;
}
