'use client';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { ChangePassword } from '@/components/ChangePassword';
import { get } from '@/lib/api';
import { pendingStep } from '@/lib/session';
import type { Me } from '@/lib/types';

export default function ForcedPassword() {
  const router = useRouter();
  const qc = useQueryClient();
  return (
    <>
      <h1>Defina sua senha</h1>
      <p className="fv-sub at-mb">Sua senha foi criada ou redefinida pelo administrador. Escolha uma senha pessoal para continuar.</p>
      <ChangePassword onDone={async () => { qc.clear(); const me = await get<Me>('/auth/me'); router.replace(pendingStep(me) ?? '/atendimentos'); }} />
    </>
  );
}
