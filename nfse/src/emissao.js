// Fluxo de emissão, consulta e cancelamento de NFS-e.
import { montarDps, montarPedidoCancelamento } from './nfse/dps.js';
import { dadosDps, resumoValores, ErroValidacao } from './nfse/regras.js';
import { assinarXml } from './nfse/assinatura.js';
import { lerPfx } from './nfse/certificado.js';
import { clienteSefin, ErroComunicacao } from './nfse/sefin.js';
import { dataHoraBrasilia, tag, documento } from './nfse/util.js';
import { decifrar } from './segredos.js';

export const VER_APLIC = `Forvant-NFSe ${process.env.npm_package_version || '0.1.0'}`.slice(0, 20);

const cacheCert = new Map();

/** Abre (e guarda em memória) o certificado da empresa. */
export function certificadoDaEmpresa(empresa) {
  if (!empresa.cert_pfx) return null;
  const chaveCache = `${empresa.id}:${new Date(empresa.cert_atualizado_em).getTime()}`;
  if (cacheCert.has(chaveCache)) return cacheCert.get(chaveCache);
  const cert = lerPfx(decifrar(empresa.cert_pfx), decifrar(empresa.cert_senha, { comoTexto: true }));
  for (const k of cacheCert.keys()) if (k.startsWith(`${empresa.id}:`)) cacheCert.delete(k);
  cacheCert.set(chaveCache, cert);
  return cert;
}

function exigirCertificadoValido(empresa, cert) {
  if (empresa.ambiente === 'simulacao') return;
  if (!cert) throw new ErroValidacao('Cadastre o certificado digital A1 da empresa antes de emitir');
  if (new Date(cert.validoAte) < new Date()) throw new ErroValidacao(`Certificado digital vencido em ${new Date(cert.validoAte).toLocaleDateString('pt-BR')}`);
}

/**
 * Assinatura: no ambiente real usa o certificado da empresa. Na simulação, assina com um certificado
 * de teste apenas se a empresa não tiver um, para que o XML gerado tenha a mesma estrutura.
 */
function assinar(xml, cert, elemento) {
  return cert ? assinarXml(xml, cert, { elemento }) : xml.replace(/<\/(DPS|pedRegEvento)>$/, '<Signature xmlns="http://www.w3.org/2000/09/xmldsig#"><!-- simulação: sem certificado --></Signature></$1>');
}

/** Gera a prévia (XML sem assinatura e resumo de valores), sem consumir numeração. */
export function previa({ empresa, tomador, entrada }) {
  const d = dadosDps({ empresa, tomador, entrada, nDPS: empresa.prox_ndps, dhEmi: dataHoraBrasilia(), verAplic: VER_APLIC });
  const { id, xml } = montarDps(d);
  return { idDps: id, xml, resumo: resumoValores(d, entrada.aliquota) };
}

function resultadoNfse(r) {
  const xml = r.nfseXml;
  return {
    chave: r.chave || (xml && /Id="NFS(\d{50})"/.exec(xml)?.[1]) || null,
    numero: xml ? tag(xml, 'nNFSe') : null,
    vLiq: xml ? Number(tag(tag(xml, 'valores') || '', 'vLiq')) || null : null,
  };
}

