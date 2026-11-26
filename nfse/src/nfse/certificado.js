// Leitura do certificado digital A1 (arquivo .pfx/.p12, padrão ICP-Brasil).
import forge from 'node-forge';

// OIDs ICP-Brasil gravados no SubjectAltName (otherName): CNPJ da empresa e dados do responsável (CPF).
const OID_CNPJ = '2.16.76.1.3.3';
const OID_PF = '2.16.76.1.3.1';

function documentoIcp(cert) {
  const ext = cert.getExtension('subjectAltName');
  const docs = {};
  if (ext && ext.value) {
    try {
      const asn = forge.asn1.fromDer(ext.value);
      for (const nome of asn.value || []) {
        if (nome.tagClass !== forge.asn1.Class.CONTEXT_SPECIFIC || nome.type !== 0) continue;
        const [oidNode, valorNode] = nome.value;
        const oid = forge.asn1.derToOid(oidNode.value);
        let valor = valorNode?.value?.[0]?.value ?? valorNode?.value;
        if (typeof valor !== 'string') continue;
        valor = valor.replace(/\D/g, '');
        if (oid === OID_CNPJ) docs.cnpj = valor.slice(0, 14);
        if (oid === OID_PF) docs.cpf = valor.slice(8, 19); // data de nascimento (8) + CPF (11)
      }
    } catch {
      /* SubjectAltName fora do padrão: segue com o CN */
    }
  }
  const cn = cert.subject.getField('CN')?.value || '';
  if (!docs.cnpj) {
    const m = /:(\d{14})\b/.exec(cn);
    if (m) docs.cnpj = m[1];
  }
  if (!docs.cpf && !docs.cnpj) {
    const m = /:(\d{11})\b/.exec(cn);
    if (m) docs.cpf = m[1];
  }
  return docs;
}

/**
 * Abre um .pfx e devolve chave e certificado em PEM, além dos dados para exibição.
 * Lança erro com mensagem amigável se a senha estiver errada ou o arquivo for inválido.
 */
export function lerPfx(pfx, senha) {
  let p12;
  try {
    const der = forge.util.createBuffer(Buffer.from(pfx).toString('binary'));
    p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(der), senha ?? '');
  } catch (e) {
    const msg = /MAC|password|Invalid/i.test(e.message) ? 'Senha do certificado incorreta' : 'Arquivo de certificado inválido (use o .pfx ou .p12 do certificado A1)';
    const err = new Error(msg);
    err.status = 400;
    throw err;
  }
  const keyBags = [
    ...(p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] || []),
    ...(p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] || []),
  ];
  const certBags = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || [];
  const key = keyBags.find((b) => b.key)?.key;
  if (!key) {
    const err = new Error('O arquivo não contém a chave privada do certificado');
    err.status = 400;
    throw err;
  }
  // Certificado do titular: aquele cuja chave pública corresponde à chave privada.
  const cert =
    certBags.map((b) => b.cert).find((c) => c && c.publicKey.n && c.publicKey.n.equals(key.n)) || certBags[0]?.cert;
  if (!cert) {
    const err = new Error('O arquivo não contém o certificado');
    err.status = 400;
    throw err;
  }
  const certPem = forge.pki.certificateToPem(cert);
  const keyPem = forge.pki.privateKeyToPem(key);
  const docs = documentoIcp(cert);
  return {
    keyPem,
    certPem,
    certBase64: certPem.replace(/-----(BEGIN|END) CERTIFICATE-----|\s/g, ''),
    titular: cert.subject.getField('CN')?.value || '',
    emissor: cert.issuer.getField('CN')?.value || '',
    validoDe: cert.validity.notBefore,
    validoAte: cert.validity.notAfter,
    cnpj: docs.cnpj || null,
    cpf: docs.cpf || null,
    serial: cert.serialNumber,
  };
}

/** Gera um certificado autoassinado no formato ICP-Brasil, para testes e para o modo de simulação. */
export function gerarCertificadoTeste({ cnpj = '11222333000181', nome = 'EMPRESA TESTE LTDA', senha = '1234', dias = 365 } = {}) {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01' + forge.util.bytesToHex(forge.random.getBytesSync(8));
  cert.validity.notBefore = new Date(Date.now() - 86400000);
  cert.validity.notAfter = new Date(Date.now() + dias * 86400000);
  const attrs = [{ name: 'commonName', value: `${nome}:${cnpj}` }, { name: 'countryName', value: 'BR' }, { name: 'organizationName', value: 'ICP-Brasil' }];
  cert.setSubject(attrs);
  cert.setIssuer([{ name: 'commonName', value: 'AC TESTE' }, { name: 'countryName', value: 'BR' }]);
  const otherName = forge.asn1.create(forge.asn1.Class.CONTEXT_SPECIFIC, 0, true, [
    forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.OID, false, forge.asn1.oidToDer(OID_CNPJ).getBytes()),
    forge.asn1.create(forge.asn1.Class.CONTEXT_SPECIFIC, 0, true, [forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.OCTETSTRING, false, cnpj)]),
  ]);
  const san = forge.asn1.create(forge.asn1.Class.UNIVERSAL, forge.asn1.Type.SEQUENCE, true, [otherName]);
  cert.setExtensions([
    { name: 'basicConstraints', cA: false },
    { name: 'keyUsage', digitalSignature: true, keyEncipherment: true, nonRepudiation: true },
    { name: 'extKeyUsage', clientAuth: true },
    { id: '2.5.29.17', critical: false, value: forge.asn1.toDer(san).getBytes() },
  ]);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const p12 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], senha, { algorithm: '3des' });
  return Buffer.from(forge.asn1.toDer(p12).getBytes(), 'binary');
}
