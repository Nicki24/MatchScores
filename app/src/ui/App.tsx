import { CalendarClock, ListOrdered, MoreHorizontal, Radar, Target, Trophy } from "lucide-react";
import { useState } from "react";
import { db } from "../db";
import { setDemo, useRuntime } from "../runtime";
import { setSetting } from "../core/store";
import { CollectPage } from "./CollectPage";
import { useViewSource } from "./hooks";
import { cx, Pill } from "./kit";
import { Logo } from "./Logo";
import { MatchDetail, MatchesPage, ResultsPage, StandingsPage } from "./MatchesPages";
import { JournalPage, QualityPage, SettingsPage } from "./MorePages";
import { PredictionsPage } from "./PredictionsPage";

type Tab = "matches" | "predictions" | "results" | "standings" | "collect" | "more";
type More = "quality" | "journal" | "settings";

const TABS: { id: Tab; label: string; icon: typeof Trophy }[] = [
  { id: "matches", label: "Matchs", icon: CalendarClock },
  { id: "predictions", label: "Pronos", icon: Target },
  { id: "results", label: "Résultats", icon: ListOrdered },
  { id: "standings", label: "Classement", icon: Trophy },
  { id: "collect", label: "Collecte", icon: Radar },
  { id: "more", label: "Plus", icon: MoreHorizontal },
];

export function App() {
  const [tab, setTab] = useState<Tab>("matches");
  const [more, setMore] = useState<More>("quality");
  const [detail, setDetail] = useState<string>();
  const [source] = useViewSource();
  const rt = useRuntime();

  const startDemo = async () => {
    await db.sources.update("demo", { enabled: true });
    await setDemo(true);
    await setSetting(db, "viewSource", "demo");
    setTab("matches");
  };

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-3 border-b border-ink-700/70 px-4 py-3">
        <Logo size={34} className="shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="font-display text-[17px] font-bold leading-tight">MatchScores</div>
          <div className="truncate text-[11px] text-slate-400">Football virtuel · source : {source === "demo" ? "démo (simulée)" : source}</div>
        </div>
        {rt.demoRunning && <Pill tone="amber">Démo</Pill>}
        {rt.alert && <Pill tone="red">Alerte</Pill>}
      </header>

      <main className="flex-1 overflow-y-auto px-3 pb-24 pt-4">
        <div className="mx-auto max-w-xl">
          {tab === "matches" && <MatchesPage onOpen={setDetail} onCollect={() => setTab("collect")} onDemo={startDemo} />}
          {tab === "predictions" && <PredictionsPage onOpen={setDetail} />}
          {tab === "results" && <ResultsPage onOpen={setDetail} />}
          {tab === "standings" && <StandingsPage />}
          {tab === "collect" && <CollectPage onDemo={startDemo} />}
          {tab === "more" && (
            <div>
              <div className="mb-4 grid grid-cols-3 gap-1 rounded-xl border border-ink-700 bg-ink-900 p-1 text-sm">
                {(
                  [
                    ["quality", "Qualité"],
                    ["journal", "Journal"],
                    ["settings", "Réglages"],
                  ] as [More, string][]
                ).map(([id, label]) => (
                  <button key={id} data-testid={`more-${id}`} onClick={() => setMore(id)} className={cx("min-h-10 rounded-lg py-2 font-semibold", more === id ? "bg-ink-700 text-white" : "text-slate-400")}>
                    {label}
                  </button>
                ))}
              </div>
              {more === "quality" && <QualityPage />}
              {more === "journal" && <JournalPage />}
              {more === "settings" && <SettingsPage />}
            </div>
          )}
        </div>
      </main>

      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-ink-700 bg-ink-900/95 backdrop-blur">
        <div className="mx-auto grid max-w-xl grid-cols-6">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              data-testid={`tab-${id}`}
              aria-current={tab === id ? "page" : undefined}
              onClick={() => setTab(id)}
              className={cx("relative flex min-h-12 flex-col items-center justify-center gap-0.5 pb-2 pt-2.5 text-[10.5px]", tab === id ? "font-semibold text-home" : "text-slate-400")}
            >
              <span className={cx("absolute top-0 h-[3px] w-6 rounded-b-full", tab === id ? "bg-home" : "bg-transparent")} aria-hidden="true" />
              <Icon className="h-5 w-5" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      </nav>

      {detail && <MatchDetail matchKey={detail} onClose={() => setDetail(undefined)} />}
      {rt.toast && <div className="fixed inset-x-4 bottom-24 z-50 mx-auto max-w-sm rounded-xl bg-slate-100 px-4 py-3 text-center text-sm font-medium text-slate-900 shadow-xl">{rt.toast}</div>}
    </div>
  );
}
