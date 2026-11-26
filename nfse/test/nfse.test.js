import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import https from 'node:https';
import { fileURLToPath } from 'node:url';
import forge from 'node-forge';
import { montarDps, montarPedidoCancelamento, idDps } from '../src/nfse/dps.js';
import { dadosDps, deveInformarAliquota, ErroValidacao, resumoValores } from '../src/nfse/regras.js';
import { lerPfx, gerarCertificadoTeste } from '../src/nfse/certificado.js';
import { assinarXml, verificarAssinatura } from '../src/nfse/assinatura.js';
import { SefinClient, chaveAcesso } from '../src/nfse/sefin.js';
import { cnpjValido, cpfValido, textoXml, dec, centavos, gunzipB64, gzipB64, dataHoraBrasilia } from '../src/nfse/util.js';

const raiz = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nfse-teste-'));
const pfx = gerarCertificadoTeste({ cnpj: '11222333000181' });
const cert = lerPfx(pfx, '1234');

function validarXsd(xml, schema) {
  const arq = path.join(tmp, `x${Math.random().toString(36).slice(2)}.xml`);
  fs.writeFileSync(arq, xml);
  try {
    execFileSync('xmllint', ['--noout', '--schema', path.join(raiz, 'schemas', schema), arq], { stdio: 'pipe' });
    return true;
  } catch (e) {
    throw new Error(e.stderr.toString());
  }
}

const empresaBase = {
  documento: '11222333000181',
  codigo_municipio: '3550308',
  inscricao_municipal: '12345678',
  op_simp_nac: 1,
  reg_ap_trib_sn: 1,
  reg_esp_trib: 0,
  serie_dps: '1',
  ambiente: 'homologacao',
  p_tot_trib_fed: 13.45,
  p_tot_trib_est: 0,
  p_tot_trib_mun: 5,
  p_tot_trib_sn: 6,
};
const tomadorPJ = { documento: '11444777000161', nome: 'Cliente Exemplo S/A', codigo_municipio: '3304557', cep: '20040-002', logradouro: 'Av. Rio Branco', numero: '100', bairro: 'Centro', email: 'fin@cliente.com.br' };
const entradaBase = { descricao: 'Serviços de consultoria em gestão — novembro/2026', valor: '2.500,00', cTribNac: '170101' };
const gerar = (empresa, tomador, entrada, nDPS = 7) => dadosDps({ empresa, tomador, entrada, nDPS, dhEmi: dataHoraBrasilia(), verAplic: 'teste 1.0' });

test('validação de CNPJ e CPF', () => {
  assert.ok(cnpjValido('11.222.333/0001-81'));
  assert.ok(!cnpjValido('11.222.333/0001-82'));
  assert.ok(!cnpjValido('00000000000000'));
  assert.ok(cpfValido('529.982.247-25'));
  assert.ok(!cpfValido('529.982.247-24'));
});

test('valores e textos no formato do leiaute', () => {
  assert.equal(centavos('1.234,56'), 123456);
  assert.equal(centavos('1234.5'), 123450);
  assert.equal(centavos(10.1), 1010);
  assert.equal(dec(123456), '1234.56');
  assert.equal(dec(5), '0.05');
  assert.equal(textoXml('  Ação  “especial” — 🚀 ok  '), 'Ação "especial" - ok');
  assert.match(dataHoraBrasilia(), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}-03:00$/);
  assert.equal(gunzipB64(gzipB64('<a>ç</a>')), '<a>ç</a>');
});

test('Id da DPS tem 45 posições e segue a regra de formação', () => {
  const id = idDps({ cLocEmi: '3550308', prestTipo: 'CNPJ', prestDoc: '11222333000181', serie: '1', nDPS: 42 });
  assert.equal(id, 'DPS3550308211222333000181000010000000000000' + '42');
  assert.equal(id.length, 45);
  const idCpf = idDps({ cLocEmi: '3550308', prestTipo: 'CPF', prestDoc: '52998224725', serie: '900', nDPS: 1 });
  assert.equal(idCpf.slice(10, 11), '1');
  assert.equal(idCpf.slice(11, 25), '00052998224725');
});

