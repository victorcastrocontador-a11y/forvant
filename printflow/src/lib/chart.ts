export const moneyTick = (v: number) => (Math.abs(v) >= 1000 ? `R$ ${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k` : `R$ ${v}`);
export const tooltipStyle = { borderRadius: 12, border: '1px solid #E2E8F0', boxShadow: '0 10px 30px -10px rgba(0,0,0,.15)', fontSize: 12 };
export const axisTick = { fontSize: 11, fill: '#94A3B8' };
