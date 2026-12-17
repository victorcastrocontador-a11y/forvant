'use client';
import { useCan, useMe } from '@/lib/session';

export type Section = { key: string; label: string; icon: string; group: string };

export function useConfigSections(): Section[] {
  const can = useCan();
  const me = useMe();
  const supervisor = me.supervisedDepartmentIds.length > 0;
  const all: (Section | false)[] = [
    can('settings.manage') && { key: 'organizacao', label: 'Organização', icon: 'escritorio', group: 'Geral' },
    can('settings.manage') && { key: 'mensagens', label: 'Mensagens automáticas', icon: 'x-mensagem', group: 'Geral' },
    can('settings.manage') && { key: 'chatbot', label: 'Chatbot de triagem', icon: 'ia', group: 'Geral' },
    can('settings.manage') && { key: 'expediente', label: 'Expediente e feriados', icon: 'agenda', group: 'Geral' },
    can('settings.manage') && { key: 'sla', label: 'Prazos (SLA)', icon: 'relogio', group: 'Geral' },
    (can('quickreply.manage') || supervisor || can('ticket.reply')) && { key: 'respostas', label: 'Respostas rápidas', icon: 'x-raio', group: 'Geral' },
    can('tag.manage') && { key: 'etiquetas', label: 'Etiquetas', icon: 'pasta', group: 'Geral' },
    can('user.manage') && { key: 'usuarios', label: 'Usuários', icon: 'usuarios', group: 'Equipe' },
    (can('department.manage') || supervisor) && { key: 'departamentos', label: 'Departamentos', icon: 'pessoas', group: 'Equipe' },
    can('user.manage') && { key: 'perfis', label: 'Perfis de acesso', icon: 'escudo', group: 'Equipe' },
    can('channel.manage') && { key: 'canais', label: 'WhatsApp e integrações', icon: 'whatsapp', group: 'Integrações' },
    can('audit.read') && { key: 'auditoria', label: 'Auditoria', icon: 'historico', group: 'Segurança' },
  ];
  return all.filter(Boolean) as Section[];
}