test('DPS de empresa não optante valida no XSD oficial e fica assinada', () => {
  const d = gerar(empresaBase, tomadorPJ, { ...entradaBase, cNBS: '113011000', retIRRF: '37,50', retCSLL: '25,00', piscofins: { CST: '01', pPis: '0,65', pCofins: '3', tpRet: '1' } });
  assert.equal(d.valores.tribMun.pAliq, null, 'não optante em município ativo não informa alíquota');
  assert.deepEqual(d.valores.totTrib, { tipo: 'pTotTrib', fed: 13.45, est: 0, mun: 5 });
  const { xml } = montarDps(d);
  assert.ok(!xml.includes('<xNome>Empresa'), 'prestador emitente não leva nome');
  const assinado = assinarXml(xml, cert, { elemento: 'infDPS' });
  assert.ok(validarXsd(assinado, 'DPS_v1.01.xsd'));
  assert.ok(verificarAssinatura(assinado, cert.certPem));
  assert.ok(!verificarAssinatura(assinado.replace('2500.00', '2600.00'), cert.certPem), 'alteração invalida a assinatura');
  assert.match(assinado, /<vPis>16.25<\/vPis><vCofins>75.00<\/vCofins>/);
});

test('DPS de ME/EPP com ISS retido informa alíquota e pTotTribSN', () => {
  const empresa = { ...empresaBase, op_simp_nac: 3 };
  const d = gerar(empresa, tomadorPJ, { ...entradaBase, issRetido: true, aliquota: '2,5' });
  assert.equal(d.valores.tribMun.pAliq, 2.5);
  assert.equal(d.valores.tribMun.tpRetISSQN, '2');
  const { xml } = montarDps(d);
  assert.match(xml, /<regApTribSN>1<\/regApTribSN>/);
  assert.match(xml, /<pAliq>2.50<\/pAliq>/);
  assert.match(xml, /<pTotTribSN>6.00<\/pTotTribSN>/);
  assert.ok(validarXsd(assinarXml(xml, cert, { elemento: 'infDPS' }), 'DPS_v1.01.xsd'));
  assert.equal(resumoValores(d, 2.5).vISS, 6250);
  assert.equal(resumoValores(d, 2.5).vLiq, 250000 - 6250);
});

test('DPS de MEI, sem tomador, com IBS/CBS e CPF', () => {
  const empresa = { ...empresaBase, documento: '52998224725', op_simp_nac: 2, inscricao_municipal: null };
  const d = gerar(empresa, null, { ...entradaBase, cNBS: '113011000', ibscbs: { CST: '000', cClassTrib: '000001', cIndOp: '100301' } });
  const { xml, id } = montarDps(d);
  assert.equal(id.slice(10, 11), '1');
  assert.match(xml, /<CPF>52998224725<\/CPF>/);
  assert.match(xml, /<indTotTrib>0<\/indTotTrib>/);
  assert.ok(!xml.includes('<regApTribSN>'));
  assert.ok(!xml.includes('<toma>'));
  assert.ok(validarXsd(assinarXml(xml, cert, { elemento: 'infDPS' }), 'DPS_v1.01.xsd'));
});

test('regras de alíquota do ISS', () => {
  assert.equal(deveInformarAliquota({ opSimpNac: 2, tpRetISSQN: '2' }), false);
  assert.equal(deveInformarAliquota({ opSimpNac: 3, regApTribSN: 1, tpRetISSQN: '1' }), false);
  assert.equal(deveInformarAliquota({ opSimpNac: 3, regApTribSN: 1, tpRetISSQN: '2' }), true);
  assert.equal(deveInformarAliquota({ opSimpNac: 3, regApTribSN: 1, tpRetISSQN: '2', regEspTrib: 6 }), false);
  assert.equal(deveInformarAliquota({ opSimpNac: 1, tpRetISSQN: '2' }), false);
  assert.equal(deveInformarAliquota({ opSimpNac: 1, tpRetISSQN: '1', modo: 'sim' }), true);
});

test('erros de preenchimento são reunidos antes do envio', () => {
  assert.throws(
    () => gerar(empresaBase, { ...tomadorPJ, documento: '11222333000181' }, { descricao: '', valor: '0', cTribNac: '1701' }),
    (e) => e instanceof ErroValidacao && e.mensagens.length >= 3 && e.mensagens.some((m) => m.includes('E0202')),
  );
  assert.throws(() => gerar(empresaBase, null, { ...entradaBase, issRetido: true }), /E0204/);
  assert.throws(() => gerar({ ...empresaBase, op_simp_nac: 3 }, tomadorPJ, { ...entradaBase, issRetido: true }), /alíquota/);
  assert.throws(() => gerar(empresaBase, { ...tomadorPJ, codigo_municipio: '' }, entradaBase), /E0235/);
});

