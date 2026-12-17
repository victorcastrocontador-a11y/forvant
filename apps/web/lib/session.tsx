'use client';
import { useQuery } from '@tanstack/react-query';
import { createContext, useContext } from 'react';
import { get } from './api';
import type { Me } from './types';

export const useMeQuery = () => useQuery({ queryKey: ['me'], queryFn: () => get<Me>('/auth/me'), staleTime: 60_000, retry: false });

const MeCtx = createContext<Me | null>(null);
export const MeProvider = MeCtx.Provider;

export function useMe(): Me {
  const me = useContext(MeCtx);
  if (!me) throw new Error('useMe fora da sessão');
  return me;
}

export function useCan() {
  const me = useMe();
  return (perm: string) => me.permissions.includes(perm);
}

/** Para onde mandar o usuário conforme o estado da sessão (2FA, troca de senha). */
export function pendingStep(me: Me): string | null {
  if (!me.mfaVerified) return '/entrar/verificacao';
  if (me.mfaSetupRequired) return '/primeiro-acesso/2fa';
  if (me.mustChangePassword) return '/primeiro-acesso/senha';
  return null;
}
