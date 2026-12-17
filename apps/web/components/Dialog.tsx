'use client';
import { useEffect, useRef } from 'react';
import { Icon } from './Icon';

/** Diálogo modal nativo (<dialog>) com o visual do Forvant UI. Foco e Esc tratados pelo navegador. */
export function Dialog({ open, onClose, title, children, actions, wide }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; actions?: React.ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className={`fv-dialogo${wide ? ' at-dialogo-largo' : ''}`} onClose={onClose} onCancel={(e) => { e.preventDefault(); onClose(); }} aria-labelledby="dlg-titulo">
      {open ? (
        <div className="fv-dialogo-corpo">
          <div className="at-dialogo-cab">
            <h2 id="dlg-titulo" className="fv-h2">{title}</h2>
            <button type="button" className="fv-btn fv-discreto fv-peq" onClick={onClose} aria-label="Fechar"><Icon name="fechar" /></button>
          </div>
          {children}
          {actions ? <div className="fv-dialogo-acoes">{actions}</div> : null}
        </div>
      ) : null}
    </dialog>
  );
}

/** Confirmação simples. */
export function Confirm({ open, onClose, onConfirm, title, text, confirmLabel = 'Confirmar', danger, busy }: { open: boolean; onClose: () => void; onConfirm: () => void; title: string; text: React.ReactNode; confirmLabel?: string; danger?: boolean; busy?: boolean }) {
  return (
    <Dialog open={open} onClose={onClose} title={title} actions={<>
      <button className="fv-btn" onClick={onClose}>Cancelar</button>
      <button className={`fv-btn ${danger ? 'fv-perigo' : 'fv-prim'}${busy ? ' fv-carregando' : ''}`} onClick={onConfirm} disabled={busy}>{confirmLabel}</button>
    </>}>
      <p className="at-sem-margem">{text}</p>
    </Dialog>
  );
}
