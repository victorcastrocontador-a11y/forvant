export type Me = {
  id: string; organizationId: string; fullName: string; displayName: string; email: string;
  role: { key: string; name: string }; permissions: string[]; departmentIds: string[]; supervisedDepartmentIds: string[];
  mfaVerified: boolean; mfaSetupRequired: boolean; mfaRequired: boolean; mustChangePassword: boolean; timezone: string;
};

export type Department = {
  id: string; name: string; code: string; description: string | null; distributionMode: string; businessHoursId: string | null;
  isDefault: boolean; isDirectorate: boolean; sortOrder: number; active: boolean;
  members: { userId: string; isSupervisor: boolean; specialties: string[]; user: { displayName: string; status: string; active: boolean } }[];
};

export type UserRow = {
  id: string; displayName: string; fullName: string; jobTitle: string | null; status: string; active: boolean; primaryDepartmentId: string | null;
  avatarKey: string | null; departments: { departmentId: string; isSupervisor: boolean; specialties: string[] }[]; email?: string; roleId?: string;
  role?: { key: string; name: string }; maxConcurrentTickets?: number; totpEnabled?: boolean; lastLoginAt?: string | null; signature?: string | null;
  workSchedule?: { weekday: number; start: string; end: string }[] | null; extraPermissions?: string[]; deniedPermissions?: string[];
};

export type Tag = { id: string; name: string; color: string };

export type TicketListItem = {
  id: string; protocol: string; status: string; priority: string; subject: string | null; unreadCount: number;
  currentDepartmentId: string | null; assigneeId: string | null; lastMessageAt: string | null; lastMessagePreview: string | null;
  lastCustomerMessageAt: string | null; dueAt: string | null; firstResponseDueAt: string | null; firstHumanResponseAt: string | null;
  slaBreachedAt: string | null; slaPausedSince: string | null; openedAt: string; version: number;
  contact: { id: string; name: string; phones: { e164: string }[] };
  company: { id: string; legalName: string; tradeName: string | null; cnpj: string | null } | null;
  assignee: { id: string; displayName: string } | null; tags: Tag[];
};

export type Attachment = { id: string; fileName: string; mimeType: string; sizeBytes: number | null; status: string };

export type TimelineItem =
  | ({ entry: 'message' } & {
      id: string; ticketId: string | null; direction: 'inbound' | 'outbound' | 'system'; authorType: string; authorUserId: string | null; authorName: string | null;
      authorDepartment: string | null; type: string; body: string | null; bodySent: string | null; status: string; error: string | null;
      isIntervention: boolean; templateName: string | null; createdAt: string; attachments: Attachment[];
      replyTo: { id: string; body: string | null; type: string; authorName: string | null; direction: string } | null; ticket: { protocol: string } | null;
      meta: any;
    })
  | ({ entry: 'note' } & {
      id: string; ticketId: string; authorId: string; authorName?: string; kind: string; body: string; mentions: string[];
      createdAt: string; updatedAt: string; attachments: Attachment[];
    });

export type TicketDetail = Omit<TicketListItem, 'contact' | 'company'> & {
  conversationId: string; contactId: string; companyId: string | null; channelId: string; requestType: string | null; origin: string;
  rating: number | null; closeReason: string | null; scheduledFor: string | null; closedAt: string | null; resolvedAt: string | null;
  contact: Omit<TicketListItem['contact'], 'phones'> & {
    email: string | null; cpf: string | null; notes: string | null; personType: string; tags: Tag[];
    phones: { e164: string; isPrimary: boolean }[];
    companies: { companyId: string; role: string | null; verified: boolean; scopes: string[]; company: { id: string; legalName: string; tradeName: string | null; cnpj: string | null; taxRegime: string | null } }[];
  };
  company: (NonNullable<TicketListItem['company']> & { taxRegime: string | null; responsibleDepartmentId: string | null; portfolioOwnerId: string | null; notes: string | null }) | null;
  conversation: { id: string; lastInboundAt: string | null; currentTicketId: string | null; channel: { id: string; name: string; kind: string; displayPhone: string | null } };
  survey: { score: number | null; comment: string | null } | null;
  favorite: boolean; statusLabel: string; priorityLabel: string; windowOpen: boolean; isCurrent: boolean;
  permissions: { reply: boolean; manage: boolean; claim: boolean; supervise: boolean };
  protocolHistory: { id: string; protocol: string; status: string; subject: string | null; openedAt: string; closedAt: string | null; currentDepartmentId: string | null }[];
  documents: { id: string; fileName: string; mimeType: string; sizeBytes: number | null; createdAt: string }[];
  otherOpenTickets: { id: string; protocol: string; status: string; currentDepartmentId: string | null }[];
};

export type QuickReply = { id: string; departmentId: string | null; shortcut: string; title: string; body: string };

export type Notification = { id: string; type: string; title: string; body: string | null; ticketId: string | null; readAt: string | null; createdAt: string };

export type Page<T> = { data: T[]; nextCursor?: string | null; total?: number; page?: number };
