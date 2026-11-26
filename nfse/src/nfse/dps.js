// Montagem do XML da DPS (Declaração de Prestação de Serviço), leiaute nacional v1.01.
// A ordem dos elementos segue exatamente o schema DPS_v1.01.xsd (tiposComplexos_v1.01.xsd).
import { escXml, textoXml, dec, pct, soDigitos } from './util.js';

export const NS = 'http://www.sped.fazenda.gov.br/nfse';
export const VERSAO = '1.01';

/** Id da DPS: "DPS" + cMun(7) + tpInsc(1: CPF, 2: CNPJ) + inscrição(14) + série(5) + nDPS(15). */
export function idDps({ cLocEmi, prestTipo, prestDoc, serie, nDPS }) {
  const tpInsc = prestTipo === 'CPF' ? '1' : '2';
  return `DPS${soDigitos(cLocEmi).padStart(7, '0')}${tpInsc}${soDigitos(prestDoc).padStart(14, '0')}${String(serie).padStart(5, '0')}${String(nDPS).padStart(15, '0')}`;
}

const el = (nome, valor) => (valor === undefined || valor === null || valor === '' ? '' : `<${nome}>${escXml(valor)}</${nome}>`);
const grupo = (nome, conteudo) => (conteudo ? `<${nome}>${conteudo}</${nome}>` : '');

function endereco(e) {
  if (!e) return '';
  return grupo(
    'end',
    grupo('endNac', el('cMun', soDigitos(e.cMun)) + el('CEP', soDigitos(e.CEP))) +
      el('xLgr', textoXml(e.xLgr, 255)) +
      el('nro', textoXml(e.nro || 'S/N', 60)) +
      el('xCpl', textoXml(e.xCpl, 156)) +
      el('xBairro', textoXml(e.xBairro, 60)),
  );
}

function prestador(p) {
  // Quando o próprio prestador emite a DPS, nome e endereço não podem ser informados (regras E0121 e E0128).
  const regTrib =
    el('opSimpNac', p.opSimpNac) +
    (String(p.opSimpNac) === '3' ? el('regApTribSN', p.regApTribSN) : '') +
    el('regEspTrib', p.regEspTrib ?? '0');
  return grupo(
    'prest',
    el(p.tipo, soDigitos(p.doc)) +
      el('IM', textoXml(p.IM, 15)) +
      el('fone', soDigitos(p.fone) || undefined) +
      el('email', textoXml(p.email, 80)) +
      grupo('regTrib', regTrib),
  );
}

function tomador(t) {
  if (!t) return '';
  return grupo(
    'toma',
    el(t.tipo, soDigitos(t.doc)) +
      el('IM', textoXml(t.IM, 15)) +
      el('xNome', textoXml(t.xNome, 300)) +
      (t.end && t.end.cMun ? endereco(t.end) : '') +
      el('fone', soDigitos(t.fone) || undefined) +
      el('email', textoXml(t.email, 80)),
  );
}

function servico(s) {
  const cServ =
    el('cTribNac', soDigitos(s.cTribNac)) +
    el('cTribMun', s.cTribMun ? soDigitos(s.cTribMun) : undefined) +
    el('xDescServ', textoXml(s.xDescServ, 2000, { quebraLinha: true })) +
    el('cNBS', s.cNBS ? soDigitos(s.cNBS) : undefined);
  const compl = el('xPed', textoXml(s.xPed, 60)) + el('xInfComp', textoXml(s.xInfComp, 2000, { quebraLinha: true }));
  return grupo(
    'serv',
    grupo('locPrest', el('cLocPrestacao', soDigitos(s.cLocPrestacao))) + grupo('cServ', cServ) + grupo('infoCompl', compl),
  );
}

function totTrib(t) {
  switch (t?.tipo) {
    case 'vTotTrib':
      return grupo('vTotTrib', el('vTotTribFed', dec(t.fed)) + el('vTotTribEst', dec(t.est)) + el('vTotTribMun', dec(t.mun)));
    case 'pTotTrib':
      return grupo('pTotTrib', el('pTotTribFed', pct(t.fed)) + el('pTotTribEst', pct(t.est)) + el('pTotTribMun', pct(t.mun)));
    case 'pTotTribSN':
      return el('pTotTribSN', pct(t.valor));
    default:
      return el('indTotTrib', '0');
  }
}

