import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import {
  X,
  Download,
  Copy,
  Check,
  AlignCenter,
  AlignLeft,
  Image as ImageIcon,
  Pencil,
  ExternalLink,
  Share2,
  Loader2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ModalMaximizeButton, useModalMaximize } from "./ModalMaximizeButton";
import {
  QUOTE_PLATFORMS,
  QUOTE_THEMES,
  QuoteCardRenderOptions,
  QuotePlatformId,
  QuoteSharePayload,
  QuoteThemeId,
  PublishedQuoteCardLink,
  buildInstagramUrl,
  buildPinterestPinUrl,
  buildShareCaption,
  buildXShareUrl,
  canNativeShareImageFiles,
  copyQuoteCardImageToClipboard,
  downloadQuoteCardPng,
  getQuotePlatform,
  nativeShareQuoteImage,
  openExternalUrlInNewTab,
  publishQuoteCardShareLink,
  renderQuoteCardToCanvas,
} from "../lib/quoteImageGenerator";
import { FacebookBrandIcon } from "./SocialShareIcons";

interface QuoteShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  payload: QuoteSharePayload | null;
  isDarkMode?: boolean;
}

function InstagramIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
    </svg>
  );
}

function XBrandIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

function PinterestIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={className}
      aria-hidden="true"
    >
      <path d="M12.017 2C6.486 2 2 6.486 2 12.017c0 4.242 2.636 7.868 6.357 9.323-.088-.792-.167-2.008.035-2.873.182-.78 1.175-4.979 1.175-4.979s-.3-.6-.3-1.486c0-1.392.807-2.432 1.812-2.432.855 0 1.268.642 1.268 1.411 0 .86-.547 2.146-.83 3.338-.236.998.5 1.812 1.483 1.812 1.78 0 3.148-1.877 3.148-4.585 0-2.397-1.723-4.073-4.183-4.073-2.85 0-4.522 2.138-4.522 4.347 0 .861.331 1.784.745 2.286a.3.3 0 0 1 .069.288c-.075.314-.245.998-.278 1.137-.044.183-.146.222-.337.134-1.259-.586-2.046-2.426-2.046-3.904 0-3.178 2.309-6.096 6.658-6.096 3.496 0 6.212 2.491 6.212 5.82 0 3.473-2.189 6.268-5.228 6.268-1.021 0-1.981-.531-2.31-1.158l-.629 2.397c-.228.876-.842 1.974-1.254 2.643.944.292 1.946.449 2.986.449 5.531 0 10.017-4.486 10.017-10.017C22.034 6.486 17.548 2 12.017 2z" />
    </svg>
  );
}

