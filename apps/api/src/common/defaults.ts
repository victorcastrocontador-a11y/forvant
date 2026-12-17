import { DEFAULT_MFA_ROLES } from './permissions';

export type SignatureMode = 'every_message' | 'first_message' | 'first_and_after_transfer' | 'none';

export interface OrgSettings {
  signatureMode: SignatureMode;
  signatureFormat: string;
  reopenWindowHours: number;
  surveyEnabled: boolean;
  introOnAssign: boolean;
  closingMessageEnabled: boolean;
  transferMessageEnabled: boolean;
  mfaRequiredRoles: string[];
  slaWarnPercent: number;
  surveyCommentMinutes: number;
  retention: { messagesDays: number; webhookEventsDays: number; sessionsDays: number };
}

export const DEFAULT_ORG_SETTINGS: OrgSettings = {
  signatureMode: 'first_and_after_transfer',
  signatureFormat: '*{{atendente.nome}} | {{atendente.departamento}}*',
  reopenWindowHours: 24,
  surveyEnabled: true,
  introOnAssign: true,
  closingMessageEnabled: true,
  transferMessageEnabled: true,
  mfaRequiredRoles: DEFAULT_MFA_ROLES,
  slaWarnPercent: 80,
  surveyCommentMinutes: 30,
  retention: { messagesDays: 1825, webhookEventsDays: 30, sessionsDays: 90 },
};

export function orgSettings(raw: unknown): OrgSettings {
  const s = (raw ?? {}) as Partial<OrgSettings>;
  return { ...DEFAULT_ORG_SETTINGS, ...s, retention: { ...DEFAULT_ORG_SETTINGS.retention, ...(s.retention ?? {}) } };
}

/** Mensagens automáticas padrão (seção 6 da especificação). Todas editáveis pelo administrador. */
export const DEFAULT_AUTO_MESSAGES: Record<string, { label: string; body: string }> = {
  opening: {
    label: 'Abertura de atendimento',
    body:
      'Olá! Seja bem-vindo(a) à {{organizacao.nome}}.\n\nSua solicitação foi registrada em nossa central de atendimento.\n\nProtocolo: {{protocolo}}\n\nEm breve, um de nossos especialistas dará continuidade ao seu atendimento.',
  },
  agent_intro: {
    label: 'Identificação do atendente',
    body:
      'Olá! Meu nome é {{atendente.nome}}, sou responsável pelo {{atendente.departamento}} da {{organizacao.nome}}.\n\nA partir deste momento, darei continuidade à sua solicitação.\n\nProtocolo: {{protocolo}}\n\nComo posso ajudar?',
  },
  transfer: {
    label: 'Transferência de atendimento',
    body:
      'Sua solicitação foi direcionada ao {{departamento}} para continuidade do atendimento.\n\nNovo responsável: {{atendente.nome}}\nDepartamento: {{departamento}}\nProtocolo: {{protocolo}}\n\nTodo o histórico foi encaminhado ao responsável, não sendo necessário repetir as informações.',
  },
  closing: {
    label: 'Encerramento',
    body:
      'Seu atendimento foi concluído!\n\nProtocolo: {{protocolo}}\nDepartamento: {{departamento}}\nResponsável: {{atendente.nome}}\n\nA {{organizacao.nome}} agradece seu contato.',
  },
  out_of_hours: {
    label: 'Fora do horário de atendimento',
    body:
      'Olá! Recebemos sua mensagem.\n\nNo momento, estamos fora do nosso horário de atendimento. Sua solicitação foi registrada e será analisada no próximo período de expediente.\n\nProtocolo: {{protocolo}}',
  },
  holiday: {
    label: 'Feriado / recesso / férias coletivas',
    body:
      'Olá! Recebemos sua mensagem.\n\nHoje não há expediente em nosso escritório. Sua solicitação foi registrada e será analisada no próximo dia útil.\n\nProtocolo: {{protocolo}}',
  },
  bot_menu: {
    label: 'Menu do chatbot (cabeçalho)',
    body: 'Olá! Você está na central de atendimento da {{organizacao.nome}}.\n\nSelecione o departamento desejado:',
  },
  bot_invalid: {
    label: 'Chatbot: opção inválida',
    body: 'Não entendi sua resposta. Por favor, responda apenas com o número de uma das opções abaixo:',
  },
  bot_to_human: {
    label: 'Chatbot: encaminhamento para atendente',
    body: 'Certo! Vou encaminhar sua solicitação para um de nossos atendentes. Aguarde um momento, por favor.',
  },
  bot_company_question: {
    label: 'Chatbot: identificação da empresa',
    body: 'Sua solicitação se refere a qual empresa? Responda com o número:',
  },
  survey_request: {
    label: 'Pesquisa de satisfação',
    body:
      'Como você avalia o atendimento recebido pela {{organizacao.nome}}?\n\n1 — Muito insatisfeito\n2 — Insatisfeito\n3 — Regular\n4 — Satisfeito\n5 — Muito satisfeito',
  },
  survey_thanks: {
    label: 'Pesquisa: agradecimento',
    body: 'Obrigado pela sua avaliação! Se desejar, escreva um comentário sobre o atendimento.',
  },
  survey_comment_thanks: {
    label: 'Pesquisa: comentário recebido',
    body: 'Comentário registrado. Muito obrigado!',
  },
};

