import React from "react";
import { cn } from "@/lib/utils";
import paperTextureImg from "../assets/images/stage_texture_paper_1795995624238.jpg";
import canvasTextureImg from "../assets/images/stage_texture_canvas_1795995606168.jpg";
import parchmentTextureImg from "../assets/images/stage_texture_parchment_fullbleed_1795995625733.jpg";

export type StageTextureType = "none" | "paper" | "canvas" | "parchment";

export interface StageTextureOption {
  id: StageTextureType;
  label: string;
  description: string;
  defaultIntensity: number;
}

export const STAGE_TEXTURE_STORAGE_KEY = "visualStageTexture";
export const STAGE_TEXTURE_INTENSITY_STORAGE_KEY = "visualStageTextureIntensity";
export const DEFAULT_STAGE_TEXTURE: StageTextureType = "none";
export const DEFAULT_STAGE_TEXTURE_INTENSITY = 0.85;
export const MIN_STAGE_TEXTURE_INTENSITY = 0.2;
export const MAX_STAGE_TEXTURE_INTENSITY = 1.0;

export const STAGE_TEXTURE_IMAGES: Record<
  Exclude<StageTextureType, "none">,
  string
> = {
  paper: paperTextureImg,
  canvas: canvasTextureImg,
  parchment: parchmentTextureImg,
};

export const STAGE_TEXTURE_OPTIONS: StageTextureOption[] = [
  {
    id: "none",
    label: "None",
    description: "Clean neutral backdrop",
    defaultIntensity: 0,
  },
  {
    id: "paper",
    label: "Fine Paper",
    description: "Handmade cotton rag fibers",
    defaultIntensity: 0.85,
  },
  {
    id: "canvas",
    label: "Woven Canvas",
    description: "Stretched Belgian linen weave",
    defaultIntensity: 0.85,
  },
  {
    id: "parchment",
    label: "Aged Parchment",
    description: "Antique Renaissance vellum",
    defaultIntensity: 0.88,
  },
];

export function isValidStageTexture(value: unknown): value is StageTextureType {
  return (
    value === "none" ||
    value === "paper" ||
    value === "canvas" ||
    value === "parchment"
  );
}

export function clampStageTextureIntensity(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_STAGE_TEXTURE_INTENSITY;
  return Math.min(
    MAX_STAGE_TEXTURE_INTENSITY,
    Math.max(MIN_STAGE_TEXTURE_INTENSITY, Math.round(value * 100) / 100),
  );
}

export function loadStoredStageTexture(): StageTextureType {
  try {
    const raw = localStorage.getItem(STAGE_TEXTURE_STORAGE_KEY);
    if (isValidStageTexture(raw)) return raw;
  } catch {
    // Ignore storage read issues in restricted contexts
  }
  return DEFAULT_STAGE_TEXTURE;
}

export function saveStoredStageTexture(texture: StageTextureType): void {
  try {
    localStorage.setItem(STAGE_TEXTURE_STORAGE_KEY, texture);
  } catch {
    // Ignore storage write issues
  }
}

export function loadStoredStageTextureIntensity(): number {
  try {
    const raw = localStorage.getItem(STAGE_TEXTURE_INTENSITY_STORAGE_KEY);
    if (raw !== null) {
      const parsed = parseFloat(raw);
      if (Number.isFinite(parsed)) {
        return clampStageTextureIntensity(parsed);
      }
    }
  } catch {
    // Ignore storage read issues
  }
  return DEFAULT_STAGE_TEXTURE_INTENSITY;
}

export function saveStoredStageTextureIntensity(intensity: number): void {
  try {
    localStorage.setItem(
      STAGE_TEXTURE_INTENSITY_STORAGE_KEY,
      String(clampStageTextureIntensity(intensity)),
    );
  } catch {
    // Ignore storage write issues
  }
}

interface StageTextureOverlayProps {
  texture: StageTextureType;
  intensity?: number;
  isDarkMode?: boolean;
  variant?: "stage" | "backdrop" | "swatch";
  className?: string;
}

export const StageTextureOverlay: React.FC<StageTextureOverlayProps> = ({
  texture,
  intensity = DEFAULT_STAGE_TEXTURE_INTENSITY,
  isDarkMode = true,
  variant = "stage",
  className,
}) => {
  if (texture === "none" || intensity <= 0) {
    return null;
  }

  const level = clampStageTextureIntensity(intensity);
  const imageSrc = STAGE_TEXTURE_IMAGES[texture];

  const getImageFilter = () => {
    if (variant === "swatch") {
      return "brightness(0.98) contrast(1.04)";
    }
    if (variant === "backdrop") {
      return isDarkMode
        ? "brightness(0.32) contrast(1.1) saturate(0.9)"
        : "brightness(1.03) contrast(0.96) saturate(0.92)";
    }
    // Full-screen Visual Reader Stage backdrop behind scene artwork
    return isDarkMode
      ? "brightness(0.68) contrast(1.06) saturate(0.95)"
      : "brightness(0.98) contrast(1.02)";
  };

  return (
    <div
      aria-hidden="true"
      data-stage-texture={texture}
      className={cn(
        "absolute inset-0 pointer-events-none select-none overflow-hidden transition-opacity duration-300",
        className,
      )}
    >
      <img
        src={imageSrc}
        alt=""
        referrerPolicy="no-referrer"
        className="w-full h-full object-cover object-center transition-[opacity,filter] duration-300"
        style={{
          opacity: variant === "swatch" ? Math.max(0.75, level) : level,
          filter: getImageFilter(),
        }}
      />
      {/* Gentle gallery edge vignette for depth without muddying material grain */}
      {variant !== "swatch" && (
        <div
          className="absolute inset-0"
          style={{
            background: isDarkMode
              ? "radial-gradient(ellipse at 50% 45%, transparent 48%, rgba(12, 9, 6, 0.36) 100%)"
              : "radial-gradient(ellipse at 50% 45%, transparent 56%, rgba(56, 40, 20, 0.14) 100%)",
          }}
        />
      )}
    </div>
  );
};