export function QuoteShareModal({
  isOpen,
  onClose,
  payload,
  isDarkMode = true,
}: QuoteShareModalProps) {
  const { isMaximized, toggleMaximize } = useModalMaximize(isOpen);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [platformId, setPlatformId] =
    useState<QuotePlatformId>("instagram-post");
  const [themeId, setThemeId] = useState<QuoteThemeId>(
    isDarkMode ? "obsidian-ink" : "archival-paper",
  );
  const [italicQuote, setItalicQuote] = useState<boolean>(true);
  const [align, setAlign] = useState<"center" | "left">("center");
  const [showChapter, setShowChapter] = useState<boolean>(false);
  const [showCharacter, setShowCharacter] = useState<boolean>(true);
  const [useCoverBackdrop, setUseCoverBackdrop] = useState<boolean>(false);
  const [coverAvailable, setCoverAvailable] = useState<boolean>(true);
  const [editableText, setEditableText] = useState<string>("");
  const [isEditingText, setIsEditingText] = useState<boolean>(false);

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [publishedFbLink, setPublishedFbLink] =
    useState<PublishedQuoteCardLink | null>(null);
  const [copiedShareLink, setCopiedShareLink] = useState<boolean>(false);
  const [copiedImage, setCopiedImage] = useState<boolean>(false);
  const [downloadedPng, setDownloadedPng] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [isPublishingFacebook, setIsPublishingFacebook] =
    useState<boolean>(false);

  // Sync draft text and sensible defaults whenever a new quote payload opens
  useEffect(() => {
    if (!isOpen || !payload) return;
    setEditableText(payload.text.trim());
    setIsEditingText(false);
    setStatusMessage(null);
    setPublishedFbLink(null);
    setCopiedShareLink(false);
    setCopiedImage(false);
    setDownloadedPng(false);
    setUseCoverBackdrop(false);
    setCoverAvailable(Boolean(payload.coverImage));
    setShowCharacter(
      Boolean(
        payload.characterName?.trim() &&
          payload.characterName.trim().toLowerCase() !== "narrator",
      ),
    );
  }, [isOpen, payload]);

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  const activePayload = useMemo<QuoteSharePayload | null>(() => {
    if (!payload) return null;
    return {
      ...payload,
      text: editableText.trim() || payload.text,
    };
  }, [payload, editableText]);

  const renderOptions = useMemo<QuoteCardRenderOptions>(
    () => ({
      platformId,
      themeId,
      italicQuote,
      align,
      showChapter,
      showCharacter,
      useCoverBackdrop,
    }),
    [
      platformId,
      themeId,
      italicQuote,
      align,
      showChapter,
      showCharacter,
      useCoverBackdrop,
    ],
  );

  // Re-render live canvas preview whenever payload or styling changes
  useEffect(() => {
    if (!isOpen || !activePayload || !canvasRef.current) return;
    let cancelled = false;
    void renderQuoteCardToCanvas(
      canvasRef.current,
      activePayload,
      renderOptions,
    ).then((res) => {
      if (cancelled) return;
      if (useCoverBackdrop && !res.usedCoverBackdrop) {
        setCoverAvailable(false);
        setUseCoverBackdrop(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, activePayload, renderOptions, useCoverBackdrop]);

  if (!isOpen || !activePayload) return null;

  const activePreset = getQuotePlatform(platformId);
  const hasNamedCharacter = Boolean(
    activePayload.characterName?.trim() &&
      activePayload.characterName.trim().toLowerCase() !== "narrator",
  );
  const hasChapter = Boolean(activePayload.chapterTitle?.trim());

  const showTransientStatus = (msg: string) => {
    setStatusMessage(msg);
  };

  const handleDownloadPng = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      await downloadQuoteCardPng(activePayload, renderOptions);
      setDownloadedPng(true);
      showTransientStatus(
        `Saved ${activePreset.label} PNG (${activePreset.width} × ${activePreset.height}).`,
      );
      window.setTimeout(() => setDownloadedPng(false), 2200);
    } catch {
      showTransientStatus("Could not generate PNG image.");
    } finally {
      setIsExporting(false);
    }
  };

  const handleCopyImage = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const ok = await copyQuoteCardImageToClipboard(
        activePayload,
        renderOptions,
      );
      if (ok) {
        setCopiedImage(true);
        showTransientStatus(
          "Quote image copied to clipboard — paste directly into X, Instagram, or Pinterest.",
        );
        window.setTimeout(() => setCopiedImage(false), 2200);
      } else {
        await downloadQuoteCardPng(activePayload, renderOptions);
        showTransientStatus(
          "Clipboard image copy isn’t supported in this browser — saved PNG instead.",
        );
      }
    } finally {
      setIsExporting(false);
    }
  };

  const handlePreparePlatformExport = async (
    targetGroup: "instagram" | "x" | "pinterest",
  ) => {
    // Use the exact preset currently displayed if it already matches the platform;
    // otherwise switch & export in that platform's ideal ratio automatically.
    const exportPlatformId: QuotePlatformId =
      targetGroup === "instagram"
        ? platformId === "instagram-story"
          ? "instagram-story"
          : "instagram-post"
        : targetGroup === "x"
          ? "x"
          : "pinterest";

    if (exportPlatformId !== platformId) {
      setPlatformId(exportPlatformId);
    }

    const exportOpts: QuoteCardRenderOptions = {
      ...renderOptions,
      platformId: exportPlatformId,
    };

    try {
      const caption = buildShareCaption(activePayload, showCharacter);
      if (targetGroup === "x") {
        const copied = await copyQuoteCardImageToClipboard(
          activePayload,
          exportOpts,
        );
        await downloadQuoteCardPng(activePayload, exportOpts);
        showTransientStatus(
          copied
            ? "16:9 image saved & copied — paste or attach it in the X composer."
            : "16:9 PNG saved — attach it to your post in X.",
        );
      } else if (targetGroup === "pinterest") {
        await downloadQuoteCardPng(activePayload, exportOpts);
        try {
          await navigator.clipboard?.writeText(caption);
        } catch {}
        showTransientStatus(
          "2:3 Pinterest Pin PNG saved and caption copied — drop it into Pinterest’s Pin Builder.",
        );
      } else {
        await downloadQuoteCardPng(activePayload, exportOpts);
        try {
          await navigator.clipboard?.writeText(caption);
        } catch {}
        const label =
          exportPlatformId === "instagram-story"
            ? "9:16 Story"
            : "4:5 Post";
        showTransientStatus(
          `${label} PNG saved & caption copied — upload directly to Instagram.`,
        );
      }
    } catch {
      showTransientStatus("Could not prepare quote image for export.");
    }
  };

  const handleShareToFacebook = async () => {
    if (isPublishingFacebook || isExporting) return;
    setIsPublishingFacebook(true);
    setCopiedShareLink(false);
    const fbPlatformId: QuotePlatformId = "facebook";
    if (platformId !== fbPlatformId) {
      setPlatformId(fbPlatformId);
    }
    const exportOpts: QuoteCardRenderOptions = {
      ...renderOptions,
      platformId: fbPlatformId,
    };
    showTransientStatus("Publishing highlight card link for Facebook preview…");
    try {
      const published = await publishQuoteCardShareLink(activePayload, exportOpts);
      setPublishedFbLink(published);
      openExternalUrlInNewTab(published.facebookShareUrl);
      showTransientStatus(
        "Highlight card published — opened Facebook post composer with card preview.",
      );
    } catch (err) {
      showTransientStatus(
        err instanceof Error
          ? err.message
          : "Could not publish highlight card for Facebook.",
      );
    } finally {
      setIsPublishingFacebook(false);
    }
  };

  const handleNativeShareImage = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const result = await nativeShareQuoteImage(activePayload, renderOptions);
      if (result === "shared") {
        showTransientStatus("Shared quote card image.");
      }
    } finally {
      setIsExporting(false);
    }
  };

  const nativeImageShareSupported = canNativeShareImageFiles();
  const xShareHref = buildXShareUrl(activePayload);
  const pinterestHref = buildPinterestPinUrl();
  const instagramHref = buildInstagramUrl();

  const surfaceClass = isDarkMode
    ? "bg-[#15120f] border-[#2e271f] text-[#f3ede3]"
    : "bg-[#dcc7a5] border-[#a08258] text-[#1e1a16]";
  const hairlineBorder = isDarkMode ? "border-[#2a231c]" : "border-[#e6dfd2]";
  const subtleText = isDarkMode ? "text-[#a69884]" : "text-[#6f6253]";
  const labelText = isDarkMode ? "text-[#9a8b77]" : "text-[#7a6c5b]";

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      onClick={onClose}
      data-anchored-dropdown-ignore="true"
      className={cn(
        "fixed inset-0 z-[130] flex items-center justify-center bg-black/75 backdrop-blur-sm",
        isMaximized ? "p-0" : "p-3 sm:p-5",
      )}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.985, y: 6 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.985, y: 6 }}
        transition={{ duration: 0.18 }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Share Quote Image"
        className={cn(
          "relative flex flex-col border shadow-2xl overflow-hidden transition-[width,height] duration-200",
          surfaceClass,
          isMaximized
            ? "w-full h-full max-w-none max-h-none rounded-none"
            : "w-full max-w-5xl max-h-[92vh] rounded-md",
        )}
      >
        {/* Header */}
        <div
          className={cn(
            "flex items-center justify-between gap-4 px-5 py-3.5 border-b shrink-0",
            hairlineBorder,
          )}
        >
          <div className="min-w-0">
            <h2 className="font-serif text-xl sm:text-2xl font-medium tracking-tight leading-none truncate">
              Share Quote Card
            </h2>
            <p className={cn("text-xs mt-1 truncate", subtleText)}>
              {activePayload.bookTitle}
              {activePayload.author ? ` · ${activePayload.author}` : ""}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <ModalMaximizeButton
              isMaximized={isMaximized}
              onToggle={toggleMaximize}
              className={cn(
                "h-8 w-8 rounded-sm",
                isDarkMode
                  ? "text-[#b6a996] hover:text-white hover:bg-white/10"
                  : "text-[#6c5e4e] hover:text-black hover:bg-black/5",
              )}
            />
            <button
              type="button"
              onClick={onClose}
              aria-label="Close quote share dialog"
              className={cn(
                "h-8 w-8 inline-flex items-center justify-center rounded-sm transition-colors cursor-pointer",
                isDarkMode
                  ? "text-[#b6a996] hover:text-white hover:bg-white/10"
                  : "text-[#6c5e4e] hover:text-black hover:bg-black/5",
              )}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body: Live Preview Stage + Editorial Controls */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden">
          {/* Left: Gallery Preview Stage */}
          <div
            className={cn(
              "lg:flex-1 flex flex-col items-center justify-center px-5 py-6 sm:px-8 sm:py-8 lg:min-h-0 relative",
              isDarkMode ? "bg-[#0e0c0a]" : "bg-[#efeae0]",
            )}
          >
            <div className="w-full flex-1 min-h-[260px] max-h-[46vh] lg:max-h-full flex items-center justify-center">
              <canvas
                ref={canvasRef}
                aria-label={`Preview of ${activePreset.label} quote image`}
                className="max-w-full max-h-[42vh] lg:max-h-[calc(92vh-160px)] w-auto h-auto object-contain shadow-[0_18px_48px_rgba(0,0,0,0.28)]"
              />
            </div>

            <div
              className={cn(
                "mt-4 flex items-center gap-2 text-[11px] tracking-[0.14em] uppercase tabular-nums shrink-0",
                subtleText,
              )}
            >
              <span>{activePreset.label}</span>
              <span aria-hidden="true">·</span>
              <span>{activePreset.aspectLabel}</span>
              <span aria-hidden="true">·</span>
              <span>
                {activePreset.width} × {activePreset.height}
              </span>
            </div>
          </div>

          {/* Right: Controls & Share Actions */}
          <div
            className={cn(
              "w-full lg:w-[370px] xl:w-[392px] shrink-0 border-t lg:border-t-0 lg:border-l flex flex-col lg:overflow-y-auto",
              hairlineBorder,
            )}
          >
            <div className="p-5 space-y-5 flex-1">
              {/* 1. Platform Format */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span
                    className={cn(
                      "text-[11px] font-medium uppercase tracking-[0.16em]",
                      labelText,
                    )}
                  >
                    Platform Format
                  </span>
                  <span className={cn("text-[11px] tabular-nums", subtleText)}>
                    {activePreset.hint}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {QUOTE_PLATFORMS.map((preset) => {
                    const active = preset.id === platformId;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setPlatformId(preset.id)}
                        className={cn(
                          "flex items-center justify-between gap-2 px-3 py-2 text-xs border transition-colors cursor-pointer whitespace-nowrap",
                          active
                            ? isDarkMode
                              ? "border-[#c9a46b] bg-[#231d16] text-[#f7f1e7]"
                              : "border-[#1e1a16] bg-[#1e1a16] text-[#fbf9f5]"
                            : isDarkMode
                              ? "border-[#2c251d] bg-transparent text-[#c8bca9] hover:border-[#4b3f31] hover:text-white"
                              : "border-[#a4875e] bg-[#decaa9]/70 text-[#4c4236] hover:border-[#9e8d77] hover:text-[#1e1a16]",
                        )}
                      >
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          {preset.platformGroup === "instagram" && (
                            <InstagramIcon className="w-3.5 h-3.5 shrink-0" />
                          )}
                          {preset.platformGroup === "x" && (
                            <XBrandIcon className="w-3 h-3 shrink-0" />
                          )}
                          {preset.platformGroup === "facebook" && (
                            <FacebookBrandIcon className="w-3.5 h-3.5 text-[#1877F2] shrink-0" />
                          )}
                          {preset.platformGroup === "pinterest" && (
                            <PinterestIcon className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>{preset.shortLabel}</span>
                        </span>
                        <span
                          className={cn(
                            "text-[10px] tabular-nums opacity-70",
                          )}
                        >
                          {preset.aspectLabel}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. Paper & Palette */}
              <div className={cn("pt-4 border-t", hairlineBorder)}>
                <div className="flex items-center justify-between mb-2.5">
                  <span
                    className={cn(
                      "text-[11px] font-medium uppercase tracking-[0.16em]",
                      labelText,
                    )}
                  >
                    Paper &amp; Palette
                  </span>
                  <span className={cn("text-[11px]", subtleText)}>
                    {useCoverBackdrop
                      ? "Book Cover Wash"
                      : QUOTE_THEMES.find((t) => t.id === themeId)?.label}
                  </span>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  {QUOTE_THEMES.map((theme) => {
                    const selected = !useCoverBackdrop && themeId === theme.id;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() => {
                          setUseCoverBackdrop(false);
                          setThemeId(theme.id);
                        }}
                        title={theme.label}
                        aria-label={theme.label}
                        className={cn(
                          "relative h-8 w-8 rounded-full border transition-transform cursor-pointer flex items-center justify-center",
                          selected
                            ? isDarkMode
                              ? "ring-2 ring-[#c9a46b] ring-offset-2 ring-offset-[#15120f] border-transparent scale-105"
                              : "ring-2 ring-[#1e1a16] ring-offset-2 ring-offset-[#fbf9f5] border-transparent scale-105"
                            : isDarkMode
                              ? "border-white/20 hover:scale-105"
                              : "border-black/15 hover:scale-105",
                        )}
                        style={{ backgroundColor: theme.swatchBg }}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: theme.swatchAccent }}
                        />
                      </button>
                    );
                  })}

                  {activePayload.coverImage && coverAvailable && (
                    <button
                      type="button"
                      onClick={() => setUseCoverBackdrop((prev) => !prev)}
                      title="Use book cover backdrop"
                      className={cn(
                        "h-8 px-2.5 text-[11px] font-medium border inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap",
                        useCoverBackdrop
                          ? isDarkMode
                            ? "border-[#c9a46b] bg-[#231d16] text-[#f7f1e7]"
                            : "border-[#1e1a16] bg-[#1e1a16] text-[#fbf9f5]"
                          : isDarkMode
                            ? "border-[#2c251d] text-[#c8bca9] hover:border-[#4b3f31] hover:text-white"
                            : "border-[#a4875e] bg-[#decaa9]/70 text-[#4c4236] hover:border-[#9e8d77]",
                      )}
                    >
                      <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>Book Cover</span>
                    </button>
                  )}
                </div>
              </div>

              {/* 3. Typography & Details */}
              <div className={cn("pt-4 border-t space-y-3", hairlineBorder)}>
                <span
                  className={cn(
                    "block text-[11px] font-medium uppercase tracking-[0.16em]",
                    labelText,
                  )}
                >
                  Typography &amp; Details
                </span>

                <div className="grid grid-cols-2 gap-2">
                  {/* Italic vs Roman */}
                  <div
                    className={cn(
                      "grid grid-cols-2 border overflow-hidden",
                      hairlineBorder,
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setItalicQuote(true)}
                      className={cn(
                        "py-1.5 text-xs font-serif italic transition-colors cursor-pointer whitespace-nowrap",
                        italicQuote
                          ? isDarkMode
                            ? "bg-[#262018] text-[#f5efe5]"
                            : "bg-[#1e1a16] text-white"
                          : isDarkMode
                            ? "text-[#9f917e] hover:text-white"
                            : "text-[#6b5e4f] hover:text-black",
                      )}
                    >
                      Italic
                    </button>
                    <button
                      type="button"
                      onClick={() => setItalicQuote(false)}
                      className={cn(
                        "py-1.5 text-xs font-serif transition-colors cursor-pointer whitespace-nowrap border-l",
                        hairlineBorder,
                        !italicQuote
                          ? isDarkMode
                            ? "bg-[#262018] text-[#f5efe5]"
                            : "bg-[#1e1a16] text-white"
                          : isDarkMode
                            ? "text-[#9f917e] hover:text-white"
                            : "text-[#6b5e4f] hover:text-black",
                      )}
                    >
                      Roman
                    </button>
                  </div>

                  {/* Center vs Left alignment */}
                  <div
                    className={cn(
                      "grid grid-cols-2 border overflow-hidden",
                      hairlineBorder,
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setAlign("center")}
                      aria-label="Center align quote"
                      className={cn(
                        "py-1.5 text-xs inline-flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap",
                        align === "center"
                          ? isDarkMode
                            ? "bg-[#262018] text-[#f5efe5]"
                            : "bg-[#1e1a16] text-white"
                          : isDarkMode
                            ? "text-[#9f917e] hover:text-white"
                            : "text-[#6b5e4f] hover:text-black",
                      )}
                    >
                      <AlignCenter className="w-3.5 h-3.5" />
                      <span>Center</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAlign("left")}
                      aria-label="Left align quote"
                      className={cn(
                        "py-1.5 text-xs inline-flex items-center justify-center gap-1 transition-colors cursor-pointer whitespace-nowrap border-l",
                        hairlineBorder,
                        align === "left"
                          ? isDarkMode
                            ? "bg-[#262018] text-[#f5efe5]"
                            : "bg-[#1e1a16] text-white"
                          : isDarkMode
                            ? "text-[#9f917e] hover:text-white"
                            : "text-[#6b5e4f] hover:text-black",
                      )}
                    >
                      <AlignLeft className="w-3.5 h-3.5" />
                      <span>Left</span>
                    </button>
                  </div>
                </div>

                {(hasNamedCharacter || hasChapter) && (
                  <div className="flex items-center gap-4 pt-0.5 flex-wrap">
                    {hasNamedCharacter && (
                      <label className="inline-flex items-center gap-2 text-xs cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={showCharacter}
                          onChange={(e) => setShowCharacter(e.target.checked)}
                          className="accent-[#b58b4c] cursor-pointer"
                        />
                        <span className={subtleText}>Show speaker</span>
                      </label>
                    )}
                    {hasChapter && (
                      <label className="inline-flex items-center gap-2 text-xs cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={showChapter}
                          onChange={(e) => setShowChapter(e.target.checked)}
                          className="accent-[#b58b4c] cursor-pointer"
                        />
                        <span className={subtleText}>Show chapter</span>
                      </label>
                    )}
                  </div>
                )}

                {/* Optional Quote Trim */}
                <div>
                  <button
                    type="button"
                    onClick={() => setIsEditingText((prev) => !prev)}
                    className={cn(
                      "inline-flex items-center gap-1.5 text-xs transition-colors cursor-pointer",
                      isDarkMode
                        ? "text-[#c9a46b] hover:text-[#e0be89]"
                        : "text-[#7a5a2b] hover:text-[#1e1a16]",
                    )}
                  >
                    <Pencil className="w-3 h-3" />
                    <span>
                      {isEditingText ? "Done editing quote" : "Trim or edit quote text"}
                    </span>
                  </button>
                  {isEditingText && (
                    <textarea
                      value={editableText}
                      onChange={(e) => setEditableText(e.target.value)}
                      rows={4}
                      placeholder="Refine the quote excerpt..."
                      className={cn(
                        "mt-2 w-full p-2.5 text-sm font-serif border focus:outline-none resize-y",
                        isDarkMode
                          ? "bg-[#1c1813] border-[#382f25] text-[#f3ede3] focus:border-[#c9a46b]"
                          : "bg-[#decaa9] border-[#d6ccb9] text-[#1e1a16] focus:border-[#1e1a16]",
                      )}
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Footer: Share to Instagram, X, Pinterest + Download / Copy */}
            <div
              className={cn(
                "p-5 border-t space-y-3 shrink-0",
                hairlineBorder,
                isDarkMode ? "bg-[#120f0c]" : "bg-[#cbb38e]",
              )}
            >
              {/* Direct Export Actions */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void handleDownloadPng()}
                  disabled={isExporting}
                  className={cn(
                    "h-9 px-3 text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap",
                    isDarkMode
                      ? "bg-[#d4b078] text-[#17130e] hover:bg-[#e1bf8b]"
                      : "bg-[#1e1a16] text-[#fbf9f5] hover:bg-[#332c25]",
                  )}
                >
                  {isExporting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : downloadedPng ? (
                    <Check className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Download className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{downloadedPng ? "Saved PNG" : "Download PNG"}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleCopyImage()}
                  disabled={isExporting}
                  className={cn(
                    "h-9 px-3 text-xs font-medium border inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap",
                    isDarkMode
                      ? "border-[#382f25] bg-[#1a1612] text-[#ece3d5] hover:border-[#62523f] hover:text-white"
                      : "border-[#d4c9b8] bg-[#decaa9] text-[#2b241d] hover:border-[#1e1a16]",
                  )}
                >
                  {copiedImage ? (
                    <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{copiedImage ? "Copied" : "Copy Image"}</span>
                </button>
              </div>

              {/* Share Directly to Facebook, Instagram, X, and Pinterest */}
              <div>
                <span
                  className={cn(
                    "block text-[10px] font-medium uppercase tracking-[0.16em] mb-2",
                    labelText,
                  )}
                >
                  Share to Platform
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={isPublishingFacebook || isExporting}
                    onClick={() => void handleShareToFacebook()}
                    className={cn(
                      "h-9 px-2 text-xs font-medium border inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60",
                      isDarkMode
                        ? "border-[#312920] bg-[#1a1612] text-[#e8dfd1] hover:border-[#1877F2] hover:text-white"
                        : "border-[#9b7d53] bg-[#decaa9] text-[#2c251e] hover:border-[#1877F2]",
                    )}
                    title="Publish 1200×630 quote card link and open Facebook post composer"
                  >
                    {isPublishingFacebook ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    ) : (
                      <FacebookBrandIcon className="w-3.5 h-3.5 text-[#1877F2] shrink-0" />
                    )}
                    <span>{isPublishingFacebook ? "Preparing…" : "Facebook"}</span>
                    {!isPublishingFacebook && (
                      <ExternalLink className="w-2.5 h-2.5 opacity-55 shrink-0" />
                    )}
                  </button>

                  <a
                    href={xShareHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      void handlePreparePlatformExport("x");
                    }}
                    className={cn(
                      "h-9 px-2 text-xs font-medium border inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap",
                      isDarkMode
                        ? "border-[#312920] bg-[#1a1612] text-[#e8dfd1] hover:border-[#c9a46b] hover:text-white"
                        : "border-[#9b7d53] bg-[#decaa9] text-[#2c251e] hover:border-[#1e1a16]",
                    )}
                    title="Save & copy 16:9 PNG and open X post composer"
                  >
                    <XBrandIcon className="w-3 h-3 shrink-0" />
                    <span>X</span>
                    <ExternalLink className="w-2.5 h-2.5 opacity-55 shrink-0" />
                  </a>

                  <a
                    href={instagramHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      void handlePreparePlatformExport("instagram");
                    }}
                    className={cn(
                      "h-9 px-2 text-xs font-medium border inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap",
                      isDarkMode
                        ? "border-[#312920] bg-[#1a1612] text-[#e8dfd1] hover:border-[#c9a46b] hover:text-white"
                        : "border-[#9b7d53] bg-[#decaa9] text-[#2c251e] hover:border-[#1e1a16]",
                    )}
                    title="Save Instagram-sized PNG, copy caption, and open Instagram"
                  >
                    <InstagramIcon className="w-3.5 h-3.5 shrink-0" />
                    <span>Instagram</span>
                    <ExternalLink className="w-2.5 h-2.5 opacity-55 shrink-0" />
                  </a>

                  <a
                    href={pinterestHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => {
                      void handlePreparePlatformExport("pinterest");
                    }}
                    className={cn(
                      "h-9 px-2 text-xs font-medium border inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap",
                      isDarkMode
                        ? "border-[#312920] bg-[#1a1612] text-[#e8dfd1] hover:border-[#c9a46b] hover:text-white"
                        : "border-[#9b7d53] bg-[#decaa9] text-[#2c251e] hover:border-[#1e1a16]",
                    )}
                    title="Save 2:3 Pin PNG, copy caption, and open Pinterest Pin Builder"
                  >
                    <PinterestIcon className="w-3.5 h-3.5 shrink-0" />
                    <span>Pinterest</span>
                    <ExternalLink className="w-2.5 h-2.5 opacity-55 shrink-0" />
                  </a>
                </div>

                {nativeImageShareSupported && (
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={() => void handleNativeShareImage()}
                    className={cn(
                      "mt-1.5 w-full h-8 px-3 text-xs font-medium border inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap",
                      isDarkMode
                        ? "border-[#312920] bg-[#1a1612] text-[#e8dfd1] hover:border-[#c9a46b] hover:text-white"
                        : "border-[#9b7d53] bg-[#decaa9] text-[#2c251e] hover:border-[#1e1a16]",
                    )}
                  >
                    <Share2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Share Image via Device Sheet</span>
                  </button>
                )}
              </div>

              {statusMessage && (
                <div
                  role="status"
                  className={cn(
                    "text-[11px] leading-relaxed pt-1 space-y-1.5",
                    isDarkMode ? "text-[#d4b078]" : "text-[#6e4f24]",
                  )}
                >
                  <p className="flex items-start gap-1.5">
                    <Share2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{statusMessage}</span>
                  </p>
                  {publishedFbLink && (
                    <div className="flex items-center flex-wrap gap-2 pl-5">
                      <a
                        href={publishedFbLink.facebookShareUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline underline-offset-2 font-medium inline-flex items-center gap-1 hover:opacity-80"
                      >
                        <span>Open Facebook Post</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard
                            ?.writeText(publishedFbLink.shareUrl)
                            .then(() => {
                              setCopiedShareLink(true);
                              window.setTimeout(() => setCopiedShareLink(false), 2000);
                            });
                        }}
                        className="underline underline-offset-2 font-medium inline-flex items-center gap-1 cursor-pointer hover:opacity-80"
                      >
                        {copiedShareLink ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-500" />
                            <span>Link copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy Card Link</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}
