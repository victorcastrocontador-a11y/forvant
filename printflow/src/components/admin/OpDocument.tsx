import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import type { OpDocVersion, ProductionOrder } from '../../types';
import { Logo } from '../ProductArt';
import { fmtDateTime } from '../../lib/format';

/** OP-019/020: documento da OP (impressão/PDF) com QR Code que abre a OP no backoffice. */
export function OpDocument({ op, version, current }: { op: ProductionOrder; version: OpDocVersion; current: boolean }) {
  const [qr, setQr] = useState('');
  const url = `${window.location.origin}/admin/ops/${op.id}`;
  useEffect(() => {
    QRCode.toDataURL(url, { margin: 1, width: 180 }).then(setQr).catch(() => setQr(''));
  }, [url]);
  const rows = Object.entries(version.snapshot);
  return (
    <div className="print-area mx-auto w-full max-w-[780px] bg-white p-6 text-[12px] text-black sm:p-8">
      <div className="flex items-start justify-between gap-4 border-b-2 border-black pb-3">
        <div>
          <Logo />
          <p className="mt-2 text-lg font-extrabold">ORDEM DE PRODUÇÃO OFFSET</p>
          <p className="text-2xl font-black tracking-tight">{op.number}</p>
        </div>
        <div className="text-right">
          {qr && <img src={qr} alt={`QR Code da ${op.number}`} className="ml-auto h-24 w-24" />}
          <p className="mt-1 text-[10px]">Versão {version.version} {current ? '— VIGENTE' : '— SUBSTITUÍDA'}</p>
          <p className="text-[10px]">{fmtDateTime(version.at)} · {version.by}</p>
        </div>
      </div>
      {!current && <p className="mt-2 border border-black p-1 text-center font-bold">DOCUMENTO SUBSTITUÍDO — NÃO USAR NA PRODUÇÃO</p>}
      <table className="mt-3 w-full border-collapse">
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k} className="border-b border-slate-300 align-top">
              <th className="w-44 py-1.5 pr-3 text-left font-bold">{k}</th>
              <td className="break-words py-1.5">{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-4 grid grid-cols-3 gap-3 text-[10px]">
        {['Impressão: operador / data', 'Acabamento: responsável / data', 'Conferência: aprovado por'].map((x) => <div key={x} className="h-14 border border-black p-1">{x}</div>)}
      </div>
      <p className="mt-3 text-[10px] text-slate-600">Motivo desta versão: {version.reason}. O QR Code abre a OP no backoffice e exige login.</p>
    </div>
  );
}
