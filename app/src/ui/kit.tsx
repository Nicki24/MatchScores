import type { ReactNode } from "react";
import { ChevronDown, Info } from "lucide-react";
import { selectionLabel, type FormLetter } from "../core/analysis";
import type { Choice, Confidence } from "../core/predict";
import type { MatchRow } from "../core/types";
import { useTick } from "./hooks";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export function Card({ children, className, onClick }: { children: ReactNode; className?: string; onClick?: () => void }) {
  return (
    <div className={cx("card", onClick && "cursor-pointer active:scale-[.99] transition", className)} onClick={onClick}>
      {children}
    </div>
  );
}

export function Button({
  children,
  onClick,
  variant = "ghost",
  className,
  disabled,
  testId,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: "primary" | "ghost" | "danger";
  className?: string;
  disabled?: boolean;
  testId?: string;
}) {
  return (
    <button
      data-testid={testId}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition active:scale-[.98] disabled:opacity-40",
        variant === "primary" && "bg-home text-on-home",
        variant === "ghost" && "bg-ink-700 text-slate-100 hover:bg-ink-600",
        variant === "danger" && "bg-rose-500/15 text-rose-200",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Pill({ children, tone = "slate" }: { children: ReactNode; tone?: "slate" | "green" | "amber" | "red" | "cyan" }) {
  const tones = {
    slate: "bg-white/8 text-slate-300",
    green: "bg-home/15 text-emerald-200",
    amber: "bg-amber-400/15 text-amber-200",
    red: "bg-rose-500/15 text-rose-200",
    cyan: "bg-away/15 text-cyan-200",
  };
  return <span className={cx("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold", tones[tone])}>{children}</span>;
}

export function Section({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="mb-5">
      <div className="mb-2 flex items-end justify-between gap-2 px-1">
        <h2 className="font-display text-[13px] font-semibold uppercase tracking-wider text-slate-400">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <Card className="p-5 text-center">
      <div className="font-semibold">{title}</div>
      {children && <div className="mt-2 text-sm text-slate-400">{children}</div>}
    </Card>
  );
}

const FORM_STYLE: Record<FormLetter, string> = { V: "bg-home text-on-home", N: "bg-draw text-on-draw", D: "bg-rose-400 text-rose-950" };

/** Forme « WWDLW » (anglais) ou « VVNDP » (français) → V / N / D. */
export function formLetters(raw?: string | FormLetter[]): FormLetter[] {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  const s = raw.toUpperCase().replace(/[^WDLVNP]/g, "");
  const english = /[WL]/.test(s);
  return [...s].map((c) => (c === "W" || c === "V" ? "V" : english && c === "D" ? "N" : c === "N" ? "N" : "D"));
}

export function FormChips({ form }: { form?: string | FormLetter[] }) {
  const f = formLetters(form);
  if (!f.length) return <span className="text-xs text-slate-500">—</span>;
  return (
    <span className="inline-flex gap-0.5">
      {f.slice(-5).map((l, i) => (
        <span key={i} className={cx("grid h-3.5 w-3.5 place-items-center rounded-[3px] text-[8px] font-bold", FORM_STYLE[l])}>
          {l}
        </span>
      ))}
    </span>
  );
}

/** Barre de probabilités (1 / X / 2). */
export function ProbBar({ parts }: { parts: { label: string; value: number; color: string }[] }) {
  return (
    <div className="flex h-1.5 overflow-hidden rounded-full bg-white/8">
      {parts.map((p) => (
        <div key={p.label} style={{ width: `${Math.max(0, p.value) * 100}%`, background: p.color }} />
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label, hint, testId }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; testId?: string }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 py-2">
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="mt-0.5 block text-xs text-slate-400">{hint}</span>}
      </span>
      <input data-testid={testId} type="checkbox" className="mt-1 h-5 w-5 accent-home" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export const fmtTime = (iso?: string) => (iso ? new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : "—");
export const fmtDateTime = (iso?: string) =>
  iso ? new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "—";

export function ago(iso?: string) {
  if (!iso) return "jamais";
  const s = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return `il y a ${Math.max(0, s)} s`;
  if (s < 3600) return `il y a ${Math.round(s / 60)} min`;
  return `il y a ${Math.round(s / 3600)} h`;
}

const CONFIDENCE_TONE: Record<Confidence, "green" | "cyan" | "amber"> = { "très probable": "green", probable: "cyan", incertain: "amber" };

export function ConfidencePill({ c }: { c: Confidence }) {
  return <Pill tone={CONFIDENCE_TONE[c]}>{c[0].toUpperCase() + c.slice(1)}</Pill>;
}

/** Libellé d'un pronostic : nom de l'équipe, « Nul », « Leeds ou nul »… */
export const choiceLabel = (c: Choice, m: Pick<MatchRow, "home_team" | "away_team">) => selectionLabel(c.market, c.selection, m);
export const scoreLabel = (s: { home: number; away: number }) => `${s.home}-${s.away}`;

/** Couleurs d'une issue : fond et texte posé dessus (1 domicile, X nul, 2 extérieur). */
const OUTCOME_STYLE: Record<string, string> = { "1": "bg-home text-on-home", X: "bg-draw text-on-draw", "2": "bg-away text-on-away" };

/**
 * Barre 1 · X · 2 : chaque part a la largeur de sa probabilité (au moins 22 % pour que la cote
 * reste lisible) et affiche sa cote. data-testid odd-1 / odd-X / odd-2 : la cote seule, « 2.33 ».
 */
export function OddsBar({ selections }: { selections: { selection: string; value: number; probability: number }[] }) {
  const floor = (p: number) => Math.max(0.22, Math.max(0, p));
  const total = selections.reduce((a, s) => a + floor(s.probability), 0) || 1;
  return (
    <div className="flex h-8 gap-[3px]">
      {selections.map((s, i) => (
        <div
          key={s.selection}
          style={{ width: `${(floor(s.probability) / total) * 100}%` }}
          className={cx(
            "flex min-w-0 items-center justify-between gap-1 px-2 font-display text-[13px] font-bold tabular",
            OUTCOME_STYLE[s.selection] ?? "bg-indigo-300 text-indigo-950",
            i === 0 ? "rounded-l-lg rounded-r-[3px]" : i === selections.length - 1 ? "rounded-l-[3px] rounded-r-lg" : "rounded-[3px]",
          )}
        >
          <span className="opacity-70">{s.selection}</span>
          <span data-testid={`odd-${s.selection}`}>{s.value.toFixed(2)}</span>
        </div>
      ))}
    </div>
  );
}

/** Avertissement replié en une ligne : le texte complet s'ouvre d'un toucher. */
export function Notice({ title, children, testId }: { title: string; children: ReactNode; testId?: string }) {
  return (
    <details data-testid={testId} className="group mb-4 rounded-xl border border-amber-400/30 bg-amber-400/[.07] text-amber-100/90">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3.5 text-[13px] font-medium text-amber-200 [&::-webkit-details-marker]:hidden">
        <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="flex-1">{title}</span>
        <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="px-3.5 pb-3 text-[12.5px] leading-snug">{children}</div>
    </details>
  );
}

/** Chiffre clé : intitulé, valeur en grand, explication courte. */
export function StatTile({ label, value, hint, testId }: { label: string; value: ReactNode; hint: ReactNode; testId?: string }) {
  return (
    <div className="card min-w-0 p-3" data-testid={testId}>
      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{label}</div>
      <div className="mt-0.5 font-display text-[22px] font-bold tabular">{value}</div>
      <div className="text-xs leading-snug text-slate-400">{hint}</div>
    </div>
  );
}

/** « dans 1:42 » jusqu'au coup d'envoi, puis « en cours ». */
export function Countdown({ at }: { at?: string }) {
  useTick(1000);
  if (!at) return null;
  const s = Math.round((Date.parse(at) - Date.now()) / 1000);
  if (Number.isNaN(s)) return null;
  if (s <= 0) return <span className="text-slate-400">en cours</span>;
  const text = s >= 3600 ? `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  return (
    <span className="tabular">
      dans <b className="font-semibold text-slate-100">{text}</b>
    </span>
  );
}

/** Jauge de probabilité (vert) sur fond de risque (rose). */
export function ProbabilityMeter({ value }: { value: number }) {
  return (
    <div className="h-1.5 overflow-hidden rounded-full bg-rose-400/25" aria-hidden="true">
      <div className="h-full rounded-full bg-home" style={{ width: `${Math.min(1, Math.max(0, value)) * 100}%` }} />
    </div>
  );
}
