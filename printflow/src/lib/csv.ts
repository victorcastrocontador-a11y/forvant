/** Gera e baixa um CSV (separador ;, BOM para abrir acentuado no Excel). */
export function downloadCsv(filename: string, rows: (string | number | undefined)[][]) {
  const body = rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\n');
  const blob = new Blob(['﻿' + body], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const num = (v: number) => v.toFixed(2).replace('.', ',');
