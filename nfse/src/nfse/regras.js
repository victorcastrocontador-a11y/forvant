// Regras de preenchimento da DPS a partir do cadastro (empresa, tomador, serviço) e dos dados da nota.
// Baseadas nas regras de validação do Sistema Nacional NFS-e (códigos E06xx / E07xx citados abaixo).
import { centavos, documento, soDigitos, dataBrasilia } from './util.js';

export class ErroValidacao extends Error {
  constructor(mensagens) {
    super(Array.isArray(mensagens) ? mensagens.join('; ') : mensagens);
    this.mensagens = Array.isArray(mensagens) ? mensagens : [mensagens];
    this.status = 400;
  }
}

/**
 * Decide se a alíquota do ISSQN (pAliq) deve ir na DPS.
 * Para municípios ativos no Sistema Nacional a alíquota é parametrizada e não deve ser enviada,
 * com exceção do ME/EPP do Simples (apuração pelo SN) quando há retenção do ISS (E0621/E0625).
 */
export function deveInformarAliquota({ opSimpNac, regApTribSN, regEspTrib, tribISSQN, tpRetISSQN, modo = 'auto' }) {
  if (modo === 'sim') return true;
  if (modo === 'nao') return false;
  if (String(opSimpNac) === '2') return false; // MEI (E0600)
  if (String(regEspTrib || '0') !== '0') return false; // regime especial (E0604)
  if (String(tribISSQN || '1') !== '1') return false; // imunidade, exportação, não incidência (E0602)
  if (String(opSimpNac) === '3' && String(regApTribSN || '1') === '1') return String(tpRetISSQN) !== '1';
  return false; // não optante ou SN com ISS por fora em município ativo (E0617/E0635)
}

/** Grupo totTrib conforme o regime (E0710, E0712, E0713). */
export function totalTributos(empresa) {
  const op = String(empresa.op_simp_nac);
  if (op === '2') return { tipo: 'indTotTrib' };
  if (op === '3') return { tipo: 'pTotTribSN', valor: empresa.p_tot_trib_sn ?? 0 };
  return { tipo: 'pTotTrib', fed: empresa.p_tot_trib_fed ?? 0, est: empresa.p_tot_trib_est ?? 0, mun: empresa.p_tot_trib_mun ?? 0 };
}

/**
 * Monta o objeto de entrada de montarDps().
 * @param empresa linha da tabela empresas
 * @param tomador linha da tabela tomadores (ou null para nota sem tomador identificado)
 * @param entrada dados da nota: { descricao, valor, competencia, cTribNac, cTribMun, cNBS, aliquota,
 *   issRetido, tribISSQN, descontoIncond, descontoCond, retIRRF, retCSLL, retCP, piscofins, infComplementar,
 *   pedido, localPrestacao, modoAliquota, ibscbs }
 */
