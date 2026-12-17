'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { Fragment } from 'react';
import { useConfigSections } from '@/components/config/sections';
import { Icon } from '@/components/Icon';
import { Empty } from '@/components/ui';
import { OrgSettings } from '@/components/config/OrgSettings';
import { AutoMessages } from '@/components/config/AutoMessages';
import { BotFlow } from '@/components/config/BotFlow';
import { BusinessHours } from '@/components/config/BusinessHours';
import { SlaPolicies } from '@/components/config/SlaPolicies';
import { QuickReplies } from '@/components/config/QuickReplies';
import { Tags } from '@/components/config/Tags';
import { Users } from '@/components/config/Users';
import { Departments } from '@/components/config/Departments';
import { Roles } from '@/components/config/Roles';
import { Channels } from '@/components/config/Channels';
import { Audit } from '@/components/config/Audit';

const VIEWS: Record<string, () => React.ReactNode> = {
  organizacao: OrgSettings, mensagens: AutoMessages, chatbot: BotFlow, expediente: BusinessHours, sla: SlaPolicies, respostas: QuickReplies,
  etiquetas: Tags, usuarios: Users, departamentos: Departments, perfis: Roles, canais: Channels, auditoria: Audit,
};

export default function ConfigSection() {
  const { secao } = useParams<{ secao: string }>();
  const sections = useConfigSections();
  const current = sections.find((s) => s.key === secao);
  const View = current ? VIEWS[current.key] : null;
  let lastGroup = '';
  return (
    <div className="at-pagina">
      <div className="fv-cabecalho-pagina"><div><h1>Configurações</h1><p className="fv-sub">{current?.label ?? ''}</p></div></div>
      <div className="at-config">
        <nav className="at-config-menu" aria-label="Seções">
          {sections.map((s) => {
            const g = s.group !== lastGroup ? <div className="at-grupo">{s.group}</div> : null;
            lastGroup = s.group;
            return (
              <Fragment key={s.key}>
                {g}
                <Link href={`/configuracoes/${s.key}`} aria-current={s.key === secao ? 'page' : undefined}><Icon name={s.icon} />{s.label}</Link>
              </Fragment>
            );
          })}
        </nav>
        <div className="at-config-corpo">{View ? <View /> : <Empty icon="x-cadeado" title="Seção indisponível">Você não tem acesso a esta seção.</Empty>}</div>
      </div>
    </div>
  );
}
