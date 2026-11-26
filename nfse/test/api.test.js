// Teste de ponta a ponta da API com PostgreSQL real e uma "Sefin" local com mTLS.
// Requer DATABASE_URL_TESTE (o banco é APAGADO no início). Sem ela, o teste é ignorado.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import forge from 'node-forge';
import { gerarCertificadoTeste } from '../src/nfse/certificado.js';
import { gunzipB64, gzipB64, tag } from '../src/nfse/util.js';

const URL_BANCO = process.env.DATABASE_URL_TESTE;
const pular = !URL_BANCO && 'defina DATABASE_URL_TESTE para rodar o teste de API';

let srvApp, srvSefin, pool, base;
const sefin = { modo: 'ok', recebidos: [] };

function certServidor() {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const c = forge.pki.createCertificate();
  c.publicKey = keys.publicKey;
  c.serialNumber = '03';
  c.validity.notBefore = new Date(Date.now() - 86400000);
  c.validity.notAfter = new Date(Date.now() + 86400000);
  c.setSubject([{ name: 'commonName', value: 'localhost' }]);
  c.setIssuer([{ name: 'commonName', value: 'localhost' }]);
  c.setExtensions([{ name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }] }]);
  c.sign(keys.privateKey, forge.md.sha256.create());
  return { key: forge.pki.privateKeyToPem(keys.privateKey), cert: forge.pki.certificateToPem(c) };
}

before(async () => {
  if (pular) return;
  // "Sefin" falsa: exige certificado de cliente e responde no formato da API nacional.
  const sc = certServidor();
  const dpsPorId = new Map();
  srvSefin = https.createServer({ ...sc, requestCert: true, rejectUnauthorized: false }, (req, res) => {
    let corpo = '';
    req.on('data', (c) => (corpo += c));
    req.on('end', () => {
      const temCert = !!req.socket.getPeerCertificate()?.subject;
      sefin.recebidos.push({ url: req.url, metodo: req.method, temCert });
      res.setHeader('Content-Type', 'application/json');
      const json = corpo ? JSON.parse(corpo) : {};
      if (req.method === 'POST' && req.url === '/SefinNacional/nfse') {
        const dps = gunzipB64(json.dpsXmlGZipB64);
        const id = /Id="(DPS\d+)"/.exec(dps)[1];
        if (sefin.modo === 'silencio') {
          dpsPorId.set(id, dps); // processa, mas a resposta "se perde"
          req.socket.destroy();
          return;
        }
        if (sefin.modo === 'rejeitar') {
          res.statusCode = 400;
          return res.end(JSON.stringify({ erros: [{ Codigo: 'E0312', Descricao: 'Código de tributação nacional não existe' }] }));
        }
        dpsPorId.set(id, dps);
        res.statusCode = 201;
        const chave = '35503082' + '2' + '11222333000181'.padStart(14, '0') + String(dpsPorId.size).padStart(13, '0') + '2611' + '000000001' + '0';
        return res.end(JSON.stringify({ chaveAcesso: chave.slice(0, 50), idDps: id, nfseXmlGZipB64: gzipB64(`<NFSe><infNFSe Id="NFS${chave.slice(0, 50)}"><nNFSe>${dpsPorId.size}</nNFSe><valores><vBC>1000.00</vBC><vISSQN>50.00</vISSQN><vLiq>1000.00</vLiq></valores>${dps}</infNFSe></NFSe>`), alertas: [] }));
      }
      const m = /^\/SefinNacional\/dps\/(DPS\d+)$/.exec(req.url);
      if (m) {
        if (!dpsPorId.has(m[1])) return (res.statusCode = 404), res.end('{}');
        return res.end(JSON.stringify({ chaveAcesso: '9'.repeat(50) }));
      }
      if (req.url === `/SefinNacional/nfse/${'9'.repeat(50)}`) {
        return res.end(JSON.stringify({ chaveAcesso: '9'.repeat(50), nfseXmlGZipB64: gzipB64(`<NFSe><infNFSe Id="NFS${'9'.repeat(50)}"><nNFSe>77</nNFSe></infNFSe></NFSe>`) }));
      }
      if (req.method === 'POST' && /\/eventos$/.test(req.url)) {
        const ped = gunzipB64(json.pedidoRegistroEventoXmlGZipB64);
        res.statusCode = 201;
        return res.end(JSON.stringify({ eventoXmlGZipB64: gzipB64(`<evento>${ped}</evento>`) }));
      }
      res.statusCode = 404;
      res.end('{}');
    });
  });
  await new Promise((r) => srvSefin.listen(0, '127.0.0.1', r));
  process.env.SEFIN_URL_HOMOLOGACAO = `https://localhost:${srvSefin.address().port}/SefinNacional`;
  process.env.SEFIN_CA_PEM = sc.cert;
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'nfse-api-'));

  const { criarPool, migrar } = await import('../src/db.js');
  const { iniciarSegredos } = await import('../src/segredos.js');
  const { iniciarAuth } = await import('../src/auth.js');
  const { criarApp } = await import('../src/app.js');
  iniciarSegredos();
  iniciarAuth();
  pool = criarPool(URL_BANCO);
  await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrar(pool);
  srvApp = criarApp({ pool }).listen(0);
  base = `http://127.0.0.1:${srvApp.address().port}/api`;
});