function valores(v) {
  const desc = v.vDescIncond || v.vDescCond ? grupo('vDescCondIncond', (v.vDescIncond ? el('vDescIncond', dec(v.vDescIncond)) : '') + (v.vDescCond ? el('vDescCond', dec(v.vDescCond)) : '')) : '';
  const tm = v.tribMun;
  const tribMun = grupo(
    'tribMun',
    el('tribISSQN', tm.tribISSQN ?? '1') + el('tpRetISSQN', tm.tpRetISSQN ?? '1') + (tm.pAliq !== undefined && tm.pAliq !== null ? el('pAliq', pct(tm.pAliq)) : ''),
  );
  let tribFed = '';
  const f = v.tribFed;
  if (f) {
    const pc = f.piscofins;
    const piscofins = pc
      ? grupo(
          'piscofins',
          el('CST', pc.CST) +
            (pc.vBC ? el('vBCPisCofins', dec(pc.vBC)) : '') +
            (pc.pPis !== undefined ? el('pAliqPis', pct(pc.pPis)) : '') +
            (pc.pCofins !== undefined ? el('pAliqCofins', pct(pc.pCofins)) : '') +
            (pc.vPis !== undefined ? el('vPis', dec(pc.vPis)) : '') +
            (pc.vCofins !== undefined ? el('vCofins', dec(pc.vCofins)) : '') +
            el('tpRetPisCofins', pc.tpRet),
        )
      : '';
    tribFed = grupo(
      'tribFed',
      piscofins + (f.vRetCP ? el('vRetCP', dec(f.vRetCP)) : '') + (f.vRetIRRF ? el('vRetIRRF', dec(f.vRetIRRF)) : '') + (f.vRetCSLL ? el('vRetCSLL', dec(f.vRetCSLL)) : ''),
    );
  }
  return grupo('valores', grupo('vServPrest', el('vServ', dec(v.vServ))) + desc + grupo('trib', tribMun + tribFed + grupo('totTrib', totTrib(v.totTrib))));
}

function ibscbs(g) {
  if (!g) return '';
  return grupo(
    'IBSCBS',
    el('finNFSe', g.finNFSe ?? '0') +
      el('indFinal', g.indFinal ?? '0') +
      el('cIndOp', soDigitos(g.cIndOp)) +
      el('indDest', g.indDest ?? '0') +
      grupo('valores', grupo('trib', grupo('gIBSCBS', el('CST', soDigitos(g.CST)) + el('cClassTrib', soDigitos(g.cClassTrib))))),
  );
}

/**
 * Gera o XML (sem assinatura) da DPS.
 * @returns {{ id: string, xml: string }}
 */
export function montarDps(d) {
  const id = idDps({ cLocEmi: d.cLocEmi, prestTipo: d.prest.tipo, prestDoc: d.prest.doc, serie: d.serie, nDPS: d.nDPS });
  const inf =
    el('tpAmb', d.tpAmb) +
    el('dhEmi', d.dhEmi) +
    el('verAplic', textoXml(d.verAplic, 20)) +
    el('serie', String(d.serie)) +
    el('nDPS', String(d.nDPS)) +
    el('dCompet', d.dCompet) +
    el('tpEmit', '1') +
    el('cLocEmi', soDigitos(d.cLocEmi)) +
    prestador(d.prest) +
    tomador(d.toma) +
    servico(d.serv) +
    valores(d.valores) +
    ibscbs(d.ibscbs);
  const xml = `<DPS xmlns="${NS}" versao="${VERSAO}"><infDPS Id="${id}">${inf}</infDPS></DPS>`;
  return { id, xml };
}

/** Pedido de registro de evento de cancelamento (e101101). */
export function montarPedidoCancelamento({ tpAmb, verAplic, dhEvento, autorTipo, autorDoc, chNFSe, cMotivo, xMotivo }) {
  const tpEvento = '101101';
  const id = `PRE${chNFSe}${tpEvento}`;
  const inf =
    el('tpAmb', tpAmb) +
    el('verAplic', textoXml(verAplic, 20)) +
    el('dhEvento', dhEvento) +
    el(autorTipo === 'CPF' ? 'CPFAutor' : 'CNPJAutor', soDigitos(autorDoc)) +
    el('chNFSe', chNFSe) +
    grupo('e101101', el('xDesc', 'Cancelamento de NFS-e') + el('cMotivo', cMotivo) + el('xMotivo', textoXml(xMotivo, 255)));
  const xml = `<pedRegEvento xmlns="${NS}" versao="${VERSAO}"><infPedReg Id="${id}">${inf}</infPedReg></pedRegEvento>`;
  return { id, xml };
}
