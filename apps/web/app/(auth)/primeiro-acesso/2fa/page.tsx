'use client';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { MfaSetup } from '@/components/MfaSetup';
import { get } from '@/lib/api';
import { pendingStep } from '@/lib/session';
import type { Me } from '@/lib/types';

export default function ForcedMfa() {
  const router = useRouter();
  const qc = useQueryClient();
  return (
    <>
      <h1>Proteja sua conta</h1>
      <p className="fv-sub at-mb">Seu perfil exige verificação em duas etapas para acessar a central de atendimento.</p>
      <MfaSetup onDone={async () => { qc.clear(); const me = await get<Me>('/auth/me'); router.replace(pendingStep(me) ?? '/atendimentos'); }} />
    </>
  );
}
