// DANFSe para impressão (HTML). O documento oficial em PDF pode ser baixado do ADN pela rota /danfse.pdf.
import QRCode from 'qrcode';
import { tag, escXml as esc, centavos } from './nfse/util.js';
import { municipio } from './nfse/municipios.js';

const moeda = (v) => (v == null || v === '' || Number.isNaN(Number(v)) ? '-' : Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const docFmt = (d) => {
  const s = String(d || '');
  if (s.length === 14) return s.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
  if (s.length === 11) return s.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  return s;
};
const dataFmt = (d) => (d ? new Date(d).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '-');
const compFmt = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '-');
const cidade = (c) => {
  const m = municipio(c);
  return m ? `${m.nome} - ${m.uf}` : c || '-';
};
const num = (v) => {
  try {
    return centavos(v) / 100;
  } catch {
    return 0;
  }
};
const AMBIENTES = { simulacao: 'Simulação', homologacao: 'Homologação', producao: 'Produção' };
const SN = { 1: 'Não optante', 2: 'Optante - MEI', 3: 'Optante - ME/EPP' };

export async function danfseHtml({ nota, empresa, tomador }) {
  const xml = nota.nfse_xml || '';
  const valoresNfse = tag(xml, 'valores') || '';
  const r = nota.dados?.resumo || {};
  const e = nota.dados?.entrada || {};
  const val = (t, alt) => {
    const v = tag(valoresNfse, t);
    return v != null ? Number(v) : alt;
  };
  const urlConsulta = nota.chave ? `https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=${nota.chave}` : null;
  const qr = urlConsulta ? await QRCode.toString(urlConsulta, { type: 'svg', margin: 0, width: 110 }) : '';
  const aviso =
    nota.ambiente === 'simulacao'
      ? 'SIMULAÇÃO - SEM VALOR FISCAL'
      : nota.ambiente === 'homologacao'
        ? 'HOMOLOGAÇÃO (PRODUÇÃO RESTRITA) - SEM VALOR FISCAL'
        : nota.status === 'cancelada'
          ? 'NFS-e CANCELADA'
          : nota.status !== 'autorizada'
            ? 'DOCUMENTO NÃO AUTORIZADO'
            : '';
  const issRetido = e.issRetido;
  const linha = (rotulo, valor) => `<div><span>${esc(rotulo)}</span><b>${esc(valor ?? '-')}</b></div>`;

  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>DANFSe ${esc(nota.numero_nfse || nota.ndps)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  *{box-sizing:border-box} body{font:12px/1.35 Arial,Helvetica,sans-serif;color:#111;margin:0;background:#eee}
  .folha{width:210mm;min-height:297mm;margin:12px auto;background:#fff;padding:10mm;position:relative}
  h1{font-size:15px;margin:0} h2{font-size:11px;margin:0 0 4px;text-transform:uppercase;background:#f1f1f1;padding:3px 6px;border:1px solid #bbb}
  .topo{display:flex;justify-content:space-between;gap:12px;border:1px solid #bbb;padding:8px;margin-bottom:6px;align-items:center}
  .grade{display:grid;grid-template-columns:repeat(4,1fr);gap:4px 10px;padding:4px 6px 8px}
  .grade div{display:flex;flex-direction:column} .grade span{font-size:9px;color:#555;text-transform:uppercase} .grade .l2{grid-column:span 2} .grade .l4{grid-column:span 4}
  section{border:1px solid #bbb;border-top:0;margin-bottom:6px} section h2{border-left:0;border-right:0;border-top:1px solid #bbb}
  .desc{padding:6px;white-space:pre-wrap} .chave{font-family:monospace;font-size:11px;letter-spacing:.5px}
  .aviso{position:absolute;top:40%;left:0;right:0;text-align:center;font-size:30px;color:rgba(200,0,0,.18);transform:rotate(-20deg);font-weight:bold;pointer-events:none}
  .barra{text-align:center;margin:10px} .barra button{padding:8px 16px;font-size:14px;cursor:pointer}
  @media print{body{background:#fff}.folha{margin:0;width:auto;min-height:auto;padding:0}.barra{display:none}@page{size:A4;margin:10mm}}
</style></head><body>
<div class="barra"><button onclick="print()">Imprimir / salvar em PDF</button></div>
<div class="folha">
${aviso ? `<div class="aviso">${esc(aviso)}</div>` : ''}
<div class="topo">
  <div><h1>DANFSe v1.0</h1><div>Documento Auxiliar da NFS-e</div>
  <div style="margin-top:6px"><b>Chave de acesso</b><div class="chave">${esc(nota.chave || 'NFS-e não autorizada')}</div></div></div>
  <div class="grade" style="grid-template-columns:repeat(2,auto)">
    ${linha('Número da NFS-e', nota.numero_nfse || '-')}${linha('Competência', compFmt(nota.competencia))}
    ${linha('Emissão', dataFmt(nota.emitida_em || nota.criado_em))}${linha('DPS (série/número)', `${nota.serie} / ${nota.ndps}`)}
  </div>
  <div>${qr}</div>
</div>
<section><h2>Prestador / fornecedor</h2><div class="grade">
  ${linha('CNPJ / CPF', docFmt(empresa.documento))}${linha('Inscrição municipal', empresa.inscricao_municipal || '-')}${linha('Telefone', empresa.telefone || '-')}${linha('E-mail', empresa.email || '-')}
  <div class="l2"><span>Nome / razão social</span><b>${esc(empresa.razao_social)}</b></div>
  <div class="l2"><span>Endereço</span><b>${esc([empresa.logradouro, empresa.numero, empresa.complemento, empresa.bairro].filter(Boolean).join(', ') || '-')}</b></div>
  ${linha('Município', cidade(empresa.codigo_municipio))}${linha('CEP', empresa.cep || '-')}${linha('Simples Nacional', SN[empresa.op_simp_nac])}${linha('Ambiente', AMBIENTES[nota.ambiente] || nota.ambiente)}
</div></section>
<section><h2>Tomador do serviço</h2><div class="grade">
  ${tomador || nota.tomador_documento
    ? `${linha('CNPJ / CPF', docFmt(tomador?.documento || nota.tomador_documento))}${linha('Inscrição municipal', tomador?.inscricao_municipal || '-')}${linha('Telefone', tomador?.telefone || '-')}${linha('E-mail', tomador?.email || '-')}
  <div class="l2"><span>Nome / razão social</span><b>${esc(tomador?.nome || nota.tomador_nome)}</b></div>
  <div class="l2"><span>Endereço</span><b>${esc([tomador?.logradouro, tomador?.numero, tomador?.complemento, tomador?.bairro].filter(Boolean).join(', ') || '-')}</b></div>
  ${linha('Município', tomador?.codigo_municipio ? cidade(tomador.codigo_municipio) : '-')}${linha('CEP', tomador?.cep || '-')}`
    : '<div class="l4"><b>Tomador não identificado</b></div>'}
</div></section>
<section><h2>Serviço prestado</h2><div class="grade">
  ${linha('Código de tributação nacional', e.cTribNac || '-')}${linha('Código municipal', e.cTribMun || '-')}${linha('NBS', e.cNBS || '-')}${linha('Local da prestação', cidade(e.localPrestacao || empresa.codigo_municipio))}
</div><div class="desc">${esc(nota.descricao)}</div></section>
<section><h2>Valores e tributação</h2><div class="grade">
  ${linha('Valor do serviço', moeda(nota.valor_servico))}${linha('Desconto incondicionado', moeda(num(e.descontoIncond)))}${linha('Desconto condicionado', moeda(num(e.descontoCond)))}${linha('Base de cálculo ISS', moeda(val('vBC', (r.base ?? 0) / 100)))}
  ${linha('Alíquota ISS', `${val('pAliqAplic', r.aliquota ?? 0)}%`)}${linha('Valor do ISS', moeda(val('vISSQN', (r.vISS ?? 0) / 100)))}${linha('ISS retido', issRetido ? 'Sim' : 'Não')}${linha('Retenções federais', moeda(num(e.retIRRF) + num(e.retCSLL) + num(e.retCP)))}
  ${linha('Total de retenções', moeda(val('vTotalRet', (r.retencoes ?? 0) / 100)))}<div class="l2"></div>${linha('Valor líquido', moeda(val('vLiq', nota.valor_liquido)))}
</div></section>
${e.infComplementar || nota.cancel_motivo ? `<section><h2>Informações complementares</h2><div class="desc">${esc([e.infComplementar, nota.cancel_motivo ? `Cancelamento: ${nota.cancel_motivo}` : ''].filter(Boolean).join('\n'))}</div></section>` : ''}
${urlConsulta ? `<p style="font-size:10px">Consulte a autenticidade em ${esc(urlConsulta)}</p>` : ''}
</div></body></html>`;
}
