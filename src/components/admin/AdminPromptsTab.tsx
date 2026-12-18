import React, { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Cpu,
  Image as ImageIcon,
  Loader2,
  Plus,
  RefreshCw,
  Save,
} from "lucide-react";
import { CachedAsset } from "../CachedAsset";
import { appendCacheBuster } from "./adminAssetUtils";
import {
  AdminSearchableSelect,
  type SearchableSelectOption,
} from "./AdminSearchableSelect";
import { apiFetch } from "../../lib/apiAuthFetch";
import type { Novel, Scene } from "../../types";

type TextAiModelId =
  | "gemini-4-hydrogen"
  | "gemini-4-neon"
  | "gemini-3.5-flash-lite"
  | "gpt-6-luna"
  | "gpt-6.1-terra"
  | "gpt-6.2-sol"
  | "muse-wonder-1.0"
  | "muse-spark-1.3"
  | "muse-spark-1.2"
  | "muse-spark-1.1"
  | "muse-ember-1.1"
  | "muse-ember-1.0";
type ImportPipelineTextModelId = "inherit" | TextAiModelId;

interface TextAiModelOptionItem {
  id: TextAiModelId;
  provider: "gemini" | "openai" | "meta";
  label: string;
  shortLabel: string;
  priceLabel: string;
  summary: string;
}

const FALLBACK_TEXT_AI_OPTIONS: TextAiModelOptionItem[] = [
  {
    id: "gemini-4-hydrogen",
    provider: "gemini",
    label: "Gemini 4 Hydrogen ($1.50 / $7.50 per 1M)",
    shortLabel: "Gemini 4 Hydrogen",
    priceLabel: "$1.50 in / $7.50 out",
    summary: "Default Gemini 4 text & literary adaptation model.",
  },
  {
    id: "gemini-4-neon",
    provider: "gemini",
    label: "Gemini 4 Neon ($3.00 / $15.00 per 1M)",
    shortLabel: "Gemini 4 Neon",
    priceLabel: "$3.00 in / $15.00 out",
    summary: "Higher-reasoning Gemini 4 tier via GEMINI_API_KEY (paid tier, 1M context).",
  },
  {
    id: "gemini-3.5-flash-lite",
    provider: "gemini",
    label: "Gemini 3.5 Flash-Lite ($0.30 / $2.50 per 1M)",
    shortLabel: "Gemini 3.5 Flash-Lite",
    priceLabel: "$0.30 in / $2.50 out",
    summary: "Fast, low-cost Gemini tier with minimal default thinking.",
  },
  {
    id: "gpt-6-luna",
    provider: "openai",
    label: "OpenAI GPT-6 Luna ($0.10 / $0.50 per 1M)",
    shortLabel: "GPT-6 Luna",
    priceLabel: "$0.10 in / $0.50 out",
    summary: "Ultra-low-cost OpenAI text model via OPENAI_API_KEY.",
  },
  {
    id: "gpt-6.1-terra",
    provider: "openai",
    label: "OpenAI GPT-6.1 Terra ($1.00 / $5.00 per 1M)",
    shortLabel: "GPT-6.1 Terra",
    priceLabel: "$1.00 in / $5.00 out",
    summary: "Mid-tier OpenAI reasoning & natural-writing model via OPENAI_API_KEY.",
  },
  {
    id: "gpt-6.2-sol",
    provider: "openai",
    label: "OpenAI GPT-6.2 Sol ($2.00 / $10.00 per 1M)",
    shortLabel: "GPT-6.2 Sol",
    priceLabel: "$2.00 in / $10.00 out",
    summary: "Flagship OpenAI text & reasoning model via OPENAI_API_KEY.",
  },
];

export interface AdminPromptsTabProps {
  novelData: Novel | null;
  promptScope: "global" | "scene";
  setPromptScope: (scope: "global" | "scene") => void;
  selectedSceneId: string;
  setSelectedSceneId: (id: string) => void;
  selectedSceneData: (Scene & { chapterTitle: string }) | null;
  promptBackgroundUrl: string | null;
  assetVersion: number;
  setLightboxImage: (url: string | null) => void;
  isFetchingPrompt: boolean;
  currentPrompt: string;
  setCurrentPrompt: (val: string) => void;
  promptMessage: { type: "success" | "error"; text: string } | null;
  isSavingPrompt: boolean;
  handleSavePrompt: () => void;
}

