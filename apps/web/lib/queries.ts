'use client';
import { useQuery } from '@tanstack/react-query';
import { get } from './api';
import type { Department, QuickReply, Tag, UserRow } from './types';

export const useDepartments = () => useQuery({ queryKey: ['departments'], queryFn: () => get<Department[]>('/departments'), staleTime: 60_000 });
export const useUsers = () => useQuery({ queryKey: ['users'], queryFn: () => get<UserRow[]>('/users'), staleTime: 60_000 });
export const useTags = () => useQuery({ queryKey: ['tags'], queryFn: () => get<Tag[]>('/tags'), staleTime: 300_000 });
export const useQuickReplies = () => useQuery({ queryKey: ['quick-replies'], queryFn: () => get<QuickReply[]>('/quick-replies'), staleTime: 300_000 });

export function deptName(deps: Department[] | undefined, id: string | null | undefined) {
  if (!id) return 'Sem departamento';
  return deps?.find((d) => d.id === id)?.name ?? '—';
}
