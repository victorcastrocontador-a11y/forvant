const KIT = '/forvant-ui/icones.svg';
const EXTRA = '/icones-extra.svg';

/** Ícones do Forvant UI ("fv-…") e complementares ("x-…"). Nome sem prefixo usa o kit. */
export function Icon({ name, className = 'fv-ic', title }: { name: string; className?: string; title?: string }) {
  const href = name.startsWith('x-') ? `${EXTRA}#${name}` : `${KIT}#fv-${name}`;
  return (
    <svg className={className} aria-hidden={title ? undefined : true} role={title ? 'img' : undefined}>
      {title ? <title>{title}</title> : null}
      <use href={href} />
    </svg>
  );
}