export function AdminPromptsTab({
  novelData,
  promptScope,
  setPromptScope,
  selectedSceneId,
  setSelectedSceneId,
  selectedSceneData,
  promptBackgroundUrl,
  assetVersion,
  setLightboxImage,
  isFetchingPrompt,
  currentPrompt,
  setCurrentPrompt,
  promptMessage,
  isSavingPrompt,
  handleSavePrompt,
}: AdminPromptsTabProps) {
  const [defaultTextModel, setDefaultTextModel] =
    useState<TextAiModelId>("gemini-4-hydrogen");
  const [importPipelineTextModel, setImportPipelineTextModel] =
    useState<ImportPipelineTextModelId>("inherit");
  const [modelOptions, setModelOptions] = useState<TextAiModelOptionItem[]>(
    FALLBACK_TEXT_AI_OPTIONS,
  );
  const [hasOpenAiKey, setHasOpenAiKey] = useState<boolean>(false);
  const [hasMetaKey, setHasMetaKey] = useState<boolean>(false);
  const [hasGeminiKey, setHasGeminiKey] = useState<boolean>(true);
  const [isLoadingModels, setIsLoadingModels] = useState<boolean>(true);
  const [isSavingModels, setIsSavingModels] = useState<boolean>(false);
  const [isPingingModels, setIsPingingModels] = useState<boolean>(false);
  const [pingCheckedAt, setPingCheckedAt] = useState<string | null>(null);
  const [modelPingResults, setModelPingResults] = useState<
    Record<
      string,
      {
        model: string;
        provider: "gemini" | "openai" | "meta";
        status: "ok" | "blocked" | "unconfigured";
        httpStatus?: number;
        latencyMs: number;
        message: string;
      }
    >
  >({});
  const [modelSaveMessage, setModelSaveMessage] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const handlePingModels = async (includeMuse = true) => {
    setIsPingingModels(true);
    try {
      const res = await apiFetch("/api/admin/ai-model-settings/ping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(includeMuse ? {} : { models: FALLBACK_TEXT_AI_OPTIONS.map((o) => o.id) }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.results) {
        setModelPingResults(data.results);
        setPingCheckedAt(data.checkedAt || new Date().toISOString());
      }
    } catch {
      // keep previous ping results
    } finally {
      setIsPingingModels(false);
    }
  };

  useEffect(() => {
    let active = true;
    setIsLoadingModels(true);
    apiFetch("/api/admin/ai-model-settings")
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        if (!active || !data) return;
        if (data.settings?.defaultTextModel) {
          setDefaultTextModel(data.settings.defaultTextModel);
        }
        if (data.settings?.importPipelineTextModel) {
          setImportPipelineTextModel(data.settings.importPipelineTextModel);
        }
        if (Array.isArray(data.options) && data.options.length > 0) {
          setModelOptions(data.options);
        }
        if (data.credentials) {
          setHasOpenAiKey(Boolean(data.credentials.hasOpenAiApiKey));
          setHasGeminiKey(Boolean(data.credentials.hasGeminiApiKey));
          setHasMetaKey(Boolean(data.credentials.hasMetaApiKey));
        }
      })
      .catch(() => {
        // Keep defaults if offline or unavailable
      })
      .finally(() => {
        if (active) setIsLoadingModels(false);
      });

    // Automatically ping APIs on open to confirm live availability and detect blocks/503s
    void handlePingModels(false);

    return () => {
      active = false;
    };
  }, []);

  const handleSaveModelSettings = async () => {
    setIsSavingModels(true);
    setModelSaveMessage(null);
    try {
      const res = await apiFetch("/api/admin/ai-model-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          defaultTextModel,
          importPipelineTextModel,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || `Failed to save (HTTP ${res.status})`);
      }
      if (data.credentials) {
        setHasOpenAiKey(Boolean(data.credentials.hasOpenAiApiKey));
        setHasGeminiKey(Boolean(data.credentials.hasGeminiApiKey));
        setHasMetaKey(Boolean(data.credentials.hasMetaApiKey));
      }
      setModelSaveMessage({
        type: "success",
        text: "Text AI model settings saved to S3 and active immediately (including in-process book imports).",
      });
    } catch (err: any) {
      setModelSaveMessage({
        type: "error",
        text: err?.message || "Failed to save model settings.",
      });
    } finally {
      setIsSavingModels(false);
    }
  };

  const isOpenAiModel = (id: ImportPipelineTextModelId) =>
    id !== "inherit" &&
    modelOptions.some((opt) => opt.id === id && opt.provider === "openai");
  const usesOpenAi =
    isOpenAiModel(defaultTextModel) || isOpenAiModel(importPipelineTextModel);
  const usesMeta = [defaultTextModel, importPipelineTextModel].some(
    (id) => modelOptions.some((opt) => opt.id === id && opt.provider === "meta"),
  );

  const sceneOptions = useMemo<SearchableSelectOption[]>(() => {
    if (!novelData) return [];
    const opts: SearchableSelectOption[] = [];
    novelData.chapters.forEach((ch, chIdx) => {
      const groupLabel = ch.title
        ? `Chapter ${chIdx + 1}: ${ch.title}`
        : `Chapter ${chIdx + 1}`;
      ch.scenes.forEach((s, sIdx) => {
        opts.push({
          value: s.id,
          label: s.title,
          group: groupLabel,
          searchText: `ch ${chIdx + 1} chapter ${chIdx + 1} ${ch.title || ""} ${ch.id} scene ${sIdx + 1} ${s.title} ${s.id}`,
        });
      });
    });
    return opts;
  }, [novelData]);

  return (
    <div className="flex-1 flex flex-col space-y-6 overflow-y-auto pr-1">
      {/* Server-Wide & Book Import Text AI Model Settings */}
      <div className="bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] p-4 sm:p-5 rounded-lg space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base sm:text-lg font-serif font-bold flex items-center gap-2 text-[#21150c] dark:text-[#f5efe6]">
              <Cpu className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0" />
              Text AI Model Settings (Server-Wide &amp; Book Imports)
            </h3>
            <p className="text-xs text-[#5c4d3c] dark:text-[#b5a795] mt-0.5">
              Choose the active text model for Reader Chat, Translate, Related Books, and the Book Import Pipeline. Image generation, TTS, embeddings, and Google Search grounding automatically stay on Gemini.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
            <span
              className={cn(
                "px-2 py-0.5 rounded border",
                hasGeminiKey
                  ? "bg-emerald-100/80 dark:bg-emerald-950/50 border-emerald-500/40 text-emerald-800 dark:text-emerald-300"
                  : "bg-rose-100 dark:bg-rose-950/50 border-rose-500/40 text-rose-800 dark:text-rose-300",
              )}
            >
              GEMINI_API_KEY: {hasGeminiKey ? "Ready" : "Missing"}
            </span>
            <span
              className={cn(
                "px-2 py-0.5 rounded border",
                hasOpenAiKey
                  ? "bg-emerald-100/80 dark:bg-emerald-950/50 border-emerald-500/40 text-emerald-800 dark:text-emerald-300"
                  : "bg-amber-100 dark:bg-amber-950/50 border-amber-500/40 text-amber-800 dark:text-amber-300",
              )}
            >
              OPENAI_API_KEY: {hasOpenAiKey ? "Ready" : "Not Set"}
            </span>
            <span
              className={cn(
                "px-2 py-0.5 rounded border",
                hasMetaKey
                  ? "bg-emerald-100/80 dark:bg-emerald-950/50 border-emerald-500/40 text-emerald-800 dark:text-emerald-300"
                  : "bg-amber-100 dark:bg-amber-950/50 border-amber-500/40 text-amber-800 dark:text-amber-300",
              )}
            >
              META_MUSE_TOKEN / META_API_KEY: {hasMetaKey ? "Ready" : "Not Set"}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label
              htmlFor="admin-default-text-model"
              className="text-[11px] font-bold uppercase tracking-wider text-[#5c4d3c] dark:text-[#d4b88c] block"
            >
              Default Text AI Model (Chat, Translate, Related Books)
            </label>
            <select
              id="admin-default-text-model"
              value={defaultTextModel}
              disabled={isLoadingModels || isSavingModels}
              onChange={(e) => {
                setDefaultTextModel(e.target.value as TextAiModelId);
                setModelSaveMessage(null);
              }}
              className="w-full p-2.5 border border-[#96784e] dark:border-[#352c23] rounded bg-[#f6efe2] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6] [color-scheme:light] dark:[color-scheme:dark] text-xs font-semibold outline-none focus:ring-1 focus:ring-[#8b7355] disabled:opacity-60"
            >
              {modelOptions.map((opt) => (
                <option
                  key={opt.id}
                  value={opt.id}
                  className="bg-[#f6efe2] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6]"
                >
                  {opt.label}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-[#5c4d3c] dark:text-[#a89b8b]">
              {modelOptions.find((o) => o.id === defaultTextModel)?.summary}
            </p>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="admin-import-text-model"
              className="text-[11px] font-bold uppercase tracking-wider text-[#5c4d3c] dark:text-[#d4b88c] block"
            >
              Book Import Pipeline Model Override
            </label>
            <select
              id="admin-import-text-model"
              value={importPipelineTextModel}
              disabled={isLoadingModels || isSavingModels}
              onChange={(e) => {
                setImportPipelineTextModel(e.target.value as ImportPipelineTextModelId);
                setModelSaveMessage(null);
              }}
              className="w-full p-2.5 border border-[#96784e] dark:border-[#352c23] rounded bg-[#f6efe2] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6] [color-scheme:light] dark:[color-scheme:dark] text-xs font-semibold outline-none focus:ring-1 focus:ring-[#8b7355] disabled:opacity-60"
            >
              <option
                value="inherit"
                className="bg-[#f6efe2] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6]"
              >
                Same as Default ({modelOptions.find((o) => o.id === defaultTextModel)?.shortLabel || defaultTextModel})
              </option>
              {modelOptions.map((opt) => (
                <option
                  key={opt.id}
                  value={opt.id}
                  className="bg-[#f6efe2] dark:bg-[#191613] text-[#21150c] dark:text-[#f5efe6]"
                >
                  {opt.label}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-[#5c4d3c] dark:text-[#a89b8b]">
              Override book imports independently (e.g., use GPT-6 Luna for bulk chapter imports while keeping Hydrogen for live chat). Changes apply immediately to in-process import jobs on their next step or AI call.
            </p>
          </div>
        </div>

        {/* Live API Connectivity & Block Check */}
        <div className="rounded-md border border-[#b79a6f]/60 dark:border-[#352c23] bg-[#e9dac0]/60 dark:bg-[#191512] p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#21150c] dark:text-[#f5efe6]">
              <Activity className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 shrink-0" />
              <span>Live API Status (Confirming Requests Are Not Blocked)</span>
              {pingCheckedAt && !isPingingModels && (
                <span className="text-[10px] font-normal text-[#6b5a46] dark:text-[#9c8f7f]">
                  · checked {new Date(pingCheckedAt).toLocaleTimeString()}
                </span>
              )}
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isPingingModels}
              onClick={() => void handlePingModels()}
              className="h-7 px-2.5 text-[11px] font-semibold gap-1.5 bg-[#f6efe2] dark:bg-[#241e19] border-[#96784e] dark:border-[#3c3228] text-[#21150c] dark:text-[#f5efe6] hover:bg-[#efe3cc] dark:hover:bg-[#2d2620] cursor-pointer"
            >
              <RefreshCw className={cn("w-3 h-3", isPingingModels && "animate-spin")} />
              <span>{isPingingModels ? "Pinging APIs…" : "Ping APIs"}</span>
            </Button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {modelOptions.map((opt) => {
              const ping = modelPingResults[opt.id];
              const isOk = ping?.status === "ok";
              const isBlocked = ping?.status === "blocked";
              const isUnconfigured = ping?.status === "unconfigured";
              return (
                <div
                  key={opt.id}
                  title={ping?.message || "Pending live ping"}
                  className={cn(
                    "rounded border px-2.5 py-2 text-[11px] flex flex-col gap-1",
                    isOk
                      ? "bg-emerald-50/80 dark:bg-emerald-950/25 border-emerald-500/40"
                      : isBlocked
                        ? "bg-rose-50/90 dark:bg-rose-950/30 border-rose-500/50"
                        : "bg-[#f6efe2]/70 dark:bg-[#211c18] border-[#c9b390] dark:border-[#332b23]",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#21150c] dark:text-[#f5efe6] truncate">
                      {opt.shortLabel}
                    </span>
                    {isPingingModels && !ping ? (
                      <span className="inline-flex items-center gap-1 text-[10px] text-[#6b5a46] dark:text-[#9c8f7f] shrink-0">
                        <Loader2 className="w-2.5 h-2.5 animate-spin" />
                        Pinging
                      </span>
                    ) : isOk ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300 shrink-0">
                        <CheckCircle2 className="w-2.5 h-2.5" />
                        OK · {ping.latencyMs}ms
                      </span>
                    ) : isBlocked ? (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold bg-rose-100 dark:bg-rose-900/50 text-rose-800 dark:text-rose-300 shrink-0">
                        <AlertCircle className="w-2.5 h-2.5" />
                        {ping.httpStatus ? `HTTP ${ping.httpStatus}` : "Blocked"}
                      </span>
                    ) : isUnconfigured ? (
                      <span className="px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold bg-amber-100 dark:bg-amber-900/40 text-amber-900 dark:text-amber-300 shrink-0">
                        No Key
                      </span>
                    ) : (
                      <span className="text-[10px] text-[#6b5a46] dark:text-[#9c8f7f] shrink-0">
                        —
                      </span>
                    )}
                  </div>
                  <div
                    className={cn(
                      "text-[10px] truncate",
                      isBlocked
                        ? "text-rose-800 dark:text-rose-300"
                        : "text-[#6b5a46] dark:text-[#9c8f7f]",
                    )}
                  >
                    {ping ? ping.message : isPingingModels ? "Sending test request…" : "Not tested yet"}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {usesOpenAi && !hasOpenAiKey && (
          <div className="flex items-start gap-2 p-2.5 rounded border border-amber-600/50 bg-amber-100/70 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              <strong>OPENAI_API_KEY</strong> is not set on this Cloud Run service yet. Until you add <code className="font-mono">OPENAI_API_KEY</code> to your Cloud Run environment variables, calls will safely fall back to Gemini.
            </span>
          </div>
        )}
        {usesMeta && !hasMetaKey && (
          <div className="p-2.5 rounded border border-amber-600/50 text-xs text-amber-900 dark:text-amber-200">
            META_MUSE_TOKEN or META_API_KEY is required for Muse models.
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="text-xs">
            {modelSaveMessage && (
              <span
                className={cn(
                  "inline-flex items-center gap-1.5 font-medium",
                  modelSaveMessage.type === "success"
                    ? "text-emerald-800 dark:text-emerald-300"
                    : "text-rose-700 dark:text-rose-300",
                )}
              >
                {modelSaveMessage.type === "success" ? (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                )}
                {modelSaveMessage.text}
              </span>
            )}
          </div>
          <Button
            type="button"
            onClick={() => void handleSaveModelSettings()}
            disabled={isLoadingModels || isSavingModels}
            className="h-9 px-4 bg-[#21150c] hover:bg-[#3a2618] dark:bg-[#d4b88c] dark:hover:bg-[#e5cfa8] text-[#faf5eb] dark:text-[#1a130c] text-xs font-bold uppercase tracking-wider flex items-center gap-2 cursor-pointer"
          >
            {isSavingModels ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Saving...
              </>
            ) : (
              <>
                <Save className="w-3.5 h-3.5" />
                Save Model Settings
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Prompt Scope Switch */}
      <div className="flex border-b border-[#b39770] dark:border-[#2e261f] overflow-x-auto">
        <button
          onClick={() => setPromptScope("global")}
          className={cn(
            "flex-1 sm:flex-initial px-3 sm:px-6 py-3 text-xs font-bold uppercase tracking-widest transition-colors whitespace-nowrap text-center",
            promptScope === "global"
              ? "bg-[#d5bb90] dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-b-2 border-amber-800"
              : "text-gray-400 dark:text-[#8c7f70] hover:text-gray-600 dark:hover:text-[#cfc3b3]",
          )}
        >
          Global Style (Novel-Wide)
        </button>
        <button
          onClick={() => setPromptScope("scene")}
          className={cn(
            "flex-1 sm:flex-initial px-3 sm:px-6 py-3 text-xs font-bold uppercase tracking-widest transition-colors whitespace-nowrap text-center",
            promptScope === "scene"
              ? "bg-[#d5bb90] dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-b-2 border-amber-800"
              : "text-gray-400 dark:text-[#8c7f70] hover:text-gray-600 dark:hover:text-[#cfc3b3]",
          )}
        >
          Scene Specific Overrides
        </button>
      </div>

      <div className="bg-[#decaa9] dark:bg-[#211c18] border border-[#96784e] dark:border-[#352c23] p-4 sm:p-6 rounded-lg flex-1 flex flex-col">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
          <h3 className="text-lg font-serif font-bold">
            {promptScope === "global"
              ? "Style Prompt Override"
              : "Scene Prompt Override"}
          </h3>
          {promptScope === "scene" && novelData && (
            <AdminSearchableSelect
              value={selectedSceneId}
              options={sceneOptions}
              onChange={setSelectedSceneId}
              placeholder="Select a scene..."
              searchPlaceholder="Search scenes or chapters..."
              ariaLabel="Select scene for prompt override"
              emptyText="No matching scenes."
              className="w-full sm:w-64"
              triggerClassName="px-2.5 py-2 sm:py-1.5 border border-[#96784e] dark:border-[#352c23] rounded bg-[#f6efe2] dark:bg-[#191613]"
              menuMinWidth={280}
              align="right"
            />
          )}
        </div>

        <p className="text-sm text-gray-600 dark:text-[#cfc3b3] mb-6 leading-relaxed">
          {promptScope === "global"
            ? "Define the global visual style for this novel. This prompt will be appended to every scene generation to maintain aesthetic consistency."
            : "Define a specific prompt override for this scene. If set, this will be used INSTEAD of the global style prompt for this specific scene."}
        </p>

        {promptScope === "scene" && selectedSceneData && (
          <div className="mb-6 grid grid-cols-1 md:grid-cols-2 gap-6 p-4 bg-[#decaa9] dark:bg-[#191613] border border-[#96784e] dark:border-[#352c23] rounded">
            <div className="space-y-4">
              <div
                className="aspect-video bg-[#c8af89] dark:bg-[#2a231d] border border-[#96784e] dark:border-[#352c23] overflow-hidden relative cursor-pointer group"
                onClick={() =>
                  promptBackgroundUrl &&
                  setLightboxImage(
                    appendCacheBuster(promptBackgroundUrl, assetVersion),
                  )
                }
              >
                {promptBackgroundUrl ? (
                  <CachedAsset
                    key={`${selectedSceneData.id}-${promptBackgroundUrl}-${assetVersion}`}
                    src={appendCacheBuster(promptBackgroundUrl, assetVersion)}
                    alt="Current Stage Image"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    refreshKey={assetVersion}
                    store="backgrounds"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-gray-400 dark:text-[#8c7f70]">
                    <ImageIcon className="w-8 h-8" />
                  </div>
                )}
                <div className="absolute inset-0 bg-black/0 group-hover:bg-black/20 transition-colors flex items-center justify-center">
                  <Plus className="w-8 h-8 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                </div>
                <div className="absolute top-2 left-2 px-2 py-1 bg-black/60 text-white text-[10px] font-bold uppercase tracking-widest">
                  Current Stage Image
                </div>
              </div>

              <div className="space-y-1">
                <h4 className="text-xs font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c]">
                  Scene Context
                </h4>
                <p className="text-xs text-gray-600 dark:text-[#cfc3b3] italic line-clamp-3">
                  "
                  {selectedSceneData.dialogue[0]?.text ||
                    "No dialogue description available."}
                  "
                </p>
              </div>
            </div>

            <div className="space-y-4">
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-widest text-[#8b7355] dark:text-[#d4b88c] flex items-center gap-2">
                  <AlertCircle className="w-3 h-3" />
                  Prompt Precedence
                </h4>
                <div className="space-y-2 text-[11px] font-mono">
                  <div
                    className={cn(
                      "flex items-center gap-2 p-1.5 rounded",
                      currentPrompt
                        ? "bg-green-50 dark:bg-emerald-950/40 text-green-800 dark:text-emerald-300 border border-green-100 dark:border-emerald-900/50"
                        : "bg-[#d7c09c] dark:bg-[#211c18] text-gray-400 dark:text-[#8c7f70]",
                    )}
                  >
                    <div
                      className={cn(
                        "w-2 h-2 rounded-full",
                        currentPrompt
                          ? "bg-green-500"
                          : "bg-gray-300 dark:bg-[#3a3128]",
                      )}
                    />
                    <span>
                      Scene Specific Override{" "}
                      {currentPrompt ? "(ACTIVE)" : "(EMPTY)"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 p-1.5 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 border border-blue-100 dark:border-blue-900/50 rounded">
                    <div className="w-2 h-2 rounded-full bg-blue-500" />
                    <span>Global Style Prompt (FALLBACK)</span>
                  </div>
                  <div className="flex items-center gap-2 p-1.5 bg-[#d7c09c] dark:bg-[#211c18] text-gray-600 dark:text-[#cfc3b3] border border-[#b39770] dark:border-[#2e261f] rounded">
                    <div className="w-2 h-2 rounded-full bg-gray-400 dark:bg-[#52463a]" />
                    <span>Novel Default Metadata (LAST RESORT)</span>
                  </div>
                </div>
              </div>

              <div className="pt-2 border-t border-[#b89d76] dark:border-[#26201a]">
                <p className="text-[10px] text-gray-500 dark:text-[#a89b8b] leading-relaxed uppercase font-bold tracking-tighter">
                  Location:{" "}
                  {(selectedSceneData.background.includes("/api/s3/")
                    ? selectedSceneData.background
                        .split("%2F")
                        .pop()
                        ?.replace(/\.(jpg|jpeg)$/i, "")
                    : selectedSceneData.background
                  )?.replace(/_/g, " ")}
                </p>
                <p className="text-[10px] text-gray-500 dark:text-[#a89b8b] leading-relaxed uppercase font-bold tracking-tighter">
                  Chapter: {selectedSceneData.chapterTitle}
                </p>
              </div>
            </div>
          </div>
        )}

        <div className="flex-1 flex flex-col gap-4">
          <div className="relative flex-1">
            {isFetchingPrompt && (
              <div className="absolute inset-0 bg-white/50 dark:bg-[#211c18]/70 z-10 flex items-center justify-center">
                <Loader2 className="w-6 h-6 animate-spin text-[#8b7355] dark:text-[#d4b88c]" />
              </div>
            )}
            <textarea
              value={currentPrompt}
              onChange={(e) => setCurrentPrompt(e.target.value)}
              placeholder="Enter style instructions (e.g. realistic, watercolor, cinematic lighting...)"
              className="w-full h-full min-h-[180px] sm:min-h-[220px] p-4 border border-[#96784e] dark:border-[#352c23] rounded bg-[#decaa9] dark:bg-[#191613] font-mono text-sm resize-none focus:ring-1 focus:ring-[#8b7355] outline-none transition-all"
            />
          </div>

          <div className="flex flex-col gap-2">
            {promptMessage && (
              <div
                className={cn(
                  "p-3 rounded text-sm text-center font-bold tracking-wider uppercase",
                  promptMessage.type === "success"
                    ? "bg-green-100 dark:bg-emerald-950/60 text-green-700 dark:text-emerald-300"
                    : "bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300",
                )}
              >
                {promptMessage.text}
              </div>
            )}
            <Button
              onClick={handleSavePrompt}
              disabled={
                isSavingPrompt ||
                isFetchingPrompt ||
                (promptScope === "scene" && !selectedSceneId)
              }
              className="bg-[#8b7355] hover:bg-[#7a654a] text-white font-bold tracking-widest uppercase text-xs h-12"
            >
              {isSavingPrompt ? (
                <Loader2 className="w-4 h-4 animate-spin mr-2" />
              ) : (
                <Save className="w-4 h-4 mr-2" />
              )}
              Save {promptScope === "global" ? "Global" : "Scene"} Prompt
            </Button>
          </div>
        </div>

        <div className="mt-6 p-4 bg-[#d5bb90] dark:bg-amber-950/40 border border-amber-100 dark:border-amber-900/50 rounded text-xs text-amber-800 dark:text-amber-300 leading-relaxed italic">
          <strong>Note:</strong>{" "}
          {promptScope === "global"
            ? "Changes to the style prompt will affect all future 'Regenerate' and 'Batch Generation' actions for this novel."
            : "Scene overrides take high precedence. They are useful for scenes that require a drastically different visual mood than the rest of the book."}
        </div>
      </div>
    </div>
  );
}
