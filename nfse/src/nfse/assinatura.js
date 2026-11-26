// Assinatura XMLDSig envelopada (enveloped) do elemento com atributo Id (infDPS / infPedReg).
import { SignedXml } from 'xml-crypto';

const C14N = 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315';
const ENVELOPED = 'http://www.w3.org/2000/09/xmldsig#enveloped-signature';
const ALGORITMOS = {
  sha256: { assinatura: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256', digest: 'http://www.w3.org/2001/04/xmlenc#sha256' },
  sha1: { assinatura: 'http://www.w3.org/2000/09/xmldsig#rsa-sha1', digest: 'http://www.w3.org/2000/09/xmldsig#sha1' },
};

/**
 * Assina o XML. A assinatura é inserida como último filho do elemento raiz (DPS / pedRegEvento),
 * referenciando o Id do primeiro filho (infDPS / infPedReg), como exige o leiaute.
 */
export function assinarXml(xml, { keyPem, certBase64 }, { elemento, algoritmo = process.env.NFSE_ALGORITMO_ASSINATURA || 'sha256' } = {}) {
  const alg = ALGORITMOS[algoritmo] || ALGORITMOS.sha256;
  const idMatch = new RegExp(`<${elemento}[^>]*\\sId="([^"]+)"`).exec(xml);
  if (!idMatch) throw new Error(`Elemento ${elemento} com Id não encontrado`);
  const sig = new SignedXml({
    privateKey: keyPem,
    signatureAlgorithm: alg.assinatura,
    canonicalizationAlgorithm: C14N,
    getKeyInfoContent: () => `<X509Data><X509Certificate>${certBase64}</X509Certificate></X509Data>`,
  });
  sig.addReference({
    xpath: `//*[local-name(.)='${elemento}']`,
    uri: `#${idMatch[1]}`,
    transforms: [ENVELOPED, C14N],
    digestAlgorithm: alg.digest,
  });
  sig.computeSignature(xml, { location: { reference: `//*[local-name(.)='${elemento}']`, action: 'after' } });
  return sig.getSignedXml();
}

/** Confere a assinatura (usado nos testes e para validar XMLs recebidos). */
export function verificarAssinatura(xml, certPem) {
  const sigXml = /<Signature[\s\S]*<\/Signature>/.exec(xml)?.[0];
  if (!sigXml) return false;
  const sig = new SignedXml({ publicCert: certPem });
  sig.loadSignature(sigXml);
  try {
    return sig.checkSignature(xml);
  } catch {
    return false;
  }
}