export function dadosDps({ empresa, tomador, entrada, nDPS, dhEmi, verAplic }) {
  const erros = [];
  const prest = documento(empresa.documento);
  if (!prest) erros.push('CNPJ/CPF do prestador inválido');
  if (!/^\d{7}$/.test(soDigitos(empresa.codigo_municipio))) erros.push('Código IBGE do município do prestador inválido');

  const vServ = centavos(entrada.valor);
  if (vServ <= 0) erros.push('Informe o valor do serviço');
  const descricao = String(entrada.descricao || '').trim();
  if (!descricao) erros.push('Informe a descrição do serviço');
  const cTribNac = soDigitos(entrada.cTribNac);
  if (!/^\d{6}$/.test(cTribNac)) erros.push('Código de tributação nacional deve ter 6 dígitos (item, subitem e desdobro)');
  if (entrada.cNBS && !/^\d{9}$/.test(soDigitos(entrada.cNBS))) erros.push('Código NBS deve ter 9 dígitos');

  const competencia = entrada.competencia || dataBrasilia();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(competencia)) erros.push('Data de competência inválida');

  const tpRetISSQN = entrada.issRetido ? '2' : '1';
  let toma = null;
  if (tomador) {
    const t = documento(tomador.documento);
    if (!t) erros.push('CNPJ/CPF do tomador inválido');
    else {
      if (t.doc === prest?.doc) erros.push('O tomador não pode ser o próprio prestador (E0202)');
      const temEnd = soDigitos(tomador.codigo_municipio).length === 7;
      if (t.tipo === 'CNPJ' && !temEnd) erros.push('Endereço do tomador PJ é obrigatório (E0235): informe CEP e município');
      toma = {
        tipo: t.tipo,
        doc: t.doc,
        IM: tomador.inscricao_municipal || undefined,
        xNome: tomador.nome,
        end: temEnd
          ? { cMun: tomador.codigo_municipio, CEP: tomador.cep, xLgr: tomador.logradouro, nro: tomador.numero, xCpl: tomador.complemento, xBairro: tomador.bairro }
          : null,
        fone: tomador.telefone || undefined,
        email: tomador.email || undefined,
      };
      if (temEnd && (!soDigitos(tomador.cep) || !tomador.logradouro || !tomador.bairro)) erros.push('Endereço do tomador incompleto (CEP, logradouro e bairro)');
    }
  } else if (tpRetISSQN !== '1') {
    erros.push('ISS retido exige tomador identificado (E0204)');
  }

  const tribISSQN = String(entrada.tribISSQN || '1');
  const informarAliq = deveInformarAliquota({
    opSimpNac: empresa.op_simp_nac,
    regApTribSN: empresa.reg_ap_trib_sn,
    regEspTrib: empresa.reg_esp_trib,
    tribISSQN,
    tpRetISSQN,
    modo: entrada.modoAliquota || 'auto',
  });
  const aliquota = entrada.aliquota === '' || entrada.aliquota == null ? null : Number(String(entrada.aliquota).replace(',', '.'));
  if (informarAliq && (aliquota === null || !(aliquota > 0))) erros.push('Informe a alíquota do ISS: obrigatória nesta situação (ISS retido no Simples Nacional)');
  if (informarAliq && aliquota > 5) erros.push('Alíquota do ISS não pode passar de 5% (E0595)');

  const vDescIncond = centavos(entrada.descontoIncond);
  const vDescCond = centavos(entrada.descontoCond);
  if (vDescIncond + vDescCond >= vServ && vServ > 0) erros.push('Descontos não podem ser maiores ou iguais ao valor do serviço');

  let tribFed = null;
  const vRetIRRF = centavos(entrada.retIRRF);
  const vRetCSLL = centavos(entrada.retCSLL);
  const vRetCP = centavos(entrada.retCP);
  let piscofins = null;
  if (entrada.piscofins && entrada.piscofins.CST && entrada.piscofins.CST !== '') {
    const pc = entrada.piscofins;
    const base = centavos(pc.base ?? entrada.valor);
    const pPis = Number(String(pc.pPis ?? 0).replace(',', '.'));
    const pCofins = Number(String(pc.pCofins ?? 0).replace(',', '.'));
    piscofins = {
      CST: pc.CST,
      vBC: base,
      pPis,
      pCofins,
      vPis: Math.round((base * pPis) / 100),
      vCofins: Math.round((base * pCofins) / 100),
      tpRet: String(pc.tpRet ?? '2'),
    };
  }
  if (piscofins || vRetIRRF || vRetCSLL || vRetCP) tribFed = { piscofins, vRetIRRF, vRetCSLL, vRetCP };

  let ibscbs = null;
  const g = entrada.ibscbs;
  if (g && g.cClassTrib) {
    if (!entrada.cNBS) erros.push('Para informar IBS/CBS é obrigatório o código NBS (E0322)');
    if (competencia < '2026-01-01') erros.push('IBS/CBS só pode ser informado a partir da competência 01/2026 (E0850)');
    if (!/^\d{3}$/.test(soDigitos(g.CST))) erros.push('CST do IBS/CBS deve ter 3 dígitos');
    if (!/^\d{6}$/.test(soDigitos(g.cClassTrib))) erros.push('cClassTrib deve ter 6 dígitos');
    if (!/^\d{6}$/.test(soDigitos(g.cIndOp))) erros.push('Código indicador da operação (cIndOp) deve ter 6 dígitos');
    ibscbs = { finNFSe: '0', indFinal: g.indFinal ? '1' : '0', cIndOp: g.cIndOp, indDest: '0', CST: g.CST, cClassTrib: g.cClassTrib };
  }

  if (erros.length) throw new ErroValidacao(erros);

  return {
    tpAmb: empresa.ambiente === 'producao' ? '1' : '2',
    dhEmi,
    verAplic,
    serie: empresa.serie_dps,
    nDPS,
    dCompet: competencia,
    cLocEmi: empresa.codigo_municipio,
    prest: {
      tipo: prest.tipo,
      doc: prest.doc,
      IM: empresa.inscricao_municipal || undefined,
      fone: empresa.telefone || undefined,
      email: empresa.email || undefined,
      opSimpNac: String(empresa.op_simp_nac),
      regApTribSN: String(empresa.reg_ap_trib_sn || '1'),
      regEspTrib: String(empresa.reg_esp_trib || '0'),
    },
    toma,
    serv: {
      cLocPrestacao: entrada.localPrestacao || empresa.codigo_municipio,
      cTribNac,
      cTribMun: entrada.cTribMun || undefined,
      xDescServ: descricao,
      cNBS: entrada.cNBS || undefined,
      xPed: entrada.pedido || undefined,
      xInfComp: entrada.infComplementar || undefined,
    },
    valores: {
      vServ,
      vDescIncond,
      vDescCond,
      tribMun: { tribISSQN, tpRetISSQN, pAliq: informarAliq ? aliquota : null },
      tribFed,
      totTrib: totalTributos(empresa),
    },
    ibscbs,
  };
}

/** Estimativa dos valores para exibição (o cálculo oficial é feito pela Sefin e vem na NFS-e). */
export function resumoValores(d, aliquotaReferencia) {
  const v = d.valores;
  const base = v.vServ - (v.vDescIncond || 0);
  const aliq = v.tribMun.pAliq ?? aliquotaReferencia ?? 0;
  const vISS = Math.round((base * Number(aliq || 0)) / 100);
  const issRetido = v.tribMun.tpRetISSQN !== '1' ? vISS : 0;
  const f = v.tribFed || {};
  const pc = f.piscofins;
  const retPisCofins = pc && ['1', '3', '4'].includes(pc.tpRet) ? (pc.vPis || 0) + (pc.vCofins || 0) : 0;
  const retencoes = issRetido + (f.vRetIRRF || 0) + (f.vRetCSLL || 0) + (f.vRetCP || 0) + retPisCofins;
  return { vServ: v.vServ, base, aliquota: aliq, vISS, issRetido, retencoes, vLiq: v.vServ - (v.vDescIncond || 0) - (v.vDescCond || 0) - retencoes };
}
