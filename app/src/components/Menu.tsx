import { useRef, type KeyboardEvent, type ReactNode } from 'react';

/**
 * 「⋯」のメニュー。たまにしか使わない操作をまとめる。ブラウザの popover を使うので、外を押す・Esc で閉じ、
 * 狭いペインでも枠に切り取られない。項目（button）を押したら閉じる。
 */
export function Menu({ label, children }: { label: string; children: ReactNode }) {
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const items = () => [...(pop.current?.querySelectorAll('button') ?? [])];

  const onKeyDown = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    all[(at + step + all.length) % all.length]?.focus();
  };

  return (
    <>
      <button ref={button} className="more" popoverTarget="more" aria-label={label} title={label}>
        ⋯
      </button>
      <div
        ref={pop}
        id="more"
        className="menu"
        popover="auto"
        onBeforeToggle={(e) => {
          if (e.newState !== 'open') return;
          const r = button.current!.getBoundingClientRect();
          const top = r.bottom + 4;
          Object.assign(e.currentTarget.style, {
            top: top + 'px',
            right: innerWidth - r.right + 'px',
            maxHeight: innerHeight - top - 8 + 'px',
          });
        }}
        onToggle={(e) => {
          if (e.newState === 'open') items()[0]?.focus();
        }}
        onKeyDown={onKeyDown}
        onClick={(e) => {
          if ((e.target as Element).closest('button')) pop.current?.hidePopover();
        }}
      >
        {children}
      </div>
    </>
  );
}