after(async () => {
  if (pular) return;
  srvApp?.close();
  srvSefin?.close();
  await pool?.end();
});

function cliente() {
  let cookie = '';
  const chamar = async (metodo, url, corpo, { form } = {}) => {
    const r = await fetch(base + url, {
      method: metodo,
      headers: { ...(cookie ? { cookie } : {}), ...(corpo && !form ? { 'Content-Type': 'application/json' } : {}) },
      body: form || (corpo ? JSON.stringify(corpo) : undefined),
    });
    const sc = r.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    const tipo = r.headers.get('content-type') || '';
    return { status: r.status, corpo: tipo.includes('json') ? await r.json() : await r.text(), tipo };
  };
  return { get: (u) => chamar('GET', u), post: (u, c, o) => chamar('POST', u, c, o), put: (u, c) => chamar('PUT', u, c), del: (u) => chamar('DELETE', u) };
}

const empresaDados = { razao_social: 'Empresa Teste Ltda', documento: '11.222.333/0001-81', inscricao_municipal: '1234567', codigo_municipio: '3550308', cep: '01001000', logradouro: 'Praça da Sé', numero: '1', bairro: 'Sé', op_simp_nac: 3, p_tot_trib_sn: 6 };
const tomadorDados = { documento: '11444777000161', nome: 'Cliente Exemplo S/A', codigo_municipio: '3304557', cep: '20040002', logradouro: 'Av. Rio Branco', numero: '100', bairro: 'Centro' };
const nota = { descricao: 'Consultoria em gestão empresarial', valor: '1.000,00', cTribNac: '170101', competencia: '2026-11-20' };

