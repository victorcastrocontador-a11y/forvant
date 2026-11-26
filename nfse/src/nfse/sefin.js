// Cliente da API da Sefin Nacional (emissão) e do ADN (DANFSe), com autenticação mTLS pelo certificado A1.
import https from 'node:https';
import { gzipB64, gunzipB64, tag, soDigitos } from './util.js';
import { NS, VERSAO } from './dps.js';

export const URLS = {
  homologacao: {
    sefin: process.env.SEFIN_URL_HOMOLOGACAO || 'https://sefin.producaorestrita.nfse.gov.br/SefinNacional',
    adn: process.env.ADN_URL_HOMOLOGACAO || 'https://adn.producaorestrita.nfse.gov.br',
  },
  producao: {
    sefin: process.env.SEFIN_URL_PRODUCAO || 'https://sefin.nfse.gov.br/SefinNacional',
    adn: process.env.ADN_URL_PRODUCAO || 'https://adn.nfse.gov.br',
  },
};

export class ErroComunicacao extends Error {
  constructor(msg, causa) {
    super(msg);
    this.causa = causa;
    this.status = 502;
  }
}

function normalizarErros(body) {
  const lista = body?.erros || body?.Erros || body?.erro || [];
  const arr = Array.isArray(lista) ? lista : [lista];
  return arr
    .filter(Boolean)
    .map((e) => ({
      codigo: e.Codigo ?? e.codigo ?? '',
      descricao: e.Descricao ?? e.descricao ?? e.mensagem ?? String(e),
      complemento: e.Complemento ?? e.complemento ?? '',
    }));
}

function interpretar(status, body) {
  const ok = status >= 200 && status < 300;
  const nfseB64 = body?.nfseXmlGZipB64;
  const eventoB64 = body?.eventoXmlGZipB64;
  return {
    ok,
    status,
    chave: body?.chaveAcesso || null,
    idDps: body?.idDps || body?.idDPS || null,
    nfseXml: nfseB64 ? gunzipB64(nfseB64) : null,
    eventoXml: eventoB64 ? gunzipB64(eventoB64) : null,
    alertas: normalizarErros({ erros: body?.alertas || [] }),
    erros: ok ? [] : normalizarErros(body).length ? normalizarErros(body) : [{ codigo: String(status), descricao: body?.message || body?.title || 'Erro retornado pela Sefin', complemento: '' }],
    bruto: body,
  };
}

export class SefinClient {
  /** @param {{ ambiente: 'homologacao'|'producao', keyPem: string, certPem: string, timeoutMs?: number }} opts */
  constructor({ ambiente, keyPem, certPem, timeoutMs = 60000, urls, ca }) {
    this.urls = urls || URLS[ambiente];
    if (!this.urls) throw new Error(`Ambiente desconhecido: ${ambiente}`);
    this.agent = new https.Agent({ key: keyPem, cert: certPem, keepAlive: true, ca: ca || (process.env.SEFIN_CA_PEM ? [process.env.SEFIN_CA_PEM] : undefined) });
    this.timeoutMs = timeoutMs;
  }

  requisicao(base, metodo, caminho, corpo, { binario = false } = {}) {
    const url = new URL(base + caminho);
    const dados = corpo ? Buffer.from(JSON.stringify(corpo)) : null;
    return new Promise((resolve, reject) => {
      const req = https.request(
        url,
        {
          method: metodo,
          agent: this.agent,
          headers: { Accept: binario ? 'application/pdf' : 'application/json', ...(dados ? { 'Content-Type': 'application/json', 'Content-Length': dados.length } : {}) },
          timeout: this.timeoutMs,
        },
        (res) => {
          const partes = [];
          res.on('data', (c) => partes.push(c));
          res.on('end', () => {
            const buf = Buffer.concat(partes);
            if (binario && res.statusCode < 300) return resolve({ status: res.statusCode, body: buf });
            let body = null;
            const texto = buf.toString('utf8');
            try {
              body = texto ? JSON.parse(texto) : null;
            } catch {
              body = { message: texto.slice(0, 500) };
            }
            resolve({ status: res.statusCode, body });
          });
        },
      );
      req.on('timeout', () => req.destroy(new Error('Tempo esgotado aguardando a Sefin')));
      req.on('error', (e) => reject(new ErroComunicacao(`Falha de comunicação com a Sefin Nacional: ${e.message}`, e)));
      if (dados) req.write(dados);
      req.end();
    });
  }

