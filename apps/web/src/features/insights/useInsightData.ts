import { useEffect, useState } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import { ApiClientError } from "../../lib/api";

type RequestState<T> =
  | { status: "loading" }
  | { status: "error"; error: unknown }
  | { status: "ready"; data: T };

type InsightResult<T> =
  | { status: "loading" }
  | { status: "error"; message: string; retry: () => void }
  | { status: "ready"; data: T };

/** Loads each panel independently and cancels its request when the panel closes or retries. */
export function useInsightData<T>(fetchData: (signal: AbortSignal) => Promise<T>): InsightResult<T> {
  const { language, t } = useLanguage();
  const [state, setState] = useState<RequestState<T>>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const request = new AbortController();

    void fetchData(request.signal)
      .then((data) => {
        if (!request.signal.aborted) setState({ status: "ready", data });
      })
      .catch((error: unknown) => {
        if (!request.signal.aborted) setState({ status: "error", error });
      });

    return () => request.abort();
  }, [fetchData, attempt]);

  if (state.status !== "error") return state;

  let message = t.insights.requestFailed;
  if (state.error instanceof ApiClientError) {
    if (state.error.statusCode === 404 || state.error.statusCode === 501) {
      message = t.insights.sourceUnavailable;
    } else {
      message = language === "ms" ? state.error.messageMs : state.error.message;
    }
  }

  return {
    status: "error",
    message,
    retry: () => {
      setState({ status: "loading" });
      setAttempt((value) => value + 1);
    },
  };
}
