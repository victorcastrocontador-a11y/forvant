'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useConfigSections } from '@/components/config/sections';

export default function ConfigIndex() {
  const router = useRouter();
  const sections = useConfigSections();
  useEffect(() => { if (sections[0]) router.replace(`/configuracoes/${sections[0].key}`); }, [sections, router]);
  return null;
}