export interface BotOption {
  key: string;
  label: string;
  departmentId: string | null;
  human?: boolean;
}
export interface BotFlow {
  enabled: boolean;
  maxAttempts: number;
  askCompany: boolean;
  options: BotOption[];
}

export const DEFAULT_DEPARTMENTS = [
  { code: 'ATD', name: 'Atendimento e Relacionamento', isDefault: true },
  { code: 'CTB', name: 'Departamento Contábil' },
  { code: 'FIS', name: 'Departamento Fiscal' },
  { code: 'DP', name: 'Departamento Pessoal' },
  { code: 'SOC', name: 'Departamento Societário' },
  { code: 'FIN', name: 'Departamento Financeiro' },
  { code: 'COM', name: 'Comercial' },
  { code: 'CTR', name: 'Consultoria Tributária' },
  { code: 'DIR', name: 'Diretoria', isDirectorate: true },
];

/** Menu do exemplo da seção 10. */
export const DEFAULT_BOT_MENU: { key: string; label: string; code: string | null; human?: boolean }[] = [
  { key: '1', label: 'Contábil', code: 'CTB' },
  { key: '2', label: 'Fiscal', code: 'FIS' },
  { key: '3', label: 'Departamento Pessoal', code: 'DP' },
  { key: '4', label: 'Financeiro', code: 'FIN' },
  { key: '5', label: 'Societário', code: 'SOC' },
  { key: '6', label: 'Comercial', code: 'COM' },
  { key: '7', label: 'Outros assuntos', code: 'ATD' },
  { key: '0', label: 'Falar com um atendente', code: 'ATD', human: true },
];

export const STATUS_LABELS: Record<string, string> = {
  new: 'Novo',
  awaiting_distribution: 'Aguardando distribuição',
  awaiting_agent: 'Aguardando atendente',
  in_progress: 'Em atendimento',
  awaiting_customer: 'Aguardando retorno do cliente',
  awaiting_internal: 'Aguardando resolução interna',
  transfer_pending: 'Transferência pendente',
  scheduled: 'Agendado',
  resolved: 'Resolvido',
  closed: 'Encerrado',
  reopened: 'Reaberto',
  cancelled: 'Cancelado',
};
export const PRIORITY_LABELS: Record<string, string> = { low: 'Baixa', normal: 'Normal', high: 'Alta', urgent: 'Urgente' };

export const FINAL_STATUSES = ['resolved', 'closed', 'cancelled'] as const;
export const ACTIVE_STATUSES = [
  'new', 'awaiting_distribution', 'awaiting_agent', 'in_progress', 'awaiting_customer', 'awaiting_internal',
  'transfer_pending', 'scheduled', 'reopened',
] as const;
export const WORKING_STATUSES = ['awaiting_agent', 'in_progress', 'awaiting_customer', 'awaiting_internal', 'transfer_pending', 'scheduled', 'reopened'] as const;
