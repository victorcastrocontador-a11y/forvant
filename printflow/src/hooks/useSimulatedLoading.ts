import { useEffect, useState } from 'react';

/**
 * Simula a latência de uma API para exibir estados de carregamento.
 * TODO(banco de dados): substituir pelo estado real das requisições (ex.: React Query `isLoading`).
 */
export function useSimulatedLoading(key: string, ms = 380) {
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    setLoading(true);
    const t = setTimeout(() => setLoading(false), ms);
    return () => clearTimeout(t);
  }, [key, ms]);
  return loading;
}