test('fluxo completo: conta, empresa, simulação, homologação com mTLS, cancelamento e isolamento', { skip: pular }, async () => {
  const a = cliente();
  assert.equal((await a.get('/empresas')).status, 401);
  assert.equal((await a.post('/auth/cadastro', { conta: 'Escritório A', nome: 'Ana', email: 'ana@a.com', senha: 'curta' })).status, 400);
  assert.equal((await a.post('/auth/cadastro', { conta: 'Escritório A', nome: 'Ana', email: 'ana@a.com', senha: 'senha-forte-1' })).status, 201);
  assert.equal((await a.get('/auth/eu')).corpo.papel, 'admin');

  // Empresa começa em simulação
  assert.equal((await a.post('/empresas', { ...empresaDados, documento: '11.222.333/0001-82' })).status, 400);
  const emp = (await a.post('/empresas', empresaDados)).corpo;
  assert.equal(emp.documento, '11222333000181');
  assert.equal(emp.ambiente, 'simulacao');
  assert.equal(emp.municipio.nome, 'São Paulo');
  assert.equal(emp.cert_pfx, undefined, 'certificado nunca sai na API');

  const tom = (await a.post(`/empresas/${emp.id}/tomadores`, tomadorDados)).corpo;
  assert.equal((await a.post(`/empresas/${emp.id}/tomadores`, tomadorDados)).status, 400, 'tomador duplicado');
  const serv = await a.post(`/empresas/${emp.id}/servicos`, { nome: 'Consultoria', descricao: 'Consultoria', c_trib_nac: '17.01.01', aliquota: 2 });
  assert.equal(serv.corpo.c_trib_nac, '170101');

  const prev = await a.post('/notas/previa', { empresaId: emp.id, tomadorId: tom.id, nota });
  assert.equal(prev.status, 200);
  assert.match(prev.corpo.xml, /<nDPS>1<\/nDPS>/);

  const invalida = await a.post('/notas', { empresaId: emp.id, tomadorId: tom.id, nota: { ...nota, cTribNac: '12' } });
  assert.equal(invalida.status, 400);
  assert.ok(invalida.corpo.detalhes.length);

  const sim = await a.post('/notas', { empresaId: emp.id, tomadorId: tom.id, nota });
  assert.equal(sim.status, 201);
  assert.equal(sim.corpo.status, 'autorizada');
  assert.equal(sim.corpo.ndps, 1, 'erro de validação não consome numeração');
  assert.equal(sim.corpo.chave.length, 50);

  // Certificado: CNPJ diferente é recusado; o correto é aceito
  const form = (pfx, senha) => {
    const f = new FormData();
    f.append('arquivo', new Blob([pfx]), 'cert.pfx');
    f.append('senha', senha);
    return f;
  };
  const outro = await a.post(`/empresas/${emp.id}/certificado`, null, { form: form(gerarCertificadoTeste({ cnpj: '11444777000161' }), '1234') });
  assert.equal(outro.status, 400);
  assert.match(outro.corpo.erro, /diferente/);
  assert.equal((await a.post(`/empresas/${emp.id}/certificado`, null, { form: form(gerarCertificadoTeste(), 'errada') })).corpo.erro, 'Senha do certificado incorreta');
  const okCert = await a.post(`/empresas/${emp.id}/certificado`, null, { form: form(gerarCertificadoTeste(), '1234') });
  assert.equal(okCert.status, 200);
  assert.equal(okCert.corpo.documento, '11222333000181');
  const { rows } = await pool.query('SELECT cert_pfx, cert_senha FROM empresas WHERE id = $1', [emp.id]);
  assert.match(rows[0].cert_pfx, /^v1:/, 'certificado guardado cifrado');
  assert.ok(!rows[0].cert_senha.includes('1234'));

  // Homologação: envio real por HTTPS com certificado do cliente
  assert.equal((await a.put(`/empresas/${emp.id}`, { ambiente: 'homologacao' })).corpo.ambiente, 'homologacao');
  const hom = await a.post('/notas', { empresaId: emp.id, tomadorId: tom.id, nota });
  assert.equal(hom.corpo.status, 'autorizada', JSON.stringify(hom.corpo.erros));
  assert.equal(hom.corpo.ndps, 2);
  assert.equal(hom.corpo.valor_liquido, 1000);
  assert.ok(sefin.recebidos.at(-1).temCert, 'conexão usou o certificado do cliente');
  const xmlNfse = await a.get(`/notas/${hom.corpo.id}/xml`);
  assert.match(xmlNfse.corpo, /<Signature/);
  assert.match(tag(xmlNfse.corpo, 'xDescServ'), /Consultoria/);

  sefin.modo = 'rejeitar';
  const rej = await a.post('/notas', { empresaId: emp.id, tomadorId: tom.id, nota });
  assert.equal(rej.corpo.status, 'rejeitada');
  assert.equal(rej.corpo.erros[0].codigo, 'E0312');

  // Resposta perdida: fica pendente e "verificar" recupera a NFS-e pela DPS
  sefin.modo = 'silencio';
  const pend = await a.post('/notas', { empresaId: emp.id, tomadorId: tom.id, nota });
  assert.equal(pend.corpo.status, 'pendente');
  sefin.modo = 'ok';
  const ver = await a.post(`/notas/${pend.corpo.id}/verificar`);
  assert.equal(ver.corpo.status, 'autorizada');
  assert.equal(ver.corpo.numero_nfse, '77');

  // DANFSe e cancelamento
  const danfse = await a.get(`/notas/${hom.corpo.id}/danfse`);
  assert.match(danfse.corpo, /HOMOLOGAÇÃO/);
  assert.match(danfse.corpo, /Cliente Exemplo/);
  assert.equal((await a.post(`/notas/${hom.corpo.id}/cancelar`, { cMotivo: 1, xMotivo: 'curto' })).status, 400);
  const canc = await a.post(`/notas/${hom.corpo.id}/cancelar`, { cMotivo: 1, xMotivo: 'Valor do serviço informado errado' });
  assert.equal(canc.corpo.status, 'cancelada');
  assert.equal((await a.post(`/notas/${hom.corpo.id}/cancelar`, { cMotivo: 1, xMotivo: 'Valor do serviço informado errado' })).status, 400);

  const lista = await a.get(`/notas?empresa=${emp.id}`);
  assert.equal(lista.corpo.total, 4);
  assert.equal((await a.get('/notas?status=rejeitada')).corpo.total, 1);
  assert.equal((await a.get('/notas?q=Cliente')).corpo.total, 4);
  const painel = await a.get('/painel');
  assert.equal(painel.status, 200);

  // Operador não altera empresa
  assert.equal((await a.post('/usuarios', { nome: 'Op', email: 'op@a.com', senha: 'senha-forte-2', papel: 'operador' })).status, 201);
  const op = cliente();
  assert.equal((await op.post('/auth/login', { email: 'op@a.com', senha: 'senha-forte-2' })).status, 200);
  assert.equal((await op.put(`/empresas/${emp.id}`, { ambiente: 'producao' })).status, 403);
  assert.equal((await op.get(`/notas/${hom.corpo.id}`)).status, 200);

  // Outra conta não enxerga nada da primeira
  const b = cliente();
  await b.post('/auth/cadastro', { conta: 'Escritório B', nome: 'Bia', email: 'bia@b.com', senha: 'senha-forte-3' });
  assert.equal((await b.get(`/notas/${hom.corpo.id}`)).status, 404);
  assert.equal((await b.get(`/notas/${hom.corpo.id}/xml`)).status, 404);
  assert.equal((await b.get(`/empresas/${emp.id}`)).status, 404);
  assert.equal((await b.get(`/empresas/${emp.id}/tomadores`)).status, 404);
  assert.equal((await b.post('/notas', { empresaId: emp.id, tomadorId: tom.id, nota })).status, 404);
  assert.equal((await b.get('/notas')).corpo.total, 0);
  // A mesma empresa pode existir em outra conta (ex.: a própria empresa e seu escritório contábil)
  assert.equal((await b.post('/empresas', empresaDados)).status, 201);

  assert.equal((await a.post('/auth/login', { email: 'ana@a.com', senha: 'errada' })).status, 401);
  assert.equal((await a.get('/notas/abc')).status, 404);
  assert.equal((await a.get('/empresas/1x/tomadores')).status, 404);
  assert.equal((await a.get('/notas?empresa=x&de=ontem')).status, 200);
});
