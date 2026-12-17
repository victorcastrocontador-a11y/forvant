'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { errorMessage, get, patch } from '@/lib/api';
import { Icon } from '../Icon';
import { useToast } from '../Toast';
import { ErrorBox, Loading } from '../ui';

type Org = { name: string; timezone: string; protocolPrefix: string; settings: Record<string, any> };
const ROLES = [{ k: 'admin', l: 'Administrador' }, { k: 'supervisor', l: 'Supervisor' }, { k: 'auditor', l: 'Auditor' }, { k: 'agent', l: 'Atendente' }];

export function OrgSettings() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ['organization'], queryFn: () => get<Org>('/organization') });
  const [f, setF] = useState<Org | null>(null);
  useEffect(() => { if (q.data) setF(structuredClone(q.data)); }, [q.data]);
  const save = useMutation({
    mutationFn: () => patch('/organization', { name: f!.name, timezone: f!.timezone, protocolPrefix: f!.protocolPrefix, settings: f!.settings }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['organization'] }); toast('Configurações salvas.'); },
    onError: (e) => toast(errorMessage(e), 'erro'),
  });
  if (q.isLoading || !f) return q.error ? <ErrorBox error={q.error} /> : <Loading />;
  const s = f.settings;
  const set = (k: string, v: unknown) => setF({ ...f, settings: { ...s, [k]: v } });

  return (
    <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <section className="fv-card">
        <h2>Organização</h2>
        <div className="at-form-grade">
          <div className="fv-campo"><label htmlFor="o-n">Nome</label><input id="o-n" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div className="fv-campo"><label htmlFor="o-p">Prefixo do protocolo</label><input id="o-p" required pattern="[A-Za-z]{2,6}" value={f.protocolPrefix} onChange={(e) => setF({ ...f, protocolPrefix: e.target.value.toUpperCase() })} /><div className="fv-ajuda">Formato: {f.protocolPrefix}-AAAAMMDD-000001 (sequência reinicia a cada dia).</div></div>
          <div className="fv-campo"><label htmlFor="o-tz">Fuso horário</label><select id="o-tz" value={f.timezone} onChange={(e) => setF({ ...f, timezone: e.target.value })}>
            {['America/Sao_Paulo', 'America/Manaus', 'America/Cuiaba', 'America/Belem', 'America/Fortaleza', 'America/Recife', 'America/Bahia', 'America/Rio_Branco', 'America/Noronha'].map((z) => <option key={z}>{z}</option>)}
          </select></div>
        </div>
      </section>

      <section className="fv-card">
        <h2>Identificação do atendente</h2>
        <div className="at-form-grade">
          <div className="fv-campo"><label htmlFor="o-sm">Quando identificar</label><select id="o-sm" value={s.signatureMode} onChange={(e) => set('signatureMode', e.target.value)}>
            <option value="every_message">Em todas as mensagens</option>
            <option value="first_message">Somente na primeira mensagem</option>
            <option value="first_and_after_transfer">Na primeira e após cada transferência</option>
            <option value="none">Não identificar</option>
          </select></div>
          <div className="fv-campo"><label htmlFor="o-sf">Formato</label><input id="o-sf" value={s.signatureFormat} onChange={(e) => set('signatureFormat', e.target.value)} /><div className="fv-ajuda">Ex.: <code>*{'{{atendente.nome}}'} | {'{{atendente.departamento}}'}*</code> → <strong>*Ana Paula | Departamento Fiscal*</strong></div></div>
        </div>
        <label className="fv-check"><input type="checkbox" checked={s.introOnAssign} onChange={(e) => set('introOnAssign', e.target.checked)} />Enviar apresentação automática quando um atendente assumir</label>
        <label className="fv-check at-mt"><input type="checkbox" checked={s.transferMessageEnabled} onChange={(e) => set('transferMessageEnabled', e.target.checked)} />Avisar o cliente nas transferências</label>
        <label className="fv-check at-mt"><input type="checkbox" checked={s.closingMessageEnabled} onChange={(e) => set('closingMessageEnabled', e.target.checked)} />Enviar mensagem de encerramento (padrão)</label>
      </section>

      <section className="fv-card">
        <h2>Encerramento e pesquisa</h2>
        <div className="at-form-grade">
          <div className="fv-campo"><label htmlFor="o-rw">Reabrir se o cliente responder em até (horas)</label><input id="o-rw" type="number" min={0} max={720} value={s.reopenWindowHours} onChange={(e) => set('reopenWindowHours', Number(e.target.value))} /><div className="fv-ajuda">Vale para protocolos “Resolvidos”. Encerrados sempre geram um novo protocolo.</div></div>
          <div className="fv-campo"><label htmlFor="o-sc">Tempo para o comentário da pesquisa (min)</label><input id="o-sc" type="number" min={1} max={1440} value={s.surveyCommentMinutes} onChange={(e) => set('surveyCommentMinutes', Number(e.target.value))} /></div>
        </div>
        <label className="fv-check"><input type="checkbox" checked={s.surveyEnabled} onChange={(e) => set('surveyEnabled', e.target.checked)} />Enviar pesquisa de satisfação ao encerrar (padrão)</label>
      </section>

      <section className="fv-card">
        <h2>Segurança e LGPD</h2>
        <div className="fv-campo"><span className="fv-rotulo">Verificação em duas etapas obrigatória para</span>
          <div className="fv-chips">{ROLES.map((r) => {
            const on = (s.mfaRequiredRoles ?? []).includes(r.k);
            return <button type="button" key={r.k} className="fv-chip" aria-pressed={on} onClick={() => set('mfaRequiredRoles', on ? s.mfaRequiredRoles.filter((x: string) => x !== r.k) : [...(s.mfaRequiredRoles ?? []), r.k])}>{r.l}</button>;
          })}</div>
        </div>
        <div className="at-form-grade">
          <div className="fv-campo"><label htmlFor="o-w">Alerta de SLA ao atingir (%)</label><input id="o-w" type="number" min={10} max={99} value={s.slaWarnPercent} onChange={(e) => set('slaWarnPercent', Number(e.target.value))} /></div>
          <div className="fv-campo"><label htmlFor="o-rm">Guardar mensagens e anexos por (dias)</label><input id="o-rm" type="number" min={30} value={s.retention.messagesDays} onChange={(e) => set('retention', { ...s.retention, messagesDays: Number(e.target.value) })} /><div className="fv-ajuda">Após o prazo, conteúdo e arquivos são apagados; o protocolo permanece. Padrão: 5 anos.</div></div>
          <div className="fv-campo"><label htmlFor="o-rs">Guardar sessões encerradas por (dias)</label><input id="o-rs" type="number" min={1} value={s.retention.sessionsDays} onChange={(e) => set('retention', { ...s.retention, sessionsDays: Number(e.target.value) })} /></div>
          <div className="fv-campo"><label htmlFor="o-re">Guardar eventos técnicos do WhatsApp por (dias)</label><input id="o-re" type="number" min={1} value={s.retention.webhookEventsDays} onChange={(e) => set('retention', { ...s.retention, webhookEventsDays: Number(e.target.value) })} /></div>
        </div>
      </section>
      <div className="fv-acoes"><button type="submit" className={`fv-btn fv-prim${save.isPending ? ' fv-carregando' : ''}`}><Icon name="ok" />Salvar</button></div>
    </form>
  );
}