  async enviarDps(dpsAssinada) {
    const { status, body } = await this.requisicao(this.urls.sefin, 'POST', '/nfse', { dpsXmlGZipB64: gzipB64(dpsAssinada) });
    return interpretar(status, body);
  }

  async consultarNfse(chave) {
    const { status, body } = await this.requisicao(this.urls.sefin, 'GET', `/nfse/${chave}`);
    return interpretar(status, body);
  }

  /** Recupera a chave da NFS-e gerada a partir do Id da DPS (útil quando a resposta do envio se perdeu). */
  async consultarDps(idDps) {
    const { status, body } = await this.requisicao(this.urls.sefin, 'GET', `/dps/${idDps}`);
    return interpretar(status, body);
  }

  async registrarEvento(chave, pedidoAssinado) {
    const { status, body } = await this.requisicao(this.urls.sefin, 'POST', `/nfse/${chave}/eventos`, { pedidoRegistroEventoXmlGZipB64: gzipB64(pedidoAssinado) });
    return interpretar(status, body);
  }

  async baixarDanfse(chave) {
    const { status, body } = await this.requisicao(this.urls.adn, 'GET', `/danfse/${chave}`, null, { binario: true });
    if (status >= 300) throw new ErroComunicacao(`ADN não devolveu o DANFSe (HTTP ${status})`);
    return body;
  }
}

// ---------------------------------------------------------------------------------------------
// Simulador: responde como a Sefin, sem rede e sem certificado. Serve para demonstração e testes.
// As notas geradas aqui NÃO têm validade fiscal.
// ---------------------------------------------------------------------------------------------