test('pedido de cancelamento valida no XSD', () => {
  const chave = chaveAcesso({ cMun: '3550308', tpInsc: '2', inscricao: '11222333000181', nNFSe: 15 });
  assert.equal(chave.length, 50);
  const { xml, id } = montarPedidoCancelamento({ tpAmb: '2', verAplic: 'teste', dhEvento: dataHoraBrasilia(), autorTipo: 'CNPJ', autorDoc: '11222333000181', chNFSe: chave, cMotivo: '1', xMotivo: 'Valor informado errado na nota' });
  assert.equal(id, `PRE${chave}101101`);
  const assinado = assinarXml(xml, cert, { elemento: 'infPedReg' });
  assert.ok(validarXsd(assinado, 'pedRegEvento_v1.01.xsd'));
  assert.ok(verificarAssinatura(assinado, cert.certPem));
});

test('certificado: dados ICP-Brasil e senha errada', () => {
  assert.equal(cert.cnpj, '11222333000181');
  assert.match(cert.titular, /EMPRESA TESTE/);
  assert.ok(new Date(cert.validoAte) > new Date());
  assert.throws(() => lerPfx(pfx, 'errada'), /Senha do certificado incorreta/);
  assert.throws(() => lerPfx(Buffer.from('nada'), '1'), /inválido/);
});

test('cliente Sefin usa mTLS e interpreta autorização e rejeição', async () => {
  // Servidor HTTPS local que exige certificado do cliente, como a Sefin Nacional.
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const sc = forge.pki.createCertificate();
  sc.publicKey = keys.publicKey;
  sc.serialNumber = '02';
  sc.validity.notBefore = new Date(Date.now() - 86400000);
  sc.validity.notAfter = new Date(Date.now() + 86400000);
  sc.setSubject([{ name: 'commonName', value: 'localhost' }]);
  sc.setIssuer([{ name: 'commonName', value: 'localhost' }]);
  sc.setExtensions([{ name: 'subjectAltName', altNames: [{ type: 2, value: 'localhost' }] }]);
  sc.sign(keys.privateKey, forge.md.sha256.create());
  const serverCert = forge.pki.certificateToPem(sc);
  let recebido = null;
  let certCliente = null;
  const srv = https.createServer({ key: forge.pki.privateKeyToPem(keys.privateKey), cert: serverCert, requestCert: true, rejectUnauthorized: false }, (req, res) => {
    certCliente = req.socket.getPeerCertificate()?.subject?.CN;
    let corpo = '';
    req.on('data', (c) => (corpo += c));
    req.on('end', () => {
      recebido = { url: req.url, metodo: req.method, corpo: corpo ? JSON.parse(corpo) : null };
      res.setHeader('Content-Type', 'application/json');
      if (req.url.endsWith('/nfse') && recebido.corpo.dpsXmlGZipB64) {
        const dps = gunzipB64(recebido.corpo.dpsXmlGZipB64);
        if (dps.includes('<vServ>1.00</vServ>')) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ erros: [{ Codigo: 'E0312', Descricao: 'Código de tributação nacional inexistente', Complemento: null }] }));
        }
        res.statusCode = 201;
        return res.end(JSON.stringify({ chaveAcesso: '3'.repeat(50), idDps: 'x', nfseXmlGZipB64: gzipB64('<NFSe><infNFSe Id="NFS' + '3'.repeat(50) + '"><nNFSe>99</nNFSe><valores><vLiq>2400.00</vLiq></valores></infNFSe></NFSe>'), alertas: [] }));
      }
      res.statusCode = 404;
      res.end('{}');
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const base = `https://localhost:${srv.address().port}`;
  const cli = new SefinClient({ ambiente: 'homologacao', keyPem: cert.keyPem, certPem: cert.certPem, urls: { sefin: base + '/SefinNacional', adn: base }, ca: [serverCert] });
  try {
    const d = gerar(empresaBase, tomadorPJ, entradaBase);
    const ok = await cli.enviarDps(assinarXml(montarDps(d).xml, cert, { elemento: 'infDPS' }));
    assert.equal(recebido.url, '/SefinNacional/nfse');
    assert.match(certCliente, /EMPRESA TESTE/);
    assert.equal(ok.ok, true);
    assert.equal(ok.chave, '3'.repeat(50));
    assert.match(ok.nfseXml, /<nNFSe>99<\/nNFSe>/);

    const d2 = gerar(empresaBase, tomadorPJ, { ...entradaBase, valor: '1' });
    const rej = await cli.enviarDps(assinarXml(montarDps(d2).xml, cert, { elemento: 'infDPS' }));
    assert.equal(rej.ok, false);
    assert.deepEqual(rej.erros[0], { codigo: 'E0312', descricao: 'Código de tributação nacional inexistente', complemento: '' });
  } finally {
    cli.agent.destroy();
    srv.close();
  }
});
