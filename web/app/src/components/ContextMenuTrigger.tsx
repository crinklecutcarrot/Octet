import { MoreHorizontal } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Menu, type MenuPlacement } from './Menu';

export function ContextMenuTrigger({
  title, className, placement, children, onOpenChange, keepInWindow,
}: {
  title: string;
  className?: string;
  placement?: MenuPlacement;
  keepInWindow?: boolean;
  children: (close: () => void) => ReactNode;
  onOpenChange?: (open: boolean) => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<{ anchor: HTMLElement; point?: { x: number; y: number } } | null>(null);
  const close = useCallback(() => setMenu(null), []);
  useEffect(() => {
    const trigger = button.current;
    if (!trigger) return;
    const surface = trigger.closest('[data-context-menu], [data-track-context]') ?? trigger;
    const open = (event: Event) => {
      const pointer = event as MouseEvent;
      event.preventDefault();
      event.stopPropagation();
      setMenu({ anchor: trigger, point: { x: pointer.clientX, y: pointer.clientY } });
    };
    surface.addEventListener('contextmenu', open);
    return () => surface.removeEventListener('contextmenu', open);
  }, []);
  useEffect(() => {
    onOpenChange?.(menu !== null);
  }, [menu, onOpenChange]);

  return (
    <>
      <button
        ref={button}
        className={className}
        aria-label={`More options for ${title}`}
        aria-haspopup="menu"
        aria-expanded={menu !== null}
        data-open={menu !== null || undefined}
        onClick={(event) => {
          event.stopPropagation();
          setMenu(menu ? null : { anchor: event.currentTarget });
        }}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        <MoreHorizontal size={18} strokeWidth={2} />
      </button>
      {menu && (
        <Menu
          anchor={menu.anchor}
          point={menu.point}
          placement={placement}
          onClose={close}
          label={title}
          panelClassName="w-[252px]"
          keepInWindow={keepInWindow}
        >
          {children(close)}
        </Menu>
      )}
    </>
  );
}