/** Emite uma NFS-e. Retorna a linha da nota já atualizada. */
export async function emitir(pool, { contaId, usuarioId, empresa, tomador, entrada }) {
  const cert = certificadoDaEmpresa(empresa);
  exigirCertificadoValido(empresa, cert);
  if (cert && empresa.ambiente !== 'simulacao') {
    const doc = documento(empresa.documento)?.doc;
    if (cert.cnpj && doc && doc.length === 14 && cert.cnpj.slice(0, 8) !== doc.slice(0, 8)) {
      throw new ErroValidacao('O certificado digital pertence a outro CNPJ');
    }
  }
  // Valida antes de reservar número, para não criar lacunas por erro de preenchimento.
  dadosDps({ empresa, tomador, entrada, nDPS: 1, dhEmi: dataHoraBrasilia(), verAplic: VER_APLIC });

  const { rows: num } = await pool.query(
    'UPDATE empresas SET prox_ndps = prox_ndps + 1 WHERE id = $1 AND conta_id = $2 RETURNING prox_ndps - 1 AS n',
    [empresa.id, contaId],
  );
  const nDPS = num[0].n;
  const d = dadosDps({ empresa, tomador, entrada, nDPS, dhEmi: dataHoraBrasilia(), verAplic: VER_APLIC });
  const { id, xml } = montarDps(d);
  const assinado = assinar(xml, cert, 'infDPS');
  const resumo = resumoValores(d, entrada.aliquota);

  const { rows } = await pool.query(
    `INSERT INTO notas (conta_id, empresa_id, tomador_id, ambiente, serie, ndps, id_dps, status, competencia, valor_servico, valor_liquido,
       descricao, tomador_nome, tomador_documento, dados, dps_xml, criado_por)
     VALUES ($1,$2,$3,$4,$5,$6,$7,'processando',$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
    [
      contaId, empresa.id, tomador?.id || null, empresa.ambiente, String(empresa.serie_dps), nDPS, id, d.dCompet,
      d.valores.vServ / 100, resumo.vLiq / 100, d.serv.xDescServ, tomador?.nome || null, tomador?.documento || null,
      JSON.stringify({ entrada, resumo, prestador: { razao_social: empresa.razao_social, documento: empresa.documento } }), assinado, usuarioId,
    ],
  );
  const notaId = rows[0].id;
  await enviar(pool, notaId, empresa, cert, assinado);
  return buscarNota(pool, contaId, notaId);
}

async function enviar(pool, notaId, empresa, cert, dpsAssinada) {
  const sefin = clienteSefin(empresa.ambiente, cert, empresa.conta_id);
  let r;
  try {
    r = await sefin.enviarDps(dpsAssinada);
  } catch (e) {
    if (!(e instanceof ErroComunicacao)) throw e;
    await pool.query(`UPDATE notas SET status = 'pendente', erros = $2 WHERE id = $1`, [notaId, JSON.stringify([{ codigo: 'COMUNICACAO', descricao: e.message }])]);
    return;
  }
  await gravarRetorno(pool, notaId, r);
}

async function gravarRetorno(pool, notaId, r) {
  if (r.ok && (r.nfseXml || r.chave)) {
    const n = resultadoNfse(r);
    await pool.query(
      `UPDATE notas SET status = 'autorizada', chave = $2, numero_nfse = $3, nfse_xml = $4, valor_liquido = COALESCE($5, valor_liquido),
         alertas = $6, erros = NULL, emitida_em = now() WHERE id = $1`,
      [notaId, n.chave, n.numero, r.nfseXml, n.vLiq, JSON.stringify(r.alertas || [])],
    );
  } else if (r.status >= 500) {
    await pool.query(`UPDATE notas SET status = 'pendente', erros = $2 WHERE id = $1`, [notaId, JSON.stringify(r.erros)]);
  } else {
    await pool.query(`UPDATE notas SET status = 'rejeitada', erros = $2 WHERE id = $1`, [notaId, JSON.stringify(r.erros)]);
  }
}

/**
 * Resolve uma nota pendente (sem resposta da Sefin): procura a DPS na Sefin; se a NFS-e existir,
 * baixa e grava; se não existir, reenvia a mesma DPS assinada.
 */
export async function verificar(pool, { contaId, notaId, empresa }) {
  const nota = await buscarNota(pool, contaId, notaId, { comXml: true });
  if (!nota) return null;
  if (!['pendente', 'processando'].includes(nota.status)) return nota;
  const cert = certificadoDaEmpresa(empresa);
  const sefin = clienteSefin(nota.ambiente, cert, empresa.conta_id);
  try {
    const c = await sefin.consultarDps(nota.id_dps);
    if (c.ok && c.chave) {
      const n = await sefin.consultarNfse(c.chave);
      await gravarRetorno(pool, notaId, { ...n, ok: true, chave: c.chave });
    } else if (c.status === 404) {
      await gravarRetorno(pool, notaId, await sefin.enviarDps(nota.dps_xml));
    }
  } catch (e) {
    if (!(e instanceof ErroComunicacao)) throw e;
    await pool.query(`UPDATE notas SET erros = $2 WHERE id = $1`, [notaId, JSON.stringify([{ codigo: 'COMUNICACAO', descricao: e.message }])]);
  }
  return buscarNota(pool, contaId, notaId);
}

export const MOTIVOS_CANCELAMENTO = { 1: 'Erro na emissão', 2: 'Serviço não prestado', 9: 'Outros' };

export async function cancelar(pool, { contaId, notaId, empresa, cMotivo, xMotivo }) {
  const nota = await buscarNota(pool, contaId, notaId);
  if (!nota) return null;
  if (nota.status !== 'autorizada') throw new ErroValidacao('Só é possível cancelar uma NFS-e autorizada');
  if (!MOTIVOS_CANCELAMENTO[cMotivo]) throw new ErroValidacao('Escolha o motivo do cancelamento');
  const motivo = String(xMotivo || '').trim();
  if (motivo.length < 15) throw new ErroValidacao('Descreva o motivo do cancelamento com pelo menos 15 caracteres');
  const cert = certificadoDaEmpresa(empresa);
  if (nota.ambiente !== 'simulacao') exigirCertificadoValido({ ...empresa, ambiente: nota.ambiente }, cert);
  const autor = documento(empresa.documento);
  const { xml } = montarPedidoCancelamento({
    tpAmb: nota.ambiente === 'producao' ? '1' : '2',
    verAplic: VER_APLIC,
    dhEvento: dataHoraBrasilia(),
    autorTipo: autor.tipo,
    autorDoc: autor.doc,
    chNFSe: nota.chave,
    cMotivo: String(cMotivo),
    xMotivo: motivo,
  });
  const assinado = assinar(xml, cert, 'infPedReg');
  const r = await clienteSefin(nota.ambiente, cert, empresa.conta_id).registrarEvento(nota.chave, assinado);
  if (!r.ok) {
    const e = new ErroValidacao(r.erros.map((x) => `${x.codigo ? x.codigo + ' - ' : ''}${x.descricao}`));
    e.status = 422;
    throw e;
  }
  await pool.query(`UPDATE notas SET status = 'cancelada', evento_xml = $2, cancel_motivo = $3, cancelada_em = now() WHERE id = $1`, [
    notaId,
    r.eventoXml || assinado,
    `${MOTIVOS_CANCELAMENTO[cMotivo]}: ${motivo}`,
  ]);
  return buscarNota(pool, contaId, notaId);
}

export async function buscarNota(pool, contaId, notaId, { comXml = false } = {}) {
  const campos = comXml ? 'n.*' : 'n.id, n.empresa_id, n.tomador_id, n.ambiente, n.serie, n.ndps, n.id_dps, n.status, n.competencia, n.valor_servico, n.valor_liquido, n.descricao, n.tomador_nome, n.tomador_documento, n.dados, n.chave, n.numero_nfse, n.erros, n.alertas, n.cancel_motivo, n.emitida_em, n.cancelada_em, n.criado_em';
  const { rows } = await pool.query(`SELECT ${campos}, e.razao_social AS empresa_nome FROM notas n JOIN empresas e ON e.id = n.empresa_id WHERE n.id = $1 AND n.conta_id = $2`, [notaId, contaId]);
  return rows[0] || null;
}
