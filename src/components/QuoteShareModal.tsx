import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "motion/react";
import {
  X,
  Download,
  Copy,
  Check,
  AlignCenter,
  AlignLeft,
  Image as ImageIcon,
  ExternalLink,
  Share2,
  Share,
  MessageCircle,
  Loader2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ModalCloseButton, ModalMaximizeButton, useModalMaximize } from "./ModalMaximizeButton";
import {
  QUOTE_THEMES,
  PublishedQuoteCardLink,
  QuoteCardRenderOptions,
  QuotePlatformId,
  QuoteSharePayload,
  QuoteThemeId,
  buildIMessageShareUrl,
  buildShareCaption,
  canNativeShareImageFiles,
  canvasToPngBlob,
  copyQuoteCardImageToClipboard,
  downloadQuoteCardPng,
  exportQuoteCardPngBlob,
  getQuotePlatform,
  isAppleDevice,
  isIPhoneDevice,
  nativeShareQuoteImage,
  openSmsShareUrl,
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

export function QuoteShareModal({
  isOpen,
  onClose,
  payload,
  isDarkMode = true,
}: QuoteShareModalProps) {
  const { isMaximized, toggleMaximize } = useModalMaximize(isOpen);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const platformId: QuotePlatformId = "facebook";
  const isIPhone = useMemo(() => isIPhoneDevice(), []);
  const showIMessageOption = useMemo(() => isIPhone || isAppleDevice(), [isIPhone]);
  const [themeId, setThemeId] = useState<QuoteThemeId>(
    isDarkMode ? "obsidian-ink" : "archival-paper",
  );
  const [italicQuote, setItalicQuote] = useState<boolean>(true);
  const [align, setAlign] = useState<"center" | "left">("center");
  const [showChapter, setShowChapter] = useState<boolean>(false);
  const [showCharacter, setShowCharacter] = useState<boolean>(true);
  const [useCoverBackdrop, setUseCoverBackdrop] = useState<boolean>(
    Boolean(payload?.coverImage),
  );
  const [coverAvailable, setCoverAvailable] = useState<boolean>(
    Boolean(payload?.coverImage),
  );

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [publishedShareAction, setPublishedShareAction] = useState<{
    kind: "facebook" | "imessage";
    href: string;
    shareUrl: string;
  } | null>(null);
  const [readyPublished, setReadyPublished] =
    useState<PublishedQuoteCardLink | null>(null);
  const [needsFacebookContinue, setNeedsFacebookContinue] =
    useState<boolean>(false);
  const [copiedShareLink, setCopiedShareLink] = useState<boolean>(false);
  const [copiedImage, setCopiedImage] = useState<boolean>(false);
  const [downloadedPng, setDownloadedPng] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [isPublishingFacebook, setIsPublishingFacebook] =
    useState<boolean>(false);
  const [isPublishingIMessage, setIsPublishingIMessage] =
    useState<boolean>(false);
  const [isSystemSharing, setIsSystemSharing] = useState<boolean>(false);

  const publishedCacheRef = useRef<Map<string, PublishedQuoteCardLink>>(
    new Map(),
  );
  const inFlightPublishRef = useRef<
    Map<string, Promise<PublishedQuoteCardLink>>
  >(new Map());
  const latestSignatureRef = useRef<string>("");
  const renderedSignatureRef = useRef<string>("");

  // Sync sensible defaults whenever a new quote payload opens
  useEffect(() => {
    if (!isOpen || !payload) return;
    const hasCover = Boolean(payload.coverImage);
    setStatusMessage(null);
    setPublishedShareAction(null);
    setReadyPublished(null);
    setNeedsFacebookContinue(false);
    setCopiedShareLink(false);
    setCopiedImage(false);
    setDownloadedPng(false);
    setUseCoverBackdrop(hasCover);
    setCoverAvailable(hasCover);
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
      text: payload.text.trim(),
    };
  }, [payload]);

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

  const cardSignature = useMemo(() => {
    if (!activePayload) return "";
    return JSON.stringify([
      activePayload.text,
      activePayload.bookTitle,
      activePayload.author,
      activePayload.chapterTitle || "",
      activePayload.characterName || "",
      activePayload.coverImage || "",
      renderOptions.platformId,
      renderOptions.themeId,
      renderOptions.italicQuote,
      renderOptions.align,
      renderOptions.showChapter,
      renderOptions.showCharacter,
      renderOptions.useCoverBackdrop,
    ]);
  }, [activePayload, renderOptions]);

  latestSignatureRef.current = cardSignature;

  const ensurePublishedForCurrentCard = (
    payloadToPublish: QuoteSharePayload,
    optsToPublish: QuoteCardRenderOptions,
    sig: string,
  ): Promise<PublishedQuoteCardLink> => {
    const cached = publishedCacheRef.current.get(sig);
    if (cached) {
      if (latestSignatureRef.current === sig) {
        setReadyPublished(cached);
      }
      return Promise.resolve(cached);
    }

    const existing = inFlightPublishRef.current.get(sig);
    if (existing) return existing;

    const blobPromise =
      canvasRef.current && renderedSignatureRef.current === sig
        ? canvasToPngBlob(canvasRef.current).catch(() =>
            exportQuoteCardPngBlob(payloadToPublish, optsToPublish),
          )
        : exportQuoteCardPngBlob(payloadToPublish, optsToPublish);

    const request = publishQuoteCardShareLink(
      payloadToPublish,
      optsToPublish,
      blobPromise,
    )
      .then((published) => {
        publishedCacheRef.current.set(sig, published);
        if (latestSignatureRef.current === sig) {
          setReadyPublished(published);
        }
        return published;
      })
      .finally(() => {
        inFlightPublishRef.current.delete(sig);
      });

    inFlightPublishRef.current.set(sig, request);
    return request;
  };

  // Re-render live canvas preview and warm the Facebook share link so clicking uses a native <a> tag (never popup-blocked)
  useEffect(() => {
    if (!isOpen || !activePayload || !canvasRef.current) return;
    let cancelled = false;
    let prewarmTimer: number | null = null;

    const cached = publishedCacheRef.current.get(cardSignature) || null;
    setReadyPublished(cached);
    setNeedsFacebookContinue(false);

    void renderQuoteCardToCanvas(
      canvasRef.current,
      activePayload,
      renderOptions,
    ).then((res) => {
      if (cancelled) return;
      if (useCoverBackdrop && !res.usedCoverBackdrop) {
        setCoverAvailable(false);
        setUseCoverBackdrop(false);
        return;
      }
      renderedSignatureRef.current = cardSignature;
      if (!cached) {
        prewarmTimer = window.setTimeout(() => {
          if (cancelled || latestSignatureRef.current !== cardSignature) return;
          void ensurePublishedForCurrentCard(
            activePayload,
            renderOptions,
            cardSignature,
          ).catch(() => {
            // Silent background failure; manual click will retry with visible error
          });
        }, 350);
      }
    });
    return () => {
      cancelled = true;
      if (prewarmTimer !== null) {
        window.clearTimeout(prewarmTimer);
      }
    };
  }, [isOpen, activePayload, renderOptions, useCoverBackdrop, cardSignature]);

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
        showTransientStatus("Quote image copied to clipboard.");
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

  const isBusy =
    isExporting ||
    isPublishingFacebook ||
    isPublishingIMessage ||
    isSystemSharing;

  const handlePrewarmFacebookLink = () => {
    if (readyPublished || !activePayload || !cardSignature) return;
    void ensurePublishedForCurrentCard(
      activePayload,
      renderOptions,
      cardSignature,
    ).catch(() => {
      // Ignore hover prewarm failures; click handler reports errors
    });
  };

  const handleShareToFacebookFallback = async () => {
    if (isBusy) return;
    setIsPublishingFacebook(true);
    setCopiedShareLink(false);
    showTransientStatus("Publishing highlight card link for Facebook preview…");
    try {
      const published = await ensurePublishedForCurrentCard(
        activePayload,
        renderOptions,
        cardSignature,
      );
      setPublishedShareAction({
        kind: "facebook",
        href: published.facebookShareUrl,
        shareUrl: published.shareUrl,
      });
      setNeedsFacebookContinue(true);
      showTransientStatus(
        "Card ready — click Continue to Facebook to open the post composer.",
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

  const handleShareToIMessage = async () => {
    if (isBusy) return;
    setIsPublishingIMessage(true);
    setCopiedShareLink(false);
    const exportOpts: QuoteCardRenderOptions = {
      ...renderOptions,
      platformId: "facebook",
    };
    showTransientStatus("Preparing quote card for iMessage…");
    try {
      const blobPromise = exportQuoteCardPngBlob(activePayload, exportOpts);
      // Kick off Safari-safe clipboard write synchronously inside the click gesture
      const clipboardPromise = copyQuoteCardImageToClipboard(
        activePayload,
        exportOpts,
        blobPromise,
      );
      const [published, copiedPng] = await Promise.all([
        publishQuoteCardShareLink(activePayload, exportOpts, blobPromise),
        clipboardPromise,
      ]);
      // Standalone URL renders as a full rich image card preview in iMessage
      const smsUrl = buildIMessageShareUrl(published.shareUrl);
      setPublishedShareAction({
        kind: "imessage",
        href: smsUrl,
        shareUrl: published.shareUrl,
      });
      openSmsShareUrl(smsUrl);
      showTransientStatus(
        copiedPng
          ? "Opened Messages with a rich card preview link — the quote PNG is also copied to your clipboard if you want to paste the raw image directly."
          : "Opened Messages with a rich card preview link — use System Share → Messages to attach the raw PNG directly.",
      );
    } catch (err) {
      showTransientStatus(
        err instanceof Error
          ? err.message
          : "Could not prepare quote card for iMessage.",
      );
    } finally {
      setIsPublishingIMessage(false);
    }
  };

  const handleSystemShare = async () => {
    if (isBusy) return;
    setIsSystemSharing(true);
    setCopiedShareLink(false);
    try {
      if (canNativeShareImageFiles()) {
        const result = await nativeShareQuoteImage(activePayload, renderOptions);
        if (result === "shared") {
          showTransientStatus("Shared quote card via system share sheet.");
          return;
        }
        if (result === "aborted") {
          showTransientStatus("Share cancelled.");
          return;
        }
      }

      if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
        showTransientStatus("Preparing quote card link for system share…");
        const published = await publishQuoteCardShareLink(
          activePayload,
          renderOptions,
        );
        try {
          await navigator.share({
            title: activePayload.bookTitle,
            text: buildShareCaption(activePayload, showCharacter),
            url: published.shareUrl,
          });
          showTransientStatus("Shared quote card link via system share sheet.");
          return;
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") {
            showTransientStatus("Share cancelled.");
            return;
          }
        }
      }

      const copied = await copyQuoteCardImageToClipboard(
        activePayload,
        renderOptions,
      );
      if (copied) {
        setCopiedImage(true);
        showTransientStatus(
          "System share sheet isn’t supported in this browser — quote image copied to clipboard instead.",
        );
        window.setTimeout(() => setCopiedImage(false), 2200);
      } else {
        await downloadQuoteCardPng(activePayload, renderOptions);
        showTransientStatus(
          "System share sheet isn’t supported in this browser — saved PNG instead.",
        );
      }
    } catch (err) {
      showTransientStatus(
        err instanceof Error ? err.message : "Could not open system share sheet.",
      );
    } finally {
      setIsSystemSharing(false);
    }
  };

  const surfaceClass = isDarkMode
    ? "bg-[#15120f] border-[#2e271f] text-[#f3ede3]"
    : "bg-[#dcc7a5] border-[#a08258] text-[#1e1a16]";
  const hairlineBorder = isDarkMode ? "border-[#2a231c]" : "border-[#e6dfd2]";
  const subtleText = isDarkMode ? "text-[#a69884]" : "text-[#6f6253]";
  const labelText = isDarkMode ? "text-[#9a8b77]" : "text-[#7a6c5b]";

  const modalContent = (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.16 }}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
      data-anchored-dropdown-ignore="true"
      className={cn(
        "fixed inset-0 z-[320] flex items-center justify-center bg-black/75 backdrop-blur-sm modal-safe-backdrop",
        isMaximized ? "modal-maximized-backdrop p-0" : "p-3 sm:p-5",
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
            ? "modal-maximized-panel w-full h-full max-w-none max-h-none rounded-none"
            : "w-full max-w-[900px] max-h-[90vh] rounded-md",
        )}
      >
        {/* Header */}
        <div
          className={cn(
            "flex items-center justify-between gap-3 px-3.5 sm:px-4 py-2.5 border-b shrink-0",
            hairlineBorder,
          )}
        >
          <div className="min-w-0">
            <h2 className="font-serif text-base sm:text-xl font-medium tracking-tight leading-tight truncate">
              Share Quote Card
            </h2>
            <p className={cn("text-[11px] mt-0.5 truncate", subtleText)}>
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
            <ModalCloseButton
              onClick={onClose}
              isDarkMode={isDarkMode}
              ariaLabel="Close quote share dialog"
            />
          </div>
        </div>

        {/* Body: Live Preview Stage + Editorial Controls */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden">
          {/* Left: Gallery Preview Stage */}
          <div
            className={cn(
              "lg:flex-1 flex flex-col items-center justify-center p-3.5 sm:p-5 lg:min-h-0 relative",
              isDarkMode ? "bg-[#0e0c0a]" : "bg-[#efeae0]",
            )}
          >
            <div
              className={cn(
                "w-full flex items-center justify-center",
                isMaximized && "flex-1 min-h-0",
              )}
            >
              <canvas
                ref={canvasRef}
                aria-label={`Preview of ${activePreset.label} quote image`}
                className={cn(
                  "max-w-full w-auto h-auto object-contain shadow-[0_14px_38px_rgba(0,0,0,0.28)]",
                  isMaximized
                    ? "max-h-[calc(100vh-140px)]"
                    : "max-h-[38vh] lg:max-h-[calc(90vh-140px)]",
                )}
              />
            </div>

            <div
              className={cn(
                "mt-2.5 flex items-center gap-2 text-[10.5px] tracking-[0.14em] uppercase tabular-nums shrink-0",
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
              "w-full lg:w-[320px] xl:w-[336px] shrink-0 border-t lg:border-t-0 lg:border-l flex flex-col lg:overflow-y-auto",
              hairlineBorder,
            )}
          >
            <div className={cn("p-3.5 sm:p-4 space-y-3.5", isMaximized && "flex-1")}>
              {/* 1. Paper & Palette */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span
                    className={cn(
                      "text-[10.5px] font-medium uppercase tracking-[0.16em]",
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

                <div className="flex items-center gap-1.5 flex-wrap">
                  {activePayload.coverImage && coverAvailable && (
                    <button
                      type="button"
                      onClick={() => setUseCoverBackdrop((prev) => !prev)}
                      title="Use book cover backdrop"
                      className={cn(
                        "h-7 px-2.5 text-[11px] font-medium border inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap",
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
                          "relative h-7 w-7 rounded-full border transition-transform cursor-pointer flex items-center justify-center",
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
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: theme.swatchAccent }}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. Typography & Details */}
              <div className={cn("pt-3 border-t space-y-2.5", hairlineBorder)}>
                <span
                  className={cn(
                    "block text-[10.5px] font-medium uppercase tracking-[0.16em]",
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
                  <div className="flex items-center gap-4 flex-wrap">
                    {hasNamedCharacter && (
                      <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer select-none">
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
                      <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer select-none">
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
              </div>
            </div>

            {/* Footer: Share Actions + Download / Copy */}
            <div
              className={cn(
                "p-3.5 sm:p-4 border-t space-y-2 shrink-0",
                hairlineBorder,
                isDarkMode ? "bg-[#120f0c]" : "bg-[#cbb38e]",
              )}
            >
              {/* Primary Facebook Share Action: direct native <a> when pre-published so browsers/iframes never block it as a popup */}
              {readyPublished && !isBusy ? (
                <a
                  href={readyPublished.facebookShareUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => {
                    setCopiedShareLink(false);
                    setNeedsFacebookContinue(false);
                    setPublishedShareAction({
                      kind: "facebook",
                      href: readyPublished.facebookShareUrl,
                      shareUrl: readyPublished.shareUrl,
                    });
                    showTransientStatus(
                      "Opened Facebook post composer with card preview.",
                    );
                  }}
                  className={cn(
                    "w-full h-9 px-4 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap",
                    "bg-[#1877F2] text-white hover:bg-[#1465d0]",
                  )}
                  title="Open Facebook post composer with your 1200×630 quote card"
                >
                  <FacebookBrandIcon className="w-4 h-4 text-white shrink-0" />
                  <span>
                    {needsFacebookContinue
                      ? "Continue to Facebook"
                      : "Share to Facebook"}
                  </span>
                  <ExternalLink className="w-3 h-3 opacity-80 shrink-0" />
                </a>
              ) : (
                <button
                  type="button"
                  disabled={isBusy}
                  onPointerEnter={handlePrewarmFacebookLink}
                  onFocus={handlePrewarmFacebookLink}
                  onClick={() => void handleShareToFacebookFallback()}
                  className={cn(
                    "w-full h-9 px-4 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60",
                    "bg-[#1877F2] text-white hover:bg-[#1465d0]",
                  )}
                  title="Publish 1200×630 quote card and open Facebook post composer"
                >
                  {isPublishingFacebook ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <FacebookBrandIcon className="w-4 h-4 text-white shrink-0" />
                  )}
                  <span>
                    {isPublishingFacebook
                      ? "Preparing Facebook Post…"
                      : "Share to Facebook"}
                  </span>
                  {!isPublishingFacebook && (
                    <ExternalLink className="w-3 h-3 opacity-80 shrink-0" />
                  )}
                </button>
              )}

              {/* System Share & (Apple-only) iMessage */}
              <div
                className={cn(
                  "grid gap-2",
                  !isIPhone && showIMessageOption ? "grid-cols-2" : "grid-cols-1",
                )}
              >
                {!isIPhone && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleSystemShare()}
                    className={cn(
                      "h-8 px-3 text-xs font-medium border inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60",
                      isDarkMode
                        ? "border-[#382f25] bg-[#1a1612] text-[#ece3d5] hover:border-[#c9a46b] hover:text-white"
                        : "border-[#9b7d53] bg-[#decaa9] text-[#2b241d] hover:border-[#1e1a16]",
                    )}
                    title="Share quote card via your device’s native share sheet"
                  >
                    {isSystemSharing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    ) : (
                      <Share className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{isSystemSharing ? "Opening…" : "System Share"}</span>
                  </button>
                )}

                {showIMessageOption && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      void (isIPhone ? handleSystemShare() : handleShareToIMessage())
                    }
                    className={cn(
                      "h-8 px-3 text-xs font-medium border inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60",
                      isDarkMode
                        ? "border-[#382f25] bg-[#1a1612] text-[#ece3d5] hover:border-[#34C759] hover:text-white"
                        : "border-[#9b7d53] bg-[#decaa9] text-[#2b241d] hover:border-[#1f9d42]",
                    )}
                    title={
                      isIPhone
                        ? "Share quote card via iPhone share sheet"
                        : "Publish quote card preview link and open iMessage"
                    }
                  >
                    {(isIPhone ? isSystemSharing : isPublishingIMessage) ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    ) : (
                      <MessageCircle
                        className={cn(
                          "w-3.5 h-3.5 shrink-0",
                          isDarkMode ? "text-[#34C759]" : "text-[#1f9d42]",
                        )}
                      />
                    )}
                    <span>
                      {isIPhone
                        ? isSystemSharing
                          ? "Opening…"
                          : "iMessage"
                        : isPublishingIMessage
                          ? "Preparing…"
                          : "iMessage"}
                    </span>
                  </button>
                )}
              </div>

              {/* Direct Image Utility Actions */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void handleDownloadPng()}
                  disabled={isBusy}
                  className={cn(
                    "h-8 px-3 text-xs font-medium border inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60",
                    isDarkMode
                      ? "border-[#382f25] bg-[#1a1612] text-[#ece3d5] hover:border-[#62523f] hover:text-white"
                      : "border-[#9b7d53] bg-[#decaa9] text-[#2b241d] hover:border-[#1e1a16]",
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
                  disabled={isBusy}
                  className={cn(
                    "h-8 px-3 text-xs font-medium border inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap disabled:opacity-60",
                    isDarkMode
                      ? "border-[#382f25] bg-[#1a1612] text-[#ece3d5] hover:border-[#62523f] hover:text-white"
                      : "border-[#9b7d53] bg-[#decaa9] text-[#2b241d] hover:border-[#1e1a16]",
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
                  {publishedShareAction && (
                    <div className="flex items-center flex-wrap gap-2 pl-5">
                      <a
                        href={publishedShareAction.href}
                        target={publishedShareAction.kind === "facebook" ? "_blank" : undefined}
                        rel={publishedShareAction.kind === "facebook" ? "noopener noreferrer" : undefined}
                        className="underline underline-offset-2 font-medium inline-flex items-center gap-1 hover:opacity-80"
                      >
                        <span>
                          {publishedShareAction.kind === "facebook"
                            ? "Open Facebook Post"
                            : "Open Messages"}
                        </span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard
                            ?.writeText(publishedShareAction.shareUrl)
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

  if (typeof document !== "undefined") {
    return createPortal(modalContent, document.body);
  }
  return modalContent;
}
