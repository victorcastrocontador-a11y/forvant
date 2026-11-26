import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Tabela de municípios do IBGE: { "3550308": ["São Paulo", "SP"], ... }
const tabela = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'municipios-ibge.json'), 'utf8'));
const semAcento = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const indice = Object.entries(tabela).map(([codigo, [nome, uf]]) => ({ codigo, nome, uf, busca: semAcento(`${nome} ${uf}`) }));

export function municipio(codigo) {
  const m = tabela[String(codigo || '')];
  return m ? { codigo: String(codigo), nome: m[0], uf: m[1] } : null;
}

export function buscarMunicipios(q, limite = 20) {
  const t = semAcento(q.trim());
  if (/^\d{7}$/.test(t)) return municipio(t) ? [municipio(t)] : [];
  if (t.length < 2) return [];
  const comeca = [];
  const contem = [];
  for (const m of indice) {
    if (m.busca.startsWith(t)) comeca.push(m);
    else if (m.busca.includes(t)) contem.push(m);
  }
  return [...comeca, ...contem].slice(0, limite).map(({ codigo, nome, uf }) => ({ codigo, nome, uf }));
}
