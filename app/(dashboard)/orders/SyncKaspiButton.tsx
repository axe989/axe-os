"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { HISTORY_START } from "@/lib/dashboard/date-range";
import { kaspiHistoryWindows, type HistoryWindow } from "@/lib/integrations/kaspi/history";

type SyncResult = {
  success: boolean;
  received?: number;
  saved?: number;
  error?: string;
};

type HistoryProgress = {
  windows: HistoryWindow[];
  completed: number;
  saved: number;
};

async function requestSync(window?: HistoryWindow) {
  const params = window ? "?" + new URLSearchParams(window) : "";
  const response = await fetch("/api/kaspi/sync" + params, {
    method: "POST",
    credentials: "same-origin",
    signal: AbortSignal.timeout(75_000),
  });

  if (response.redirected) throw new Error("Войдите в AXE OS и повторите загрузку");
  const result = await response.json().catch(() => null) as SyncResult | null;
  if (!response.ok || !result?.success) {
    throw new Error(result?.error ?? "Ошибка синхронизации Kaspi");
  }
  return result;
}

export default function SyncKaspiButton({
  showHistory = false,
  historyFrom = HISTORY_START,
}: {
  showHistory?: boolean;
  historyFrom?: string;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState<"recent" | "history" | null>(null);
  const [message, setMessage] = useState("");
  const [history, setHistory] = useState<HistoryProgress | null>(null);
  const canResume = history !== null && history.completed < history.windows.length;

  async function handleSync() {
    setLoading("recent");
    setMessage("");
    try {
      const result = await requestSync();
      setMessage(`Получено ${result.received ?? 0}, сохранено ${result.saved ?? 0}`);
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка синхронизации Kaspi");
    } finally {
      setLoading(null);
    }
  }

  async function handleHistory() {
    let progress = canResume && history
      ? history
      : { windows: kaspiHistoryWindows(new Date(), historyFrom), completed: 0, saved: 0 };
    setHistory(progress);
    setLoading("history");

    try {
      while (progress.completed < progress.windows.length) {
        const window = progress.windows[progress.completed];
        setMessage(`Загружаю ${window.from} — ${window.to}. Период ${progress.completed + 1} из ${progress.windows.length}.`);
        const result = await requestSync(window);
        progress = {
          ...progress,
          completed: progress.completed + 1,
          saved: progress.saved + (result.saved ?? 0),
        };
        setHistory(progress);
      }
      setMessage(`История обновлена. Обработано записей ${progress.saved}.`);
    } catch (error) {
      const window = progress.windows[progress.completed];
      const detail = error instanceof Error && error.name === "TimeoutError"
        ? "Kaspi не ответил вовремя. Повторите загрузку периода."
        : error instanceof Error ? error.message : "Ошибка синхронизации Kaspi";
      setMessage(`Загрузка остановилась на ${window.from} — ${window.to}. ${detail}`);
    } finally {
      setLoading(null);
      router.refresh();
    }
  }

  return (
    <div className="min-w-0">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={handleSync} disabled={loading !== null} className="api-link">
          {loading === "recent" ? "Синхронизация…" : "Обновить из Kaspi"}
        </button>
        {showHistory && (
          <button type="button" onClick={handleHistory} disabled={loading !== null} className="api-link">
            {loading === "history"
              ? "Загрузка истории…"
              : canResume
                ? "Продолжить загрузку"
                : `Загрузить историю с ${historyFrom.split("-").reverse().join(".")}`}
          </button>
        )}
      </div>
      {message && <p className="mt-2 break-words text-sm text-slate-600" role="status">{message}</p>}
    </div>
  );
}
