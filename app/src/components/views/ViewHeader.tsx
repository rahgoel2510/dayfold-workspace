import type { ReactNode } from "react";
import Icon from "../ui/Icon";

export function ViewHeader({
  title,
  subtitle,
  onPrev,
  onNext,
  onToday,
  children,
}: {
  title: string;
  subtitle?: string;
  onPrev?: () => void;
  onNext?: () => void;
  onToday?: () => void;
  children?: ReactNode;
}) {
  return (
    <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white px-6 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex min-w-0 items-center gap-3">
        {onPrev && (
          <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-700">
            <button
              onClick={onPrev}
              aria-label="Previous"
              className="rounded-l-lg p-1.5 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Icon name="chevronLeft" />
            </button>
            <button
              onClick={onToday}
              className="border-x border-slate-200 px-2.5 py-1 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
            >
              Today
            </button>
            <button
              onClick={onNext}
              aria-label="Next"
              className="rounded-r-lg p-1.5 text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Icon name="chevronRight" />
            </button>
          </div>
        )}
        <div className="min-w-0">
          <h1 className="truncate text-[17px] font-semibold tracking-tight text-slate-900 dark:text-slate-50">
            {title}
          </h1>
          {subtitle && (
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
          )}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </header>
  );
}

export function Stat({
  label,
  value,
  tone = "",
}: {
  label: string;
  value: ReactNode;
  tone?: string;
}) {
  return (
    <div className="rounded-lg border border-slate-200 px-3 py-1.5 text-right dark:border-slate-700">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{label}</p>
      <p className={`text-sm font-semibold tabular-nums ${tone}`}>{value}</p>
    </div>
  );
}