function dvChave(base) {
  let soma = 0;
  let peso = 2;
  for (let i = base.length - 1; i >= 0; i--) {
    soma += Number(base[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const r = soma % 11;
  return r < 2 ? 0 : 11 - r;
}

/** Chave de acesso (50): cMun(7) + ambGer(1) + tpInsc(1) + inscrição(14) + nNFSe(13) + AAMM(4) + cNum(9) + DV(1). */
export function chaveAcesso({ cMun, tpInsc, inscricao, nNFSe, data = new Date(), cNum }) {
  const aamm = data.toISOString().slice(2, 4) + data.toISOString().slice(5, 7);
  const cod = String(cNum ?? Math.floor(Math.random() * 1e9)).padStart(9, '0');
  const base = `${soDigitos(cMun).padStart(7, '0')}2${tpInsc}${soDigitos(inscricao).padStart(14, '0')}${String(nNFSe).padStart(13, '0')}${aamm}${cod}`;
  return base + dvChave(base);
}

export class SefinSimulada {
  /** @param escopo separa os dados simulados de cada conta do SaaS (na Sefin real o emitente é o CNPJ). */
  constructor(escopo = '') {
    if (!SefinSimulada.escopos.has(escopo)) SefinSimulada.escopos.set(escopo, new Map());
    this.notas = SefinSimulada.escopos.get(escopo);
  }

  async enviarDps(dpsAssinada) {
    const id = /Id="(DPS\d{42})"/.exec(dpsAssinada)?.[1];
    const erros = [];
    if (!id) erros.push({ Codigo: 'E0001', Descricao: 'Id da DPS ausente ou inválido' });
    if (!/<Signature/.test(dpsAssinada)) erros.push({ Codigo: 'E1235', Descricao: 'DPS sem assinatura digital' });
    if (erros.length) return interpretar(400, { erros });
    if (this.notas.has(id)) return interpretar(400, { erros: [{ Codigo: 'E0014', Descricao: 'Conjunto de Série e Número da DPS já existe para o emitente' }] });
    const cMun = tag(dpsAssinada, 'cLocEmi');
    const doc = tag(tag(dpsAssinada, 'prest'), 'CNPJ') || tag(tag(dpsAssinada, 'prest'), 'CPF');
    const nNFSe = this.notas.size + 1;
    const chave = chaveAcesso({ cMun, tpInsc: doc.length === 14 ? '2' : '1', inscricao: doc, nNFSe });
    const agora = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 19) + '-03:00';
    const dps = dpsAssinada.replace(/^<\?xml[^>]*>/, '');
    const nfseXml =
      `<NFSe xmlns="${NS}" versao="${VERSAO}"><infNFSe Id="NFS${chave}"><xLocEmi>SIMULACAO</xLocEmi><xLocPrestacao>SIMULACAO</xLocPrestacao>` +
      `<nNFSe>${nNFSe}</nNFSe><cLocIncid>${cMun}</cLocIncid><xLocIncid>SIMULACAO</xLocIncid><xTribNac>Serviço simulado</xTribNac>` +
      `<verAplic>SIMULADOR</verAplic><ambGer>2</ambGer><tpEmis>1</tpEmis><procEmi>1</procEmi><cStat>100</cStat><dhProc>${agora}</dhProc><nDFSe>${nNFSe}</nDFSe>` +
      `${dps}</infNFSe></NFSe>`; // sem grupo de valores: o sistema usa a própria estimativa
    this.notas.set(id, { chave, nfseXml, eventos: [] });
    return interpretar(201, { tipoAmbiente: 2, versaoAplicativo: 'SIMULADOR', dataHoraProcessamento: agora, idDps: id, chaveAcesso: chave, nfseXmlGZipB64: gzipB64(nfseXml), alertas: [] });
  }

  async consultarNfse(chave) {
    for (const n of this.notas.values()) if (n.chave === chave) return interpretar(200, { chaveAcesso: chave, nfseXmlGZipB64: gzipB64(n.nfseXml) });
    return interpretar(404, { erros: [{ Codigo: 'E404', Descricao: 'NFS-e não encontrada' }] });
  }

  async consultarDps(idDps) {
    const n = this.notas.get(idDps);
    return n ? interpretar(200, { idDps, chaveAcesso: n.chave }) : interpretar(404, { erros: [{ Codigo: 'E404', Descricao: 'DPS não encontrada' }] });
  }

  async registrarEvento(chave, pedidoAssinado) {
    const nota = [...this.notas.values()].find((n) => n.chave === chave);
    if (!nota) return interpretar(404, { erros: [{ Codigo: 'E404', Descricao: 'NFS-e não encontrada' }] });
    if (nota.eventos.includes('101101')) return interpretar(400, { erros: [{ Codigo: 'E0840', Descricao: 'NFS-e já cancelada' }] });
    nota.eventos.push('101101');
    const eventoXml = `<evento xmlns="${NS}" versao="${VERSAO}"><infEvento Id="EVT${chave}101101001"><verAplic>SIMULADOR</verAplic><ambGer>2</ambGer><nSeqEvento>1</nSeqEvento><dhProc>${new Date().toISOString()}</dhProc>${pedidoAssinado.replace(/^<\?xml[^>]*>/, '')}</infEvento></evento>`;
    return interpretar(201, { eventoXmlGZipB64: gzipB64(eventoXml) });
  }

  async baixarDanfse() {
    throw new ErroComunicacao('DANFSe oficial não existe no modo de simulação; use a versão para impressão');
  }
}
SefinSimulada.escopos = new Map();

export function clienteSefin(ambiente, cert, escopo) {
  if (ambiente === 'simulacao') return new SefinSimulada(String(escopo ?? ''));
  if (!cert) {
    const e = new Error('Cadastre o certificado digital A1 da empresa antes de emitir');
    e.status = 400;
    throw e;
  }
  return new SefinClient({ ambiente, keyPem: cert.keyPem, certPem: cert.certPem });
}
