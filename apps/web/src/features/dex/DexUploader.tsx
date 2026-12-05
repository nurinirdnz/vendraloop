import { useEffect, useId, useRef, useState } from "react";
import { Upload } from "lucide-react";
import { Card } from "../../components/Card";
import { ErrorBanner } from "../../components/ErrorBanner";
import { LoadingState } from "../../components/LoadingState";
import { StatusBadge } from "../../components/StatusBadge";
import { useAuth } from "../auth/useAuth";
import { useLanguage } from "../../i18n/LanguageContext";
import { ApiClientError, ingestDexFile } from "../../lib/api";
import type { DexIngestResponse } from "../../types/api";
import { AuditDetails } from "./AuditDetails";
import { SaveAuditToMachine } from "./SaveAuditToMachine";
import { isSampleAudit, SAMPLE_AUDITS, type SampleAudit } from "./sampleAudits";

const MAX_FILE_BYTES = 500_000;
const MAX_FILENAME_CHARS = 128;
const FILE_EXTENSION = /\.(dex|txt|csv)$/i;

type UploadProblem = "oneFile" | "invalidName" | "tooLarge" | "invalidFile" | "unavailable" | "uploadFailed";
type UploadState =
  | { status: "idle" | "loading" }
  | { status: "error"; problem: UploadProblem | ApiClientError }
  | { status: "success"; report: DexIngestResponse; sample: boolean; filename: string; content: string; uploadId: number };

interface DexUploaderProps {
  onParsed: (report: DexIngestResponse, sample: boolean) => void;
}

/** Reads a browser File as UTF-8 and rejects truncated or invalid text encodings. */
function readAuditFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      try {
        if (!(reader.result instanceof ArrayBuffer)) throw new Error("Invalid audit content");
        resolve(new TextDecoder("utf-8", { fatal: true }).decode(reader.result));
      } catch (error) {
        reject(error);
      }
    };
    reader.readAsArrayBuffer(file);
  });
}

/**
 * Uploads one audit at a time and publishes parsed report data after API confirmation.
 * The first upload is only a preview. A signed-in owner can then save their own
 * file to one of their machines; sample files always stay preview only, and the
 * sample buttons are shown to guests only.
 */
export function DexUploader({ onParsed }: DexUploaderProps) {
  const { language, t } = useLanguage();
  const { isConfigured, user } = useAuth();
  const uploadCount = useRef(0);
  const dex = t.dex;
  const inputId = useId();
  const [state, setState] = useState<UploadState>({ status: "idle" });
  const [dragging, setDragging] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);
  const loading = state.status === "loading";

  useEffect(() => () => activeRequest.current?.abort(), []);

  /** Applies the client limits, then sends the raw audit to the backend for parsing. */
  async function upload(source: File | SampleAudit): Promise<void> {
    if (activeRequest.current) return;

    const sourceIsFile = source instanceof File;
    const filename = sourceIsFile ? source.name : source.filename;
    if (!FILE_EXTENSION.test(filename) || [...filename].length > MAX_FILENAME_CHARS) {
      setState({ status: "error", problem: "invalidName" });
      return;
    }
    if (sourceIsFile && source.size > MAX_FILE_BYTES) {
      setState({ status: "error", problem: "tooLarge" });
      return;
    }

    const request = new AbortController();
    activeRequest.current = request;
    setState({ status: "loading" });

    try {
      const content = sourceIsFile ? await readAuditFile(source) : source.content;
      if (request.signal.aborted) return;
      if (!content.trim() || content.includes("\0")) {
        setState({ status: "error", problem: "invalidFile" });
        return;
      }

      const sample = !sourceIsFile || isSampleAudit(content);
      const report = await ingestDexFile(filename, content, request.signal);
      if (request.signal.aborted) return;
      uploadCount.current += 1;
      setState({ status: "success", report, sample, filename, content, uploadId: uploadCount.current });
      onParsed(report, sample);
    } catch (error) {
      if (request.signal.aborted) return;
      let problem: UploadProblem | ApiClientError = "invalidFile";
      if (error instanceof ApiClientError) {
        switch (error.statusCode) {
          case 400:
          case 422:
            problem = "invalidFile";
            break;
          case 413:
            problem = "tooLarge";
            break;
          case 501:
            problem = "unavailable";
            break;
          default:
            problem = error.statusCode === 0 ? error : "uploadFailed";
        }
      }
      setState({ status: "error", problem });
    } finally {
      activeRequest.current = null;
    }
  }

  return (
    <Card className="space-y-4">
      <h2 className="text-lg font-bold tracking-tight">{dex.title}</h2>
      <div
        className="space-y-3 rounded-lg border border-dashed border-border bg-canvas p-4 data-[dragging=true]:border-primary data-[dragging=true]:bg-primary-soft"
        data-dragging={dragging}
        onDragOver={(event) => {
          if (!event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = loading ? "none" : "copy";
          setDragging(!loading);
        }}
        onDragLeave={(event) => {
          if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
          setDragging(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (activeRequest.current) return;
          const { files } = event.dataTransfer;
          if (files.length === 1) void upload(files[0]);
          if (files.length > 1) setState({ status: "error", problem: "oneFile" });
        }}
      >
        <div className="flex flex-wrap items-center gap-3">
          <input
            id={inputId}
            type="file"
            accept=".dex,.txt,.csv"
            aria-describedby={`${inputId}-help`}
            className="peer sr-only"
            disabled={loading}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) void upload(file);
            }}
          />
          <label
            htmlFor={inputId}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary peer-disabled:cursor-not-allowed peer-disabled:opacity-60"
          >
            <Upload aria-hidden="true" className="size-4" />
            {dex.chooseFile}
          </label>
          <p id={`${inputId}-help`} className="text-sm text-muted">{dex.dropHelp}</p>
        </div>
      </div>
      {!user && (
        <div className="space-y-2" data-sample="true">
          <p className="text-sm font-semibold">{dex.samples}</p>
          <div className="flex flex-wrap gap-2">
            {SAMPLE_AUDITS.map((sample) => (
              <button
                key={sample.filename}
                type="button"
                className="min-h-11 max-w-full cursor-pointer rounded-md border border-border px-3 py-2 text-left text-sm font-medium text-primary hover:bg-primary-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-60"
                data-sample="true"
                disabled={loading}
                onClick={() => void upload(sample)}
              >
                {dex[sample.label]}
              </button>
            ))}
          </div>
        </div>
      )}
      {loading && <LoadingState message={dex.loading} />}
      {state.status === "error" && (
        <ErrorBanner message={state.problem instanceof ApiClientError
          ? language === "ms" ? state.problem.messageMs : state.problem.message
          : dex[state.problem]} />
      )}
      {state.status === "success" && (
        <div
          className="min-w-0 space-y-3 rounded-lg border border-border bg-canvas p-4"
          data-sample={state.sample ? "true" : undefined}
        >
          <div className="flex flex-wrap items-start gap-2">
            <p role="status" className="min-w-0 break-words font-semibold">
              {state.report.machine_name} · {state.report.machine_code}
            </p>
            <StatusBadge tone="neutral" label={state.sample ? dex.samples : dex.preview} />
          </div>
          <AuditDetails report={state.report} />
          {state.sample && <p className="text-sm text-muted">{dex.sampleNotSaved}</p>}
          {!state.sample && isConfigured && !user && <p className="text-sm text-muted">{dex.guestSave}</p>}
          {!state.sample && user && (
            <SaveAuditToMachine
              key={state.uploadId}
              filename={state.filename}
              content={state.content}
              report={state.report}
            />
          )}
        </div>
      )}
    </Card>
  );
}
