import type { ReactNode } from 'react';
import { BackButton } from './BackButton';

/** The page title row (report §1, `.header-nav`), with a way back on sub-pages. */
export function PageHeader({ title, back = false, fallback, action }: { title: string; back?: boolean; fallback?: string; action?: ReactNode }) {
  return (
    <div className="mx-(--body-gutter) pt-8">
      <div className="flex items-center gap-3">
        {back && <BackButton fallback={fallback} />}
        <h1 className="min-w-0 type-header-emphasized">{title}</h1>
        {action && <div className="shrink-0">{action}</div>}
      </div>
    </div>
  );
}
