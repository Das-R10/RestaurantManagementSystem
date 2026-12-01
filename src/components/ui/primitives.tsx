import * as React from "react";
import { cn } from "@/lib/utils";

export function Card({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border border-[#E7E5E4] bg-white shadow-[0_1px_2px_rgba(28,25,23,0.03)] dark:border-stone-800 dark:bg-stone-900",
        className,
      )}
    >
      {children}
    </div>
  );
}

export type BadgeTone = "emerald" | "amber" | "rose" | "slate" | "terracotta";

const TONE_MAP: Record<BadgeTone, string> = {
  emerald:
    "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/60 dark:text-emerald-300",
  amber:
    "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/60 dark:text-amber-300",
  rose:
    "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/60 dark:text-rose-300",
  slate:
    "border-stone-200 bg-stone-100 text-stone-700 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-300",
  terracotta:
    "border-orange-200 bg-orange-50 text-[#C2410C] dark:border-orange-900/60 dark:bg-orange-950/60 dark:text-orange-300",
};

export function StatusBadge({
  tone = "slate",
  className,
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
        TONE_MAP[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Button({
  variant = "primary",
  size = "md",
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "outline" | "ghost" | "emerald";
  size?: "sm" | "md";
}) {
  const variants = {
    primary:
      "bg-[#C2410C] text-white hover:bg-[#9A3412] border border-transparent shadow-xs",
    emerald:
      "bg-[#047857] text-white hover:bg-[#065F46] border border-transparent shadow-xs",
    secondary:
      "bg-stone-900 text-white hover:bg-stone-800 dark:bg-stone-100 dark:text-stone-900 dark:hover:bg-stone-200 border border-transparent",
    outline:
      "bg-white text-[#1C1917] border border-[#E7E5E4] hover:bg-stone-50 dark:bg-stone-900 dark:text-stone-100 dark:border-stone-700 dark:hover:bg-stone-800",
    ghost:
      "bg-transparent text-[#57534E] hover:bg-stone-100 hover:text-[#1C1917] dark:text-stone-400 dark:hover:bg-stone-800 dark:hover:text-stone-100 border border-transparent",
  };
  const sizes = {
    sm: "h-8 px-3 text-xs",
    md: "h-9 px-3.5 text-sm",
  };
  return (
    <button
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none cursor-pointer",
        variants[variant],
        sizes[size],
        className,
      )}
      {...props}
    />
  );
}

export function SectionHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-[#1C1917] dark:text-stone-100">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-1 text-xs text-[#57534E] dark:text-stone-400">{subtitle}</p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="space-y-6 animate-pulse p-6">
      <div className="h-8 w-64 rounded-lg bg-stone-200 dark:bg-stone-800" />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="h-28 rounded-xl bg-stone-200 dark:bg-stone-800" />
        <div className="h-28 rounded-xl bg-stone-200 dark:bg-stone-800" />
        <div className="h-28 rounded-xl bg-stone-200 dark:bg-stone-800" />
      </div>
      <div className="h-64 rounded-xl bg-stone-200 dark:bg-stone-800" />
    </div>
  );
}
