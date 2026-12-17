/** Catálogo de permissões (RBAC). Ver SECURITY.md §3. */
export const PERMISSIONS = {
  'ticket.read_all': 'Ver protocolos de todos os departamentos',
  'ticket.manage_all': 'Gerenciar protocolos de todos os departamentos',
  'ticket.reply': 'Responder clientes nos protocolos atribuídos',
  'ticket.intervene': 'Intervir/responder em protocolo de outro atendente (supervisão)',
  'ticket.claim': 'Assumir protocolos da fila',
  'ticket.assign': 'Atribuir protocolos a atendentes (supervisão)',
  'ticket.transfer': 'Transferir protocolos',
  'ticket.create': 'Abrir protocolos manualmente',
  'contact.read': 'Consultar clientes',
  'contact.write': 'Cadastrar e alterar clientes',
  'contact.delete': 'Excluir clientes',
  'contact.import': 'Importar clientes',
  'user.manage': 'Gerenciar usuários e permissões',
  'department.manage': 'Gerenciar departamentos',
  'settings.manage': 'Configurações gerais, mensagens automáticas, chatbot, SLA e horários',
  'channel.manage': 'Gerenciar números de WhatsApp e integrações',
  'quickreply.manage': 'Gerenciar respostas rápidas',
  'tag.manage': 'Gerenciar etiquetas',
  'report.view': 'Ver dashboard e indicadores',
  'report.export': 'Exportar relatórios',
  'survey.manage': 'Acompanhar avaliações de atendimento',
  'audit.read': 'Consultar trilha de auditoria',
} as const;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export const DEFAULT_ROLES: { key: string; name: string; permissions: Permission[] }[] = [
  { key: 'admin', name: 'Administrador', permissions: ALL_PERMISSIONS },
  {
    key: 'supervisor',
    name: 'Supervisor',
    permissions: [
      'ticket.reply', 'ticket.intervene', 'ticket.claim', 'ticket.assign', 'ticket.transfer', 'ticket.create',
      'contact.read', 'contact.write', 'quickreply.manage', 'tag.manage', 'report.view', 'report.export', 'survey.manage',
    ],
  },
  {
    key: 'agent',
    name: 'Atendente',
    permissions: ['ticket.reply', 'ticket.claim', 'ticket.transfer', 'ticket.create', 'contact.read', 'contact.write'],
  },
  { key: 'auditor', name: 'Auditor', permissions: ['ticket.read_all', 'contact.read', 'report.view', 'audit.read'] },
];

/** Papéis que exigem 2FA por padrão. */
export const DEFAULT_MFA_ROLES = ['admin', 'supervisor', 'auditor'];

export function effectivePermissions(rolePerms: string[], extra: string[], denied: string[]): Set<string> {
  const s = new Set([...rolePerms, ...extra]);
  for (const d of denied) s.delete(d);
  return s;
}
