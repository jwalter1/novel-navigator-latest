import { afterAll, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { Background, ThinkingLevel } from "@google/genai";
import {
  analyzeChapterBackgroundTransitions,
  buildFallbackTransitionDecisions,
  craftPlotFocusedBeatPrompt,
  type StoryPageInput,
} from "../server/backgroundTransitionDirector.ts";
import {
  buildGeminiImageContentParts,
  generateGeminiImageSingleAttempt,
  NANO_BANANA_3_IMAGE_MODEL,
} from "../server/geminiImageHelper.ts";
import {
  assignSemanticLayerMetadata,
  compositeLayerImages,
  decomposeImageIntoLayersWithNanoBanana3,
  editSingleLayerWithNanoBanana3,
  extractAllGeminiImageParts,
  generateProgressiveBaseLayerWithNanoBanana3,
  reviewCompositeWithGeminiDirector,
} from "../server/nanoBananaLayersHelper.ts";
import {
  buildResponsesMultimodalInput,
  mapAspectRatioToOpenAiSize,
  sanitizePreviousResponseId,
} from "../server/externalImageProviders.ts";
import {
  STAGE_IMAGE_MODEL_PRESETS,
  analyzeNovelBackgroundStoryboard,
  applyCraftedBeatPromptToPlan,
  buildBeatReferenceImages,
  buildCharacterSpriteIndex,
  buildRunDiagnosticsReport,
  buildStyleGuideAssetCatalog,
  classifyHarnessApiError,
  compileDecisionsIntoBeats,
  convertReuseBeatToFresh,
  executeBackgroundStoryboardPlan,
  getMissingOrFailedBeatIds,
  matchCharacterSpritesForBeat,
  mergeBeatWithPrevious,
  resolveNovelCoverStyleAnchor,
  rewindAndRegenerateStoryboardPlan,
  summarizeStoryboardPlan,
  toggleBeatVisualKindInPlan,
  type BackgroundBeatPlan,
  type BackgroundStoryboardPlan,
  type BeatExecutionProgress,
  type StoryboardRunCheckpoint,
  type StoryPageDescriptor,
  type StyleAnchorRefInfo,
} from "../src/lib/backgroundHarness.ts";

function makePageInput(overrides: Partial<StoryPageInput> & { index: number }): StoryPageInput {
  return {
    chapterIndex: 0,
    sceneIndex: 0,
    pageIndex: overrides.index,
    sceneId: "ch1-s0",
    sceneTitle: "The Bridge Inn",
    backgroundDescription: "Warm lamplit wooden village inn taproom",
    text: "They sat quietly by the stove discussing the snow outside.",
    ...overrides,
  };
}

function makeDescriptor(index: number, sceneIndex = 0): StoryPageDescriptor {
  return {
    index,
    chapterIndex: 0,
    sceneIndex,
    pageIndex: index,
    sceneId: `ch1-s${sceneIndex}`,
    sceneTitle: "The Bridge Inn",
    chapterTitle: "Chapter 1",
    pageKey: `the-castle-c1-s${sceneIndex}-${index}`,
    label: `Ch 1 Sc ${sceneIndex} Pg ${index}`,
    text: "Narrative text",
    textPreview: "Narrative text",
    isIntroScene: false,
  };
}

describe("Story-aware background & action scene harness", () => {
  let sharedFetchSpy: ReturnType<typeof vi.spyOn> | null = null;
  const setMockFetch = (impl: (input: any, init?: any) => Promise<Response>) => {
    if (!sharedFetchSpy) {
      sharedFetchSpy = vi.spyOn(globalThis, "fetch");
    }
    sharedFetchSpy.mockImplementation(impl as any);
    return sharedFetchSpy;
  };

  afterAll(() => {
    sharedFetchSpy?.mockRestore();
    sharedFetchSpy = null;
  });

  it("analyzes setting holds, Stage View action scene illustrations, and returning-location reuses", async () => {
    const pages: StoryPageInput[] = [
      makePageInput({ index: 0, text: "He pushed open the heavy timber door and entered the warm lamplit taproom." }),
      makePageInput({ index: 1, text: "The landlord poured ale and spoke softly about the road to Paris." }),
      makePageInput({ index: 2, text: "Suddenly chairs overturned as two rivals drew blades and clashed beneath the swinging lantern!" }),
      makePageInput({ index: 3, text: "Steel rang against steel as mugs shattered across the floorboards." }),
      makePageInput({ index: 4, text: "Order was restored and the patrons returned quietly to their tables in the taproom." }),
    ];

    const mockGenerateContent = vi.fn().mockResolvedValue({
      text: JSON.stringify({
        pages: [
          {
            index: 0,
            decision: "new",
            changeType: "opening",
            visualKind: "environment",
            settingKey: "bridge_inn_taproom_evening",
            locationName: "Bridge Inn Taproom",
            indoorOutdoor: "indoor",
            timeOfDay: "lamplit evening",
            plotPoint: "The traveler pushes into the snow-rimmed taproom and hears whispers of the road to Paris.",
            focalVisuals: "Snow-dusted timber door ajar, glowing oil lantern, steaming pewter tankard on oak counter",
            reason: "Establishes the warm timber taproom interior.",
            visualPrompt:
              "Empty warm lamplit wooden village inn taproom with low oak beams, iron stove, snow-dusted entry door ajar, and frosted windows, rich painterly realism, no foreground characters, no text.",
          },
          {
            index: 1,
            decision: "hold",
            changeType: "hold",
            visualKind: "environment",
            settingKey: "bridge_inn_taproom_evening",
            locationName: "Bridge Inn Taproom",
            indoorOutdoor: "indoor",
            timeOfDay: "lamplit evening",
            plotPoint: "The landlord pours ale and speaks softly about the road to Paris.",
            focalVisuals: "",
            reason: "Ongoing conversation in the same taproom (Paris is only mentioned).",
            visualPrompt: "",
          },
          {
            index: 2,
            decision: "new",
            changeType: "action_shift",
            visualKind: "action_illustration",
            settingKey: "taproom_duel_action",
            locationName: "Taproom Duel",
            indoorOutdoor: "indoor",
            timeOfDay: "lamplit evening",
            plotPoint: "Two rivals overturn chairs and clash blades beneath the swinging lantern as mugs shatter.",
            focalVisuals: "Locked steel blades sparking, flying pewter mugs, overturned oak chairs, wildly swinging brass lantern",
            reason: "Sudden sword fight erupts with overturned chairs and swinging lantern.",
            visualPrompt:
              "Dynamic widescreen Stage View action illustration of two cloaked rivals clashing steel blades amid overturned wooden chairs beneath a wildly swinging brass lantern in a dim timber taproom, dramatic motion and sparks, painterly realism, no text.",
          },
          {
            index: 3,
            decision: "hold",
            changeType: "hold",
            visualKind: "action_illustration",
            settingKey: "taproom_duel_action",
            locationName: "Taproom Duel",
            indoorOutdoor: "indoor",
            timeOfDay: "lamplit evening",
            plotPoint: "Steel rings against steel while mugs shatter across the floorboards.",
            focalVisuals: "",
            reason: "Duel continues in the same kinetic moment.",
            visualPrompt: "",
          },
          {
            index: 4,
            decision: "reuse",
            changeType: "return_to_location",
            visualKind: "environment",
            settingKey: "bridge_inn_taproom_evening",
            reuseSettingKey: "bridge_inn_taproom_evening",
            locationName: "Bridge Inn Taproom",
            indoorOutdoor: "indoor",
            timeOfDay: "lamplit evening",
            plotPoint: "Order is restored and the patrons return quietly to their taproom tables.",
            focalVisuals: "",
            reason: "Action ends and calm returns to the taproom.",
            visualPrompt: "",
          },
        ],
      }),
    });

    const result = await analyzeChapterBackgroundTransitions({
      gAI: { models: { generateContent: mockGenerateContent } } as any,
      novelTitle: "The Castle",
      author: "Franz Kafka",
      chapterTitle: "Chapter 1",
      stylePrompt: "Moody Eastern European oil painting",
      pacing: "balanced",
      allowLocationReuse: true,
      illustrateActionScenes: true,
      characterVisualGuides: [
        {
          id: "k",
          name: "The Land Surveyor",
          description: "Lean man in a worn dark wool overcoat and winter boots.",
        },
      ],
      pages,
      withGeminiRetry: (op) => op(),
    });

    expect(result.usedFallbackHeuristic).toBe(false);
    expect(result.decisions).toHaveLength(5);
    expect(result.decisions[0]).toMatchObject({
      decision: "new",
      visualKind: "environment",
      settingKey: "bridge_inn_taproom_evening",
    });
    expect(result.decisions[1].decision).toBe("hold");
    expect(result.decisions[2]).toMatchObject({
      decision: "new",
      changeType: "action_shift",
      visualKind: "action_illustration",
    });
    expect(result.decisions[3]).toMatchObject({
      decision: "hold",
      visualKind: "action_illustration",
    });
    expect(result.decisions[4]).toMatchObject({
      decision: "reuse",
      reuseSettingKey: "bridge_inn_taproom_evening",
      visualKind: "environment",
    });

    // Character guides were sent to help illustrate the action scene, and gemini-4-hydrogen omits deprecated temperature
    const callArg = mockGenerateContent.mock.calls[0][0];
    const promptSent = String(callArg.contents);
    expect(promptSent).toContain("CHARACTER VISUAL GUIDES");
    expect(promptSent).toContain("worn dark wool overcoat");
    expect(callArg.config?.temperature).toBeUndefined();

    // Compile decisions into client storyboard beats
    const descriptors = pages.map((p) => makeDescriptor(p.index));
    const beats = compileDecisionsIntoBeats(descriptors, result.decisions);
    expect(beats).toHaveLength(3);
    expect(beats[0].coveredPages.map((p) => p.index)).toEqual([0, 1]);
    expect(beats[0].visualKind).toBe("environment");
    expect(beats[0].plotPoint).toContain("snow-rimmed taproom");
    expect(beats[0].focalVisuals).toContain("glowing oil lantern");
    expect(beats[1].coveredPages.map((p) => p.index)).toEqual([2, 3]);
    expect(beats[1].visualKind).toBe("action_illustration");
    expect(beats[1].plotPoint).toContain("clash blades");
    expect(beats[2].decision).toBe("reuse");
    expect(beats[2].reuseSourceBeatId).toBe(beats[0].id);
    expect(beats[2].coveredPages.map((p) => p.index)).toEqual([4]);

    const plan: BackgroundStoryboardPlan = {
      novelId: "the-castle",
      assetFilter: "abridged",
      chapterFilter: "1",
      pacing: "balanced",
      allowLocationReuse: true,
      illustrateActionScenes: true,
      totalPages: 5,
      beats,
      usedFallbackHeuristic: false,
      analyzedAt: new Date().toISOString(),
    };

    const stats = summarizeStoryboardPlan(plan, false);
    expect(stats.imagesToGenerate).toBe(2); // 1 environment + 1 action illustration (3rd beat reuses 1st!)
    expect(stats.actionIllustrationBeats).toBe(1);
    expect(stats.returningLocationReuses).toBe(1);
    expect(stats.heldPagesCount).toBe(2);
    expect(stats.savingsPct).toBe(60);

    // Promote reuse beat to fresh generation
    const promoted = convertReuseBeatToFresh(plan, beats[2].id);
    expect(promoted.beats[2].decision).toBe("new");
    expect(promoted.beats[2].reuseSourceBeatId).toBeUndefined();

    // Toggle environment beat to action illustration
    const toggled = toggleBeatVisualKindInPlan(plan, beats[0].id);
    expect(toggled.beats[0].visualKind).toBe("action_illustration");
    expect(toggled.beats[0].visualPrompt).toMatch(/Stage View action scene illustration/i);

    // Merge beat 1 into beat 0 -> pages 0..3 held together
    const merged = mergeBeatWithPrevious(plan, beats[1].id);
    expect(merged.beats).toHaveLength(2);
    expect(merged.beats[0].coveredPages.map((p) => p.index)).toEqual([0, 1, 2, 3]);
  });

  it("forces environment-only mode when illustrateActionScenes is false", async () => {
    const pages = [
      makePageInput({ index: 0, text: "A sudden fire erupted across the barn roof!" }),
    ];
    const mockGenerateContent = vi.fn().mockResolvedValue({
      text: JSON.stringify({
        pages: [
          {
            index: 0,
            decision: "new",
            changeType: "action_shift",
            visualKind: "action_illustration",
            settingKey: "barn_fire",
            locationName: "Burning Barn",
            indoorOutdoor: "outdoor",
            timeOfDay: "night",
            reason: "Fire breaks out.",
            visualPrompt: "Burning wooden barn under night sky.",
          },
        ],
      }),
    });

    const result = await analyzeChapterBackgroundTransitions({
      gAI: { models: { generateContent: mockGenerateContent } } as any,
      novelTitle: "Animal Farm",
      pages,
      illustrateActionScenes: false,
      withGeminiRetry: (op) => op(),
    });

    expect(result.decisions[0].visualKind).toBe("environment");
  });

  it("uses deterministic fallback heuristic cleanly when Gemini fails, detecting action shifts", () => {
    const pages: StoryPageInput[] = [
      makePageInput({ index: 0, text: "They gathered in the quiet hall." }),
      makePageInput({ index: 1, text: "He spoke calmly for a few minutes." }),
      makePageInput({ index: 2, text: "Everyone listened closely." }),
      makePageInput({ index: 3, text: "Suddenly flames erupted from the rafters and the roof collapsed!" }),
    ];

    const fallback = buildFallbackTransitionDecisions(
      pages,
      "Oil painting",
      null,
      [],
      "balanced",
      true,
    );

    expect(fallback.usedFallbackHeuristic).toBe(true);
    expect(fallback.decisions[0]).toMatchObject({ decision: "new", changeType: "opening" });
    expect(fallback.decisions[0].plotPoint).toBeTruthy();
    expect(fallback.decisions[1].decision).toBe("hold");
    expect(fallback.decisions[2].decision).toBe("hold");
    expect(fallback.decisions[3]).toMatchObject({
      decision: "new",
      changeType: "action_shift",
      visualKind: "action_illustration",
    });
    expect(fallback.decisions[3].plotPoint).toContain("flames erupted");
  });

  it("crafts custom plot-focused beat prompts from covered pages and applies them to storyboard plans", async () => {
    const mockGenerateContent = vi.fn().mockResolvedValue({
      text: JSON.stringify({
        plotPoint:
          "K. opens the sealed Castle dispatch on the tavern table while the messenger watches from the threshold.",
        focalVisuals:
          "Broken red wax seal on parchment, oil lamp casting amber rim light, frost-rimmed window behind open doorway",
        visualPrompt:
          "A freshly unsealed official parchment letter with a cracked crimson wax seal spread across a scarred oak tavern table beneath an amber oil lamp, framed in the upper-middle widescreen composition while frost-coated doorway timbers open onto blue winter snow outside; moody Eastern European oil painting, painterly brushwork, calmer dark floorboards along the lower edge for dialogue, no foreground characters, no text, no watermarks.",
      }),
    });

    const crafted = await craftPlotFocusedBeatPrompt({
      gAI: { models: { generateContent: mockGenerateContent } } as any,
      novelTitle: "The Castle",
      author: "Franz Kafka",
      chapterTitle: "Chapter 2",
      stylePrompt: "Moody Eastern European oil painting",
      locationName: "Bridge Inn Taproom",
      indoorOutdoor: "indoor",
      timeOfDay: "winter dusk",
      visualKind: "environment",
      customDirection: "Emphasize the broken wax seal on the official letter",
      precedingSummary: "Barnabas arrived out of the snowstorm carrying a sealed letter.",
      characterVisualGuides: [
        {
          id: "k",
          name: "K.",
          description: "Lean man in a dark wool overcoat.",
        },
      ],
      coveredPages: [
        {
          label: "Ch 2 Sc 1 Pg 0",
          sceneTitle: "The Letter from Klamm",
          text: "K. broke the red wax seal with trembling fingers and spread the official parchment under the lamp.",
        },
        {
          label: "Ch 2 Sc 1 Pg 1",
          sceneTitle: "The Letter from Klamm",
          text: "Snow drifted through the half-open doorway as the ink-stained summons caught the yellow flame.",
        },
      ],
      withGeminiRetry: (op) => op(),
    });

    expect(crafted.plotPoint).toContain("sealed Castle dispatch");
    expect(crafted.focalVisuals).toContain("red wax seal");
    expect(crafted.visualPrompt).toContain("cracked crimson wax seal");

    const callArg = mockGenerateContent.mock.calls[0][0];
    expect(callArg.model).toBe("gemini-4-hydrogen");
    expect(callArg.config?.temperature).toBeUndefined();
    expect(String(callArg.contents)).toContain("Emphasize the broken wax seal");
    expect(String(callArg.contents)).toContain("broke the red wax seal");

    const basePlan: BackgroundStoryboardPlan = {
      novelId: "the-castle",
      assetFilter: "abridged",
      chapterFilter: "2",
      pacing: "balanced",
      allowLocationReuse: true,
      illustrateActionScenes: true,
      totalPages: 2,
      beats: [
        {
          id: "beat_reuse",
          anchorPage: makeDescriptor(0),
          coveredPages: [makeDescriptor(0), makeDescriptor(1)],
          decision: "reuse",
          changeType: "return_to_location",
          visualKind: "environment",
          settingKey: "bridge_inn_taproom",
          locationName: "Bridge Inn Taproom",
          indoorOutdoor: "indoor",
          timeOfDay: "winter dusk",
          reason: "Returned to taproom.",
          visualPrompt: "Generic inn room.",
          reuseSourceBeatId: "beat_earlier",
        },
      ],
      usedFallbackHeuristic: false,
      analyzedAt: new Date().toISOString(),
    };

    const updated = applyCraftedBeatPromptToPlan(basePlan, "beat_reuse", crafted);
    expect(updated.beats[0].decision).toBe("new");
    expect(updated.beats[0].reuseSourceBeatId).toBeUndefined();
    expect(updated.beats[0].plotPoint).toBe(crafted.plotPoint);
    expect(updated.beats[0].focalVisuals).toBe(crafted.focalVisuals);
    expect(updated.beats[0].visualPrompt).toBe(crafted.visualPrompt);
  });

  it("matches character sprites, builds grounded reference chains per model tier, and formats Gemini multimodal parts", async () => {
    const characters = {
      narrator: { name: "Narrator", description: "Storyteller" },
      k: { name: "K.", description: "Lean land surveyor in worn dark wool coat" },
      frieda: { name: "Frieda", description: "Small sharp-eyed barmaid in dark shawl" },
      klamm: { name: "Klamm", description: "Dignified official in heavy fur-lined coat" },
    } as any;

    const existingAssets = [
      { key: "novels/the-castle/sprites/k.jpg", url: "/api/s3/get?key=novels%2Fthe-castle%2Fsprites%2Fk.jpg" },
      { key: "novels/the-castle/sprites/frieda.jpg", url: "/api/s3/get?key=novels%2Fthe-castle%2Fsprites%2Ffrieda.jpg" },
      { key: "novels/the-castle/sprites/klamm_hist_123.jpg", url: "/api/s3/get?key=ignored" },
      { key: "novels/the-castle/cover.jpg", url: "/api/s3/get?key=novels%2Fthe-castle%2Fcover.jpg" },
    ];

    const spriteIndex = buildCharacterSpriteIndex(characters, existingAssets);
    expect(spriteIndex.map((s) => s.id)).toEqual(["k", "frieda"]);

    const coverAnchor = resolveNovelCoverStyleAnchor({
      novelId: "the-castle",
      novelTitle: "The Castle",
      existingAssets,
    });
    expect(coverAnchor?.s3Key).toBe("novels/the-castle/cover.jpg");

    const actionBeat: BackgroundBeatPlan = {
      id: "beat_action",
      anchorPage: {
        ...makeDescriptor(2),
        speaker: "Frieda",
        text: "Frieda pulled K. behind the taproom counter as Klamm's door rattled.",
      },
      coveredPages: [
        {
          ...makeDescriptor(2),
          speaker: "Frieda",
          text: "Frieda pulled K. behind the taproom counter as Klamm's door rattled.",
        },
      ],
      decision: "new",
      changeType: "action_shift",
      visualKind: "action_illustration",
      settingKey: "taproom_hide",
      locationName: "Herrenhof Taproom",
      indoorOutdoor: "indoor",
      timeOfDay: "night",
      plotPoint: "Frieda pulls K. behind the counter to hide.",
      reason: "Sudden tense hiding action.",
      visualPrompt: "Frieda and K. crouching behind the dark oak bar counter in a dim lamplit tavern.",
    };

    const emptyBackdropBeat: BackgroundBeatPlan = {
      ...actionBeat,
      id: "beat_env",
      visualKind: "environment",
      visualPrompt:
        "Empty lamplit tavern taproom with scarred oak counter, no foreground characters, painterly oil style.",
    };

    // Cloudflare preset returns zero reference images
    const cfRefs = buildBeatReferenceImages({
      beat: actionBeat,
      preset: STAGE_IMAGE_MODEL_PRESETS.cloudflare_flux,
      enableReferenceGrounding: true,
      styleAnchor: coverAnchor,
      continuityAnchor: { label: "Prev", s3Key: "novels/the-castle/pages/abridged/p0.jpg" },
      spriteIndex,
    });
    expect(cfRefs).toEqual([]);

    // Nano Banana 3 preset attaches Style Anchor + Continuity + matched Character Sprites
    const nb3Refs = buildBeatReferenceImages({
      beat: actionBeat,
      preset: STAGE_IMAGE_MODEL_PRESETS.gemini_nano_banana_3,
      enableReferenceGrounding: true,
      styleAnchor: coverAnchor,
      continuityAnchor: { label: "Village Road", s3Key: "novels/the-castle/pages/abridged/p0.jpg" },
      spriteIndex,
    });
    expect(nb3Refs.map((r) => `${r.role}:${r.label}`)).toEqual([
      "style:The Castle Cover Style",
      "continuity:Village Road",
      "character:Frieda",
      "character:K.",
    ]);

    // Explicitly empty environment backdrop still gets style/continuity, but omits character portraits
    const envRefs = buildBeatReferenceImages({
      beat: emptyBackdropBeat,
      preset: STAGE_IMAGE_MODEL_PRESETS.gemini_flash_image,
      enableReferenceGrounding: true,
      styleAnchor: coverAnchor,
      continuityAnchor: { label: "Village Road", s3Key: "novels/the-castle/pages/abridged/p0.jpg" },
      spriteIndex,
    });
    expect(envRefs.every((r) => r.role !== "character")).toBe(true);
    expect(envRefs.map((r) => r.role)).toEqual(["style", "continuity"]);

    // Verify multimodal content parts + Nano Banana 3 config
    const parts = buildGeminiImageContentParts(actionBeat.visualPrompt, [
      { role: "style", label: "Cover", base64: "AAAA", mimeType: "image/jpeg" },
      { role: "character", label: "Frieda", description: "Barmaid in dark shawl", base64: "BBBB", mimeType: "image/jpeg" },
    ]);
    expect(parts.filter((p) => p.inlineData)).toHaveLength(2);
    expect(parts[parts.length - 1].text).toContain("Frieda");

    const mockGenerateContent = vi.fn().mockResolvedValue({
      candidates: [
        {
          content: {
            parts: [{ inlineData: { data: "RESULT_B64", mimeType: "image/png" } }],
          },
        },
      ],
    });
    const out = await generateGeminiImageSingleAttempt({
      gAI: { models: { generateContent: mockGenerateContent } } as any,
      prompt: actionBeat.visualPrompt,
      aspectRatio: "16:9",
      imageSize: "1K",
      model: NANO_BANANA_3_IMAGE_MODEL,
      referenceImages: [
        { role: "character", label: "Frieda", base64: "BBBB", mimeType: "image/jpeg" },
      ],
    });
    expect(out.base64).toBe("RESULT_B64");
    const callArg = mockGenerateContent.mock.calls[0][0];
    expect(callArg.model).toBe("gemini-nano-banana-3");
    expect(callArg.config.imageConfig).toEqual({ aspectRatio: "16:9", imageSize: "1K" });
    expect(callArg.config.responseModalities).toBeUndefined();
    expect(matchCharacterSpritesForBeat(actionBeat, spriteIndex, 1)).toHaveLength(1);
  });

  it("supports Meta Muse multi-reference storyboard chaining and GPT Image 2.5 Flare conversational refinement helpers", () => {
    const coverAnchor = {
      label: "The Castle Cover Style",
      s3Key: "novels/the-castle/cover.jpg",
    };

    const spriteIndex = [
      { id: "k", name: "K.", description: "Land surveyor", s3Key: "novels/the-castle/sprites/k.jpg" },
      { id: "frieda", name: "Frieda", description: "Barmaid", s3Key: "novels/the-castle/sprites/frieda.jpg" },
      { id: "barnabas", name: "Barnabas", description: "Messenger", s3Key: "novels/the-castle/sprites/barnabas.jpg" },
      { id: "olga", name: "Olga", description: "Sister", s3Key: "novels/the-castle/sprites/olga.jpg" },
      { id: "amalia", name: "Amalia", description: "Silent sister", s3Key: "novels/the-castle/sprites/amalia.jpg" },
    ];

    const multiCharBeat: BackgroundBeatPlan = {
      id: "beat_family",
      anchorPage: {
        ...makeDescriptor(5),
        speaker: "Olga",
        text: "K. sat beside Frieda while Barnabas, Olga, and Amalia gathered around the candlelit table.",
      },
      coveredPages: [
        {
          ...makeDescriptor(5),
          speaker: "Olga",
          text: "K. sat beside Frieda while Barnabas, Olga, and Amalia gathered around the candlelit table.",
        },
      ],
      decision: "new",
      changeType: "action_shift",
      visualKind: "action_illustration",
      settingKey: "barnabas_cottage",
      locationName: "Barnabas Family Cottage",
      indoorOutdoor: "indoor",
      timeOfDay: "night",
      plotPoint: "K., Frieda, Barnabas, Olga, and Amalia confer by candlelight.",
      reason: "Ensemble dramatic gathering.",
      visualPrompt: "K., Frieda, Barnabas, Olga, and Amalia around a wooden cottage table lit by tallow candles.",
    };

    // Meta Muse Image supports style + up to 2 prior storyboard continuity frames + up to 5 character sprites (8 total)
    const metaRefs = buildBeatReferenceImages({
      beat: multiCharBeat,
      preset: STAGE_IMAGE_MODEL_PRESETS.meta_muse_image,
      enableReferenceGrounding: true,
      styleAnchor: coverAnchor,
      continuityAnchor: { label: "Snowy Lane", s3Key: "novels/the-castle/pages/abridged/p4.jpg" },
      extraContinuityAnchors: [
        { label: "Snowy Lane", s3Key: "novels/the-castle/pages/abridged/p4.jpg" }, // duplicate should be skipped
        { label: "Bridge Inn", s3Key: "novels/the-castle/pages/abridged/p1.jpg" },
        { label: "Older Frame", s3Key: "novels/the-castle/pages/abridged/p0.jpg" }, // exceeds maxContinuityRefs=2
      ],
      spriteIndex,
    });
    expect(metaRefs.filter((r) => r.role === "style")).toHaveLength(1);
    expect(metaRefs.filter((r) => r.role === "continuity").map((r) => r.label)).toEqual([
      "Snowy Lane",
      "Bridge Inn",
    ]);
    expect(metaRefs.filter((r) => r.role === "character")).toHaveLength(5);
    expect(metaRefs).toHaveLength(8);

    // GPT Image 2.5 Flare supports conversational refinement + style + 1 continuity + up to 3 characters
    expect(STAGE_IMAGE_MODEL_PRESETS.openai_gpt_image_flare.supportsConversationalRefinement).toBe(true);
    expect(STAGE_IMAGE_MODEL_PRESETS.openai_gpt_image_flare.provider).toBe("openai");
    expect(STAGE_IMAGE_MODEL_PRESETS.openai_gpt_image_flare.model).toBe("gpt-image-2.5-flare");

    const flareRefs = buildBeatReferenceImages({
      beat: multiCharBeat,
      preset: STAGE_IMAGE_MODEL_PRESETS.openai_gpt_image_flare,
      enableReferenceGrounding: true,
      styleAnchor: coverAnchor,
      continuityAnchor: { label: "Snowy Lane", s3Key: "novels/the-castle/pages/abridged/p4.jpg" },
      extraContinuityAnchors: [
        { label: "Bridge Inn", s3Key: "novels/the-castle/pages/abridged/p1.jpg" },
      ],
      spriteIndex,
    });
    expect(flareRefs.filter((r) => r.role === "continuity")).toHaveLength(1);
    expect(flareRefs.filter((r) => r.role === "character")).toHaveLength(3);

    // OpenAI Responses API helpers
    expect(mapAspectRatioToOpenAiSize("16:9")).toBe("1536x1024");
    expect(mapAspectRatioToOpenAiSize("3:4")).toBe("1024x1536");
    expect(mapAspectRatioToOpenAiSize("1:1")).toBe("1024x1024");

    expect(sanitizePreviousResponseId("resp_abc123-XYZ_99")).toBe("resp_abc123-XYZ_99");
    expect(sanitizePreviousResponseId("bad id with spaces")).toBeUndefined();
    expect(sanitizePreviousResponseId("../escape")).toBeUndefined();
    expect(sanitizePreviousResponseId("")).toBeUndefined();

    const turn1Input = buildResponsesMultimodalInput({
      prompt: multiCharBeat.visualPrompt,
      referenceImages: [
        { role: "style", label: "Cover", base64: "AAAA", mimeType: "image/jpeg" },
        { role: "character", label: "Frieda", description: "Barmaid", base64: "BBBB", mimeType: "image/png" },
      ],
      isIterativeRefinement: false,
      providerLabel: "GPT Image 2.5 Flare",
    });
    expect(turn1Input[0].content.filter((c) => c.type === "input_image")).toHaveLength(2);
    expect(
      turn1Input[0].content.find((c) => c.type === "input_image" && String(c.image_url).startsWith("data:image/png;base64,BBBB")),
    ).toBeTruthy();

    const turn2Input = buildResponsesMultimodalInput({
      prompt: "Warm up the candlelight and move the brass lantern to the left.",
      referenceImages: [],
      isIterativeRefinement: true,
      providerLabel: "GPT Image 2.5 Flare",
    });
    expect(turn2Input[0].content).toHaveLength(1);
    expect(turn2Input[0].content[0].text).toContain("ITERATIVE CONVERSATIONAL REFINEMENT");
    expect(turn2Input[0].content[0].text).toContain("move the brass lantern to the left");
  });

  it("splits Nano Banana 3 outputs into background/foreground/text layers, edits single layers without degrading siblings, and composites visible layers", async () => {
    expect(STAGE_IMAGE_MODEL_PRESETS.gemini_nano_banana_3.supportsLayeredOutput).toBe(true);
    expect(STAGE_IMAGE_MODEL_PRESETS.cloudflare_flux.supportsLayeredOutput).toBeFalsy();

    // 1. Thought parts must be skipped while non-thought layer parts stay in exact z-order
    const extracted = extractAllGeminiImageParts({
      candidates: [
        {
          finishReason: "STOP",
          content: {
            parts: [
              { thought: true, inlineData: { data: "THOUGHT_DRAFT", mimeType: "image/png" } },
              { text: "Layer decomposition complete." },
              { inlineData: { data: "BG_B64", mimeType: "image/jpeg" } },
              { inlineData: { data: "FG_B64", mimeType: "image/png" } },
              { inlineData: { data: "OBJ_B64", mimeType: "image/png" } },
              { inlineData: { data: "TXT_B64", mimeType: "image/png" } },
            ],
          },
        },
      ],
    });
    expect(extracted.images.map((i) => i.base64)).toEqual(["BG_B64", "FG_B64", "OBJ_B64", "TXT_B64"]);
    expect(extracted.notes).toContain("Layer decomposition complete");

    // 2. Semantic role assignment across 2, 3, and 4 layers
    expect(assignSemanticLayerMetadata(extracted.images.slice(0, 2), true).map((l) => l.kind)).toEqual([
      "background",
      "foreground",
    ]);
    expect(assignSemanticLayerMetadata(extracted.images.slice(0, 3), true).map((l) => l.kind)).toEqual([
      "background",
      "foreground",
      "text",
    ]);
    expect(assignSemanticLayerMetadata(extracted.images, true).map((l) => `${l.id}:${l.kind}`)).toEqual([
      "background:background",
      "foreground:foreground",
      "object_1:object",
      "text:text",
    ]);

    // 3. Decomposition call uses v1beta ThinkingLevel.HIGH and omits imageConfig.background
    const mockDecomposeGen = vi.fn().mockResolvedValue({
      candidates: [
        {
          content: {
            parts: [
              { inlineData: { data: "LAYER0_BG", mimeType: "image/jpeg" } },
              { inlineData: { data: "LAYER1_FG", mimeType: "image/png" } },
              { inlineData: { data: "LAYER2_TXT", mimeType: "image/png" } },
            ],
          },
        },
      ],
    });

    const decomposed = await decomposeImageIntoLayersWithNanoBanana3({
      gAIV1Beta: { models: { generateContent: mockDecomposeGen } } as any,
      sourceBase64: "SOURCE_STAGE",
      sourceMimeType: "image/jpeg",
      aspectRatio: "16:9",
      imageSize: "1K",
      locationName: "Bridge Inn Taproom",
      visualPrompt: "Warm lamplit village tavern with a weathered wooden sign.",
      includeTextLayer: true,
    });
    expect(decomposed.layers.map((l) => l.kind)).toEqual(["background", "foreground", "text"]);
    const decomposeReq = mockDecomposeGen.mock.calls[0][0];
    expect(decomposeReq.model).toBe("gemini-nano-banana-3");
    expect(decomposeReq.config.thinkingConfig).toEqual({ thinkingLevel: ThinkingLevel.HIGH });
    expect(decomposeReq.config.imageConfig).toEqual({ aspectRatio: "16:9", imageSize: "1K" });
    expect(decomposeReq.config.imageConfig.background).toBeUndefined();

    // 4. Single-layer edit sets Background.OPAQUE for background and Background.TRANSPARENT for foreground/text
    const mockEditGen = vi.fn().mockResolvedValue({
      candidates: [
        {
          content: {
            parts: [{ inlineData: { data: "EDITED_LAYER_B64", mimeType: "image/png" } }],
          },
        },
      ],
    });

    await editSingleLayerWithNanoBanana3({
      gAIV1Beta: { models: { generateContent: mockEditGen } } as any,
      layerKind: "background",
      layerLabel: "Background (Inpainted)",
      instruction: "Change evening sky outside windows to a blizzard at midnight.",
      currentLayer: { base64: "LAYER0_BG", mimeType: "image/jpeg" },
      contextLayers: [{ kind: "foreground", label: "Foreground", base64: "LAYER1_FG", mimeType: "image/png" }],
    });
    const bgEditReq = mockEditGen.mock.calls[0][0];
    expect(bgEditReq.config.imageConfig.background).toBe(Background.OPAQUE);
    expect(bgEditReq.config.thinkingConfig).toEqual({ thinkingLevel: ThinkingLevel.HIGH });
    const bgTextParts = bgEditReq.contents.parts.filter((p: any) => p.text).map((p: any) => p.text).join("\n");
    expect(bgTextParts).toContain("LOCKED SIBLING LAYER CONTEXT");
    expect(bgTextParts).toContain("do NOT draw or duplicate elements from this sibling layer");

    await editSingleLayerWithNanoBanana3({
      gAIV1Beta: { models: { generateContent: mockEditGen } } as any,
      layerKind: "text",
      layerLabel: "Text Overlay",
      instruction: "Add a weathered gold plaque reading 'CHAPTER II' in the upper left.",
      contextLayers: [{ kind: "background", label: "Background", base64: "LAYER0_BG", mimeType: "image/jpeg" }],
    });
    const txtEditReq = mockEditGen.mock.calls[1][0];
    expect(txtEditReq.config.imageConfig.background).toBe(Background.TRANSPARENT);

    // 5. Compositing respects layer z-order and skips hidden layers
    const bgPngBuf = await sharp({
      create: { width: 16, height: 16, channels: 4, background: "#0000FF" },
    }).png().toBuffer();
    const fgPngBuf = await sharp({
      create: { width: 16, height: 16, channels: 4, background: "#FF0000" },
    }).png().toBuffer();

    const compositeAll = await compositeLayerImages([
      { base64: bgPngBuf.toString("base64"), mimeType: "image/png", visible: true },
      { base64: fgPngBuf.toString("base64"), mimeType: "image/png", visible: true },
    ]);
    expect(compositeAll.mimeType).toBe("image/jpeg");
    expect(compositeAll.base64.length).toBeGreaterThan(100);

    const compositeBgOnly = await compositeLayerImages([
      { base64: bgPngBuf.toString("base64"), mimeType: "image/png", visible: true },
      { base64: fgPngBuf.toString("base64"), mimeType: "image/png", visible: false },
    ]);
    expect(compositeBgOnly.mimeType).toBe("image/jpeg");
    expect(compositeBgOnly.base64).not.toBe(compositeAll.base64);
    const allPixel = await sharp(Buffer.from(compositeAll.base64, "base64")).raw().toBuffer();
    const bgPixel = await sharp(Buffer.from(compositeBgOnly.base64, "base64")).raw().toBuffer();
    expect(allPixel[0]).toBeGreaterThan(240);
    expect(allPixel[2]).toBeLessThan(15);
    expect(bgPixel[0]).toBeLessThan(15);
    expect(bgPixel[2]).toBeGreaterThan(240);
  });

  it("orchestrates progressive storyboard layering with Gemini Director, tracks zero-cost removals, generates Layer 0 bases, and runs Director Visual QA", async () => {
    const pages: StoryPageInput[] = [
      makePageInput({ index: 0, text: "The empty tavern taproom glowed quietly by the iron stove." }),
      makePageInput({ index: 1, text: "A heavy snowstorm began hammering against the frosted windowpanes." }),
      makePageInput({ index: 2, text: "Barnabas stepped into the room holding a wax-sealed parchment letter." }),
      makePageInput({ index: 3, text: "He broke the red seal and spread the official parchment across the table." }),
      makePageInput({ index: 4, text: "Barnabas hurried back out into the snow, leaving the letter on the table." }),
    ];

    const mockDirectorGen = vi.fn().mockResolvedValue({
      text: JSON.stringify({
        pages: [
          {
            index: 0,
            decision: "new",
            changeType: "opening",
            visualKind: "environment",
            settingKey: "bridge_inn_taproom",
            baseSettingKey: "bridge_inn_taproom",
            locationName: "Bridge Inn Taproom",
            indoorOutdoor: "indoor",
            timeOfDay: "evening",
            plotPoint: "The empty taproom awaits the evening's visitors.",
            focalVisuals: "Timber ceiling beams, iron stove, dark oak bar counter",
            reason: "Establishes clean Layer 0 empty backdrop.",
            visualPrompt: "Empty warm lamplit wooden village inn taproom with low oak beams and iron stove.",
            layerAction: "establish_base",
            layerKind: "background",
            layerId: "background",
            layerLabel: "Taproom Base",
            layerPrompt: "Empty warm lamplit wooden village inn taproom with oak beams and iron stove.",
          },
          {
            index: 1,
            decision: "hold",
            changeType: "hold",
            visualKind: "environment",
            settingKey: "bridge_inn_taproom",
            baseSettingKey: "bridge_inn_taproom",
            locationName: "Bridge Inn Taproom",
            indoorOutdoor: "indoor",
            timeOfDay: "evening",
            plotPoint: "Snow hammers against the frosted windowpanes.",
            focalVisuals: "",
            reason: "Atmosphere holds in the same taproom.",
            visualPrompt: "",
            layerAction: "reuse_stack",
          },
          {
            index: 2,
            decision: "new",
            changeType: "action_shift",
            visualKind: "action_illustration",
            settingKey: "bridge_inn_taproom",
            baseSettingKey: "bridge_inn_taproom",
            locationName: "Bridge Inn Taproom",
            indoorOutdoor: "indoor",
            timeOfDay: "evening",
            plotPoint: "Barnabas enters holding a sealed letter.",
            focalVisuals: "Barnabas in snow-dusted coat holding wax-sealed parchment",
            reason: "Adds Barnabas as a transparent foreground layer over the locked taproom base.",
            visualPrompt: "Barnabas standing near the door holding a sealed parchment letter.",
            layerAction: "add_layer",
            layerKind: "foreground",
            layerId: "barnabas_messenger",
            layerLabel: "Barnabas Messenger",
            layerPrompt: "Isolated figure of Barnabas in a snow-dusted dark coat holding a sealed parchment letter.",
          },
          {
            index: 3,
            decision: "new",
            changeType: "action_shift",
            visualKind: "environment",
            settingKey: "bridge_inn_taproom",
            baseSettingKey: "bridge_inn_taproom",
            locationName: "Bridge Inn Taproom",
            indoorOutdoor: "indoor",
            timeOfDay: "evening",
            plotPoint: "The wax seal is broken and the parchment lies open on the table.",
            focalVisuals: "Broken red wax seal on unrolled parchment",
            reason: "Replaces the parchment prop layer in place while keeping the locked base intact.",
            visualPrompt: "Unrolled official parchment with broken red wax seal on the oak table.",
            layerAction: "replace_layer",
            layerKind: "object",
            layerId: "castle_letter",
            layerLabel: "Unsealed Castle Letter",
            layerPrompt: "Unrolled parchment letter with a cracked red wax seal resting on the oak tavern table.",
          },
          {
            index: 4,
            decision: "new",
            changeType: "action_shift",
            visualKind: "environment",
            settingKey: "bridge_inn_taproom",
            baseSettingKey: "bridge_inn_taproom",
            locationName: "Bridge Inn Taproom",
            indoorOutdoor: "indoor",
            timeOfDay: "evening",
            plotPoint: "Barnabas departs, leaving only the unsealed letter in the taproom.",
            focalVisuals: "Empty doorway with letter remaining on the table",
            reason: "Removes Barnabas layer cleanly via zero-cost re-composite.",
            visualPrompt: "Quiet taproom after Barnabas leaves.",
            layerAction: "remove_layer",
            layerKind: "foreground",
            layerId: "barnabas_messenger",
            layerLabel: "Barnabas Messenger",
          },
        ],
      }),
    });

    const analyzed = await analyzeChapterBackgroundTransitions({
      gAI: { models: { generateContent: mockDirectorGen } } as any,
      novelTitle: "The Castle",
      author: "Franz Kafka",
      chapterTitle: "Chapter 2",
      stylePrompt: "Moody Eastern European oil painting",
      pacing: "balanced",
      allowLocationReuse: true,
      illustrateActionScenes: true,
      progressiveLayering: true,
      pages,
      withGeminiRetry: (op) => op(),
    });

    expect(analyzed.usedFallbackHeuristic).toBe(false);
    expect(analyzed.decisions.map((d) => d.layerAction)).toEqual([
      "establish_base",
      undefined,
      "add_layer",
      "replace_layer",
      "remove_layer",
    ]);
    // After page 4 removes barnabas_messenger, activeLayers should retain background and castle_letter only
    expect(analyzed.finalActiveState.activeLayers?.map((l) => l.id)).toEqual([
      "background",
      "castle_letter",
    ]);

    const directorCall = mockDirectorGen.mock.calls[0][0];
    expect(String(directorCall.config?.systemInstruction || "")).toContain("DIRECTOR-ORCHESTRATED PROGRESSIVE LAYERING");
    expect(String(directorCall.contents)).toContain('layerAction="establish_base"');

    const descriptors = pages.map((p) => makeDescriptor(p.index));
    const beats = compileDecisionsIntoBeats(descriptors, analyzed.decisions);
    expect(beats).toHaveLength(4);
    expect(beats[0].layerAction).toBe("establish_base");
    expect(beats[1].layerAction).toBe("add_layer");
    expect(beats[1].baseSourceBeatId).toBe(beats[0].id);
    expect(beats[2].layerAction).toBe("replace_layer");
    expect(beats[2].baseSourceBeatId).toBe(beats[0].id);
    expect(beats[3].layerAction).toBe("remove_layer");
    expect(beats[3].baseSourceBeatId).toBe(beats[0].id);

    const plan: BackgroundStoryboardPlan = {
      novelId: "the-castle",
      assetFilter: "abridged",
      chapterFilter: "2",
      pacing: "balanced",
      allowLocationReuse: true,
      illustrateActionScenes: true,
      progressiveLayering: true,
      totalPages: 5,
      beats,
      usedFallbackHeuristic: false,
      analyzedAt: new Date().toISOString(),
    };

    const stats = summarizeStoryboardPlan(plan, false);
    expect(stats.progressiveLayerBeats).toBe(3); // add_layer + replace_layer + remove_layer
    expect(stats.zeroCostCompositeBeats).toBe(1); // remove_layer costs 0 AI calls
    expect(stats.imagesToGenerate).toBe(3); // establish_base + add_layer + replace_layer (remove_layer excluded!)

    // Progressive Layer 0 Base generator uses v1beta, ThinkingLevel.HIGH, and Background.OPAQUE
    const mockBaseGen = vi.fn().mockResolvedValue({
      candidates: [
        {
          content: {
            parts: [{ inlineData: { data: "BASE_LAYER0_B64", mimeType: "image/jpeg" } }],
          },
        },
      ],
    });
    const baseOut = await generateProgressiveBaseLayerWithNanoBanana3({
      gAIV1Beta: { models: { generateContent: mockBaseGen } } as any,
      prompt: "Empty lamplit wooden tavern taproom.",
      locationName: "Bridge Inn Taproom",
      aspectRatio: "16:9",
      imageSize: "1K",
      referenceImages: [{ role: "style", label: "Cover", base64: "COVER_B64", mimeType: "image/jpeg" }],
    });
    expect(baseOut.base64).toBe("BASE_LAYER0_B64");
    const baseReq = mockBaseGen.mock.calls[0][0];
    expect(baseReq.model).toBe("gemini-nano-banana-3");
    expect(baseReq.config.thinkingConfig).toEqual({ thinkingLevel: ThinkingLevel.HIGH });
    expect(baseReq.config.imageConfig).toEqual({
      aspectRatio: "16:9",
      imageSize: "1K",
      background: Background.OPAQUE,
    });

    // Multimodal Gemini Director Visual QA checks composite image against beat context
    const mockQaGen = vi
      .fn()
      .mockResolvedValueOnce({
        text: JSON.stringify({
          passed: true,
          critique: "Clean lighting alignment, proper perspective, and no floating halos.",
        }),
      })
      .mockResolvedValueOnce({
        text: JSON.stringify({
          passed: false,
          critique: "Barnabas appears slightly clipped on the right edge and lacks warm lamp rim light.",
          fixLayerId: "barnabas_messenger",
          fixLayerKind: "foreground",
          fixInstruction:
            "Shift Barnabas slightly inward from the right frame edge and add warm amber oil-lamp rim lighting matching the taproom.",
        }),
      });

    const qaPass = await reviewCompositeWithGeminiDirector({
      gAI: { models: { generateContent: mockQaGen } } as any,
      compositeBase64: "COMP_OK",
      compositeMimeType: "image/jpeg",
      plotPoint: "Barnabas enters holding a sealed letter.",
      locationName: "Bridge Inn Taproom",
      activeLayers: [
        { id: "background", kind: "background", label: "Taproom Base", visible: true },
        { id: "barnabas_messenger", kind: "foreground", label: "Barnabas Messenger", visible: true },
      ],
    });
    expect(qaPass.passed).toBe(true);
    const qaReq = mockQaGen.mock.calls[0][0];
    expect(qaReq.model).toBe("gemini-4-hydrogen");
    expect(qaReq.config.temperature).toBeUndefined();
    expect(qaReq.config.responseMimeType).toBe("application/json");
    expect(qaReq.contents.parts.some((p: any) => p.inlineData?.data === "COMP_OK")).toBe(true);

    const qaFail = await reviewCompositeWithGeminiDirector({
      gAI: { models: { generateContent: mockQaGen } } as any,
      compositeBase64: "COMP_BAD",
      compositeMimeType: "image/jpeg",
      plotPoint: "Barnabas enters holding a sealed letter.",
      locationName: "Bridge Inn Taproom",
      activeLayers: [
        { id: "background", kind: "background", label: "Taproom Base", visible: true },
        { id: "barnabas_messenger", kind: "foreground", label: "Barnabas Messenger", visible: true },
      ],
    });
    expect(qaFail.passed).toBe(false);
    expect(qaFail.fixLayerId).toBe("barnabas_messenger");
    expect(qaFail.fixLayerKind).toBe("foreground");
    expect(qaFail.fixInstruction).toContain("warm amber oil-lamp rim lighting");
  });

  it("classifies API errors, trips the circuit breaker to prevent wasted calls, logs structured diagnostics, and patch-restores missing beats from checkpoints", async () => {
    // 1. Error classifier covers auth/config, quota, transient, and single-beat safety blocks
    expect(classifyHarnessApiError({ status: 401, message: "Unauthorized" })).toMatchObject({
      category: "fatal_auth_or_config",
      retryable: false,
      haltImmediately: true,
      httpStatus: 401,
    });
    expect(classifyHarnessApiError(new Error("GEMINI_API_KEY is missing"))).toMatchObject({
      category: "fatal_auth_or_config",
      haltImmediately: true,
    });
    expect(classifyHarnessApiError({ status: 429, message: "Rate limit exceeded" })).toMatchObject({
      category: "fatal_quota_exhausted",
      retryable: true,
      haltImmediately: false,
      httpStatus: 429,
    });
    expect(
      classifyHarnessApiError({ status: 429, message: "insufficient_quota: daily quota exhausted" }),
    ).toMatchObject({
      category: "fatal_quota_exhausted",
      retryable: false,
      haltImmediately: true,
    });
    expect(classifyHarnessApiError({ status: 503, message: "Service Unavailable" })).toMatchObject({
      category: "transient_retryable",
      retryable: true,
      haltImmediately: false,
      httpStatus: 503,
    });
    expect(
      classifyHarnessApiError({ status: 400, message: "Safety filter blocked this prompt" }),
    ).toMatchObject({
      category: "beat_content_or_prompt",
      retryable: false,
      haltImmediately: false,
      httpStatus: 400,
    });

    // 2. Circuit breaker & checkpoint/patch-restore end-to-end with mocked fetch
    const makeProgressiveBeat = (
      id: string,
      idx: number,
      layerAction: "establish_base" | "add_layer",
      settingKey: string,
    ): BackgroundBeatPlan => ({
      id,
      anchorPage: makeDescriptor(idx),
      coveredPages: [makeDescriptor(idx)],
      decision: "new",
      changeType: idx === 0 ? "opening" : "action_shift",
      visualKind: layerAction === "establish_base" ? "environment" : "action_illustration",
      settingKey,
      baseSettingKey: settingKey,
      locationName: "Bridge Inn Taproom",
      indoorOutdoor: "indoor",
      timeOfDay: "evening",
      reason: `Beat ${idx}`,
      visualPrompt: `Prompt for beat ${idx}`,
      layerAction,
      layerKind: layerAction === "establish_base" ? "background" : "foreground",
      layerId: layerAction === "establish_base" ? "background" : `fg_${idx}`,
      layerLabel: layerAction === "establish_base" ? "Taproom Base" : `Action ${idx}`,
      layerPrompt: layerAction === "add_layer" ? `Isolated foreground action ${idx}` : undefined,
    });

    const plan: BackgroundStoryboardPlan = {
      novelId: "the-castle",
      assetFilter: "abridged",
      chapterFilter: "1",
      pacing: "balanced",
      allowLocationReuse: true,
      illustrateActionScenes: true,
      progressiveLayering: true,
      totalPages: 3,
      beats: [
        makeProgressiveBeat("b0", 0, "establish_base", "taproom"),
        makeProgressiveBeat("b1", 1, "add_layer", "taproom"),
        makeProgressiveBeat("b2", 2, "add_layer", "taproom"),
      ],
      usedFallbackHeuristic: false,
      analyzedAt: new Date().toISOString(),
    };

    let progressiveStepCalls = 0;
    const savedCheckpoints: StoryboardRunCheckpoint[] = [];
    const fetchSpy = setMockFetch(async (input: any, init?: any) => {
      const url = typeof input === "string" ? input : String(input?.url || "");
      if (url.includes("/api/nano-banana-layers/progressive-step")) {
        progressiveStepCalls += 1;
        const body = JSON.parse(String(init?.body || "{}"));
        // Simulate Beat 0 succeeding, Beat 1 failing fatally with HTTP 403 -> circuit breaker must halt BEFORE Beat 2!
        if (String(body.baseS3Key).includes("the-castle-c1-s0-0")) {
          return new Response(
            JSON.stringify({
              compositeUrl: `/api/s3/get?key=${encodeURIComponent(body.baseS3Key)}`,
              layers: [
                {
                  id: "background",
                  kind: "background",
                  label: "Taproom Base",
                  s3Key: "novels/the-castle/pages/abridged/the-castle-c1-s0-0__layers/background.jpg",
                  assetUrl: "/api/s3/get?key=bg0",
                  mimeType: "image/jpeg",
                  visible: true,
                  editCount: 0,
                  updatedAt: new Date().toISOString(),
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({ error: "API key invalid or billing disabled" }),
          { status: 403, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/api/s3/put-object-post")) {
        return new Response(JSON.stringify({ url: "/api/s3/get?key=meta" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.includes("/api/s3/exists")) {
        return new Response(JSON.stringify({ exists: false }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({}), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const progressMap: Record<string, BeatExecutionProgress> = {};
      const run1 = await executeBackgroundStoryboardPlan({
        plan,
        overwriteExisting: false,
        modelPreset: "gemini_nano_banana_3",
        progressiveLayering: true,
        enableDirectorQa: false,
        retryBaseDelayMs: 0,
        interBeatDelayMs: 0,
        onBeatProgress: (p) => {
          progressMap[p.beatId] = p;
        },
        onApplyPageBindings: async () => {},
        onCheckpointSaved: (cp) => savedCheckpoints.push(cp),
      });

      // Beat 0 succeeded, Beat 1 hit HTTP 403 -> halted immediately with 0 retries and Beat 2 never fired!
      expect(progressiveStepCalls).toBe(2);
      expect(run1.generatedCount).toBe(1);
      expect(run1.failedCount).toBe(1);
      expect(run1.remainingPendingCount).toBe(1);
      expect(run1.halted).toBe(true);
      expect(run1.haltCategory).toBe("fatal_auth_or_config");
      expect(run1.haltedAtBeatId).toBe("b1");
      expect(savedCheckpoints[savedCheckpoints.length - 1]?.runStatus).toBe("halted");
      expect(getMissingOrFailedBeatIds(plan, progressMap)).toEqual(["b1", "b2"]);

      // Diagnostics report aggregates HTTP 403 & error category cleanly
      const report = buildRunDiagnosticsReport({
        novelId: "the-castle",
        assetFilter: "abridged",
        chapterFilter: "1",
        modelPreset: "gemini_nano_banana_3",
        progressiveLayering: true,
        enableDirectorQa: false,
        plan,
        beatProgressMap: progressMap,
        logs: run1.logs,
        haltReason: run1.haltReason,
        haltCategory: run1.haltCategory,
      });
      expect(report.totals).toMatchObject({ totalBeats: 3, succeeded: 1, failed: 1, pending: 1 });
      expect(report.errorCountsByCategory.fatal_auth_or_config).toBeGreaterThanOrEqual(1);
      expect(report.errorCountsByHttpStatus["403"]).toBeGreaterThanOrEqual(1);

      // 3. Now simulate API recovery & Patch Missing Only: Beat 0 is skipped (hydrated Layer 0),
      //    only Beats 1 & 2 are called, and Beat 1 receives Beat 0's locked Layer 0 parentLayers!
      const patchedParentLayerCounts: number[] = [];
      let patchApiCalls = 0;
      fetchSpy.mockImplementation(async (input: any, init?: any) => {
        const url = typeof input === "string" ? input : String(input?.url || "");
        if (url.includes("/api/nano-banana-layers/progressive-step")) {
          patchApiCalls += 1;
          const body = JSON.parse(String(init?.body || "{}"));
          patchedParentLayerCounts.push(Array.isArray(body.parentLayers) ? body.parentLayers.length : 0);
          return new Response(
            JSON.stringify({
              compositeUrl: `/api/s3/get?key=${encodeURIComponent(body.baseS3Key)}`,
              layers: [
                ...(body.parentLayers || []),
                {
                  id: body.layerId || "fg",
                  kind: body.layerKind || "foreground",
                  label: body.layerLabel || "Overlay",
                  s3Key: `${body.baseS3Key}.png`,
                  assetUrl: "/api/s3/get?key=fg",
                  mimeType: "image/png",
                  visible: true,
                  editCount: 0,
                  updatedAt: new Date().toISOString(),
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ url: "/api/s3/get?key=meta" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      });

      const lastCheckpoint = savedCheckpoints[savedCheckpoints.length - 1];
      const run2 = await executeBackgroundStoryboardPlan({
        plan: lastCheckpoint.plan,
        overwriteExisting: false,
        modelPreset: "gemini_nano_banana_3",
        progressiveLayering: true,
        enableDirectorQa: false,
        onlyMissingOrFailed: true,
        existingProgressMap: lastCheckpoint.beatProgressMap,
        initialLogs: lastCheckpoint.logs,
        retryBaseDelayMs: 0,
        interBeatDelayMs: 0,
        onBeatProgress: (p) => {
          progressMap[p.beatId] = p;
        },
        onApplyPageBindings: async () => {},
      });

      expect(patchApiCalls).toBe(2); // Beat 0 was NOT regenerated!
      expect(patchedParentLayerCounts).toEqual([1, 2]); // Beat 1 got Layer 0, Beat 2 got Layer 0 + Beat 1's overlay!
      expect(run2.halted).toBe(false);
      expect(run2.generatedCount).toBe(2);
      expect(run2.skippedExistingCount).toBe(1);
      expect(run2.failedCount).toBe(0);
      expect(getMissingOrFailedBeatIds(plan, progressMap)).toEqual([]);
  });

  it("supports partial rewind regeneration with user direction and recycles pre-generated S3 assets at zero base cost", async () => {
    // 1. Server director prompt injects [PRE-GENERATED LAYERED SET], recycling guidance, and user rewind note,
    //    and permits decision="reuse" right on page index 0 when recycling pre-generated assets.
    const mockRewindGen = vi.fn().mockResolvedValue({
      text: JSON.stringify({
        pages: [
          {
            index: 0,
            decision: "reuse",
            changeType: "return_to_location",
            visualKind: "environment",
            settingKey: "inn_parlor_evening",
            reuseSettingKey: "inn_parlor_evening",
            locationName: "Inn Parlor",
            indoorOutdoor: "indoor",
            timeOfDay: "evening",
            reason: "Recycles pre-generated Inn Parlor layered set cleanly.",
            visualPrompt: "",
            layerAction: "reuse_stack",
            baseSettingKey: "inn_parlor_evening",
          },
        ],
      }),
    });

    const serverRewind = await analyzeChapterBackgroundTransitions({
      gAI: { models: { generateContent: mockRewindGen } } as any,
      novelTitle: "The Castle",
      chapterTitle: "Chapter 1",
      allowLocationReuse: false,
      progressiveLayering: true,
      recyclePreGeneratedAssets: true,
      rewindDirection: "Keep candlelight moody and recycle our existing Inn Parlor set.",
      knownLocations: [
        {
          settingKey: "inn_parlor_evening",
          locationName: "Inn Parlor",
          indoorOutdoor: "indoor",
          timeOfDay: "evening",
          visualSummary: "Warm candlelit parlor with oak wainscoting.",
          preGenerated: true,
          hasLayers: true,
          activeLayers: [{ id: "background", kind: "background", label: "Parlor Base" }],
        },
      ],
      pages: [makePageInput({ index: 0, text: "They stepped quietly into the candlelit parlor." })],
      withGeminiRetry: (op) => op(),
    });

    const serverPrompt = String(mockRewindGen.mock.calls[0][0].contents);
    expect(serverPrompt).toContain("[PRE-GENERATED LAYERED SET]");
    expect(serverPrompt).toContain("DIRECTOR REWIND / REGENERATION NOTE FROM USER");
    expect(serverPrompt).toContain("Keep candlelight moody");
    expect(serverRewind.decisions[0]).toMatchObject({
      decision: "reuse",
      reuseSettingKey: "inn_parlor_evening",
    });

    // 2. Client partial rewind from Beat #1 locks Beat #0 (with its completed progress/layers),
    //    harvests an already-generated S3 layered set (`inn_parlor_evening`), re-directs only tail pages,
    //    and binds recycled assets in execution with 0 AI calls for reuse + hydrated Layer 0 for add_layer!
    const page0 = makeDescriptor(0);
    const page1 = makeDescriptor(1);
    const page2 = makeDescriptor(2);

    const existingPlan: BackgroundStoryboardPlan = {
      novelId: "the-castle",
      assetFilter: "abridged",
      chapterFilter: "1",
      pacing: "balanced",
      allowLocationReuse: true,
      illustrateActionScenes: true,
      progressiveLayering: true,
      totalPages: 3,
      beats: [
        {
          id: `beat_${page0.pageKey}`,
          anchorPage: page0,
          coveredPages: [page0],
          decision: "new",
          changeType: "opening",
          visualKind: "environment",
          settingKey: "snowy_bridge_dusk",
          baseSettingKey: "snowy_bridge_dusk",
          locationName: "Snowy Bridge",
          indoorOutdoor: "outdoor",
          timeOfDay: "dusk",
          reason: "Opening bridge.",
          visualPrompt: "Snowy wooden village bridge at dusk.",
          layerAction: "establish_base",
          layerKind: "background",
          layerId: "background",
          layerLabel: "Bridge Base",
        },
        {
          id: `beat_${page1.pageKey}`,
          anchorPage: page1,
          coveredPages: [page1],
          decision: "new",
          changeType: "location",
          visualKind: "environment",
          settingKey: "old_hallway",
          locationName: "Old Hallway",
          indoorOutdoor: "indoor",
          timeOfDay: "night",
          reason: "Old draft beat 1.",
          visualPrompt: "Draft hallway.",
        },
        {
          id: `beat_${page2.pageKey}`,
          anchorPage: page2,
          coveredPages: [page2],
          decision: "new",
          changeType: "location",
          visualKind: "environment",
          settingKey: "old_yard",
          locationName: "Old Yard",
          indoorOutdoor: "outdoor",
          timeOfDay: "night",
          reason: "Old draft beat 2.",
          visualPrompt: "Draft yard.",
        },
      ],
      usedFallbackHeuristic: false,
      analyzedAt: new Date().toISOString(),
    };

    const existingProgressMap: Record<string, BeatExecutionProgress> = {
      [`beat_${page0.pageKey}`]: {
        beatId: `beat_${page0.pageKey}`,
        label: page0.label,
        locationName: "Snowy Bridge",
        coveredCount: 1,
        status: "success",
        s3Path: `novels/the-castle/pages/abridged/${page0.pageKey}.jpg`,
        assetUrl: `/api/s3/get?key=${encodeURIComponent(`novels/the-castle/pages/abridged/${page0.pageKey}.jpg`)}`,
        layers: [
          {
            id: "background",
            kind: "background",
            label: "Bridge Base",
            s3Key: "novels/the-castle/pages/abridged/bridge_bg.jpg",
            assetUrl: "/api/s3/get?key=bridge_bg",
            mimeType: "image/jpeg",
            visible: true,
            editCount: 0,
            updatedAt: new Date().toISOString(),
          },
        ],
      },
      [`beat_${page1.pageKey}`]: {
        beatId: `beat_${page1.pageKey}`,
        label: page1.label,
        locationName: "Old Hallway",
        coveredCount: 1,
        status: "error",
        message: "Previous draft beat failed",
      },
    };

    const s3ParlorJpgKey = "novels/the-castle/pages/abridged/the-castle-c2-s0-0.jpg";
    const s3ParlorJsonKey = "novels/the-castle/pages/abridged/the-castle-c2-s0-0.json";
    let capturedAnalyzeBody: any = null;
    const executedProgressiveParentCounts: number[] = [];
    const appliedBindings: Record<string, string>[] = [];

    setMockFetch(async (input: any, init?: any) => {
      const url = typeof input === "string" ? input : String(input?.url || "");
      if (url.includes(encodeURIComponent(s3ParlorJsonKey))) {
        return new Response(
          JSON.stringify({
            settingKey: "inn_parlor_evening",
            progressiveBaseSettingKey: "inn_parlor_evening",
            locationName: "Inn Parlor",
            indoorOutdoor: "indoor",
            timeOfDay: "evening",
            visualKind: "environment",
            prompt: "Warm candlelit wooden inn parlor with hearth fire.",
            layers: [
              {
                id: "background",
                kind: "background",
                label: "Parlor Layer 0 Base",
                s3Key: "novels/the-castle/pages/abridged/parlor_bg.jpg",
                assetUrl: "/api/s3/get?key=parlor_bg",
                mimeType: "image/jpeg",
                visible: true,
                editCount: 0,
                updatedAt: new Date().toISOString(),
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/api/analyze-background-transitions")) {
        capturedAnalyzeBody = JSON.parse(String(init?.body || "{}"));
        return new Response(
          JSON.stringify({
            usedFallbackHeuristic: false,
            decisions: [
              {
                index: 0,
                decision: "reuse",
                changeType: "return_to_location",
                visualKind: "environment",
                settingKey: "inn_parlor_evening",
                reuseSettingKey: "inn_parlor_evening",
                baseSettingKey: "inn_parlor_evening",
                locationName: "Inn Parlor",
                indoorOutdoor: "indoor",
                timeOfDay: "evening",
                reason: "Recycles pre-generated Inn Parlor S3 set.",
                visualPrompt: "",
                layerAction: "reuse_stack",
              },
              {
                index: 1,
                decision: "new",
                changeType: "action_shift",
                visualKind: "action_illustration",
                settingKey: "inn_parlor_evening",
                baseSettingKey: "inn_parlor_evening",
                locationName: "Inn Parlor",
                indoorOutdoor: "indoor",
                timeOfDay: "evening",
                reason: "Stacks Frieda foreground layer onto the recycled parlor set.",
                visualPrompt: "Frieda enters the candlelit parlor carrying a lantern.",
                layerAction: "add_layer",
                layerKind: "foreground",
                layerId: "frieda_lantern",
                layerLabel: "Frieda with Lantern",
                layerPrompt: "Isolated figure of Frieda holding a glowing brass lantern.",
              },
            ],
            finalActiveState: {
              settingKey: "inn_parlor_evening",
              locationName: "Inn Parlor",
              indoorOutdoor: "indoor",
              timeOfDay: "evening",
              visualSummary: "Parlor with Frieda.",
            },
            knownLocations: capturedAnalyzeBody.knownLocations,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/api/nano-banana-layers/progressive-step")) {
        const body = JSON.parse(String(init?.body || "{}"));
        executedProgressiveParentCounts.push(Array.isArray(body.parentLayers) ? body.parentLayers.length : 0);
        return new Response(
          JSON.stringify({
            compositeUrl: `/api/s3/get?key=${encodeURIComponent(body.baseS3Key)}`,
            layers: [
              ...(body.parentLayers || []),
              {
                id: body.layerId,
                kind: body.layerKind,
                label: body.layerLabel,
                s3Key: `${body.baseS3Key}.png`,
                assetUrl: "/api/s3/get?key=fg_frieda",
                mimeType: "image/png",
                visible: true,
                editCount: 0,
                updatedAt: new Date().toISOString(),
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ url: "/api/s3/get?key=ok" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const rewound = await rewindAndRegenerateStoryboardPlan({
        currentPlan: existingPlan,
        rewindFromBeatIndex: 1,
        novelId: "the-castle",
        novelTitle: "The Castle",
        novelData: { id: "the-castle", title: "The Castle", chapters: [], characters: {} } as any,
        assetFilter: "abridged",
        chapterFilter: "1",
        stylePrompt: "Moody oil painting",
        pacing: "balanced",
        allowLocationReuse: true,
        illustrateActionScenes: true,
        progressiveLayering: true,
        recyclePreGeneratedAssets: true,
        rewindDirection: "Use the pre-generated parlor set and add Frieda with a lantern.",
        existingAssets: [
          { key: s3ParlorJpgKey, url: `/api/s3/get?key=${encodeURIComponent(s3ParlorJpgKey)}` },
          { key: s3ParlorJsonKey, url: `/api/s3/get?key=${encodeURIComponent(s3ParlorJsonKey)}` },
        ],
        existingPageOverrides: {},
        existingProgressMap,
      });

      // Only the 2 tail pages were sent to Gemini, carrying Beat #0's initialActiveState & harvested S3 asset
      expect(capturedAnalyzeBody.pages).toHaveLength(2);
      expect(capturedAnalyzeBody.initialActiveState.settingKey).toBe("snowy_bridge_dusk");
      expect(capturedAnalyzeBody.recyclePreGeneratedAssets).toBe(true);
      expect(capturedAnalyzeBody.rewindDirection).toContain("parlor set");
      expect(
        capturedAnalyzeBody.knownLocations.some(
          (l: any) => l.settingKey === "inn_parlor_evening" && l.preGenerated === true && l.hasLayers === true,
        ),
      ).toBe(true);

      // Beat #0 stays locked with preserved completed progress; tail beats reset to pending & attach recycled assets
      expect(rewound.keptPrefixCount).toBe(1);
      expect(rewound.regeneratedBeatCount).toBe(2);
      expect(rewound.recycledBeatCount).toBe(2);
      expect(rewound.plan.beats[0].lockedPrefix).toBe(true);
      expect(rewound.nextProgressMap[`beat_${page0.pageKey}`].status).toBe("success");
      expect(rewound.nextProgressMap[`beat_${page1.pageKey}`].status).toBe("pending");
      expect(rewound.plan.beats[1].decision).toBe("reuse");
      expect(rewound.plan.beats[1].recycledAssetS3Key).toBe(s3ParlorJpgKey);
      expect(rewound.plan.beats[2].layerAction).toBe("add_layer");
      expect(rewound.plan.beats[2].recycledAssetS3Key).toBe(s3ParlorJpgKey);

      const stats = summarizeStoryboardPlan(rewound.plan, false);
      expect(stats.recycledPreGeneratedCount).toBe(2);
      expect(stats.returningLocationReuses).toBe(1);

      // Executing only the rewound tail skips locked Beat #0, binds recycled Beat #1 at 0 AI calls,
      // and fires only 1 progressive add_layer call for Beat #2 hydrated with the recycled Parlor Layer 0!
      const execProgress: Record<string, BeatExecutionProgress> = { ...rewound.nextProgressMap };
      const summary = await executeBackgroundStoryboardPlan({
        plan: rewound.plan,
        overwriteExisting: false,
        modelPreset: "gemini_nano_banana_3",
        progressiveLayering: true,
        enableDirectorQa: false,
        onlyMissingOrFailed: true,
        existingProgressMap: rewound.nextProgressMap,
        retryBaseDelayMs: 0,
        interBeatDelayMs: 0,
        onBeatProgress: (p) => {
          execProgress[p.beatId] = p;
        },
        onApplyPageBindings: async (b) => {
          appliedBindings.push(b);
        },
      });

      expect(summary.skippedExistingCount).toBe(1); // Locked Beat #0
      expect(summary.reusedBeatCount).toBe(1); // Recycled Beat #1 (0 AI calls!)
      expect(summary.generatedCount).toBe(1); // Only Beat #2 add_layer generated!
      expect(executedProgressiveParentCounts).toEqual([1]); // Recycled Parlor Layer 0 hydrated!
      expect(appliedBindings[0][page1.pageKey]).toBe(`/api/s3/get?key=${encodeURIComponent(s3ParlorJpgKey)}`);
      expect(execProgress[`beat_${page1.pageKey}`].status).toBe("reused");
      expect(execProgress[`beat_${page2.pageKey}`].status).toBe("success");
  });

  describe("Multi-asset repository style guide grounding", () => {
  it("categorizes stored repository assets into cover, chapter, scene, stage/page, and background guides while excluding sprites, history, and internal layers", () => {
    const catalog = buildStyleGuideAssetCatalog({
      novelId: "animal-farm",
      novelTitle: "Animal Farm",
      coverImage: "/images/covers/animal-farm.jpg",
      assetFilter: "unabridged",
      novelData: {
        metadata: {
          id: "animal-farm",
          title: "Animal Farm",
          author: "George Orwell",
          year: "1945",
          description: "",
          coverImage: "/images/covers/animal-farm.jpg",
          accentColor: "#8b5a2b",
        },
        version: "unabridged",
        characters: {},
        chapters: [
          {
            id: "chapter_1",
            title: "The Big Barn",
            scenes: [
              { id: "ch1_sc1", title: "Old Major's Speech", background: "", dialogue: [] },
            ],
          },
        ],
      },
      existingAssets: [
        { key: "novels/animal-farm/chapters/unabridged/chapter_1.jpg", url: "/api/s3/get?key=ch1" },
        { key: "novels/animal-farm/scenes/unabridged/ch1_sc1.jpg", url: "/api/s3/get?key=sc1" },
        { key: "novels/animal-farm/pages/unabridged/ch1_sc1_p0.jpg", url: "/api/s3/get?key=p0" },
        { key: "backgrounds/fallbacks/animal-farm/barn_dusk.jpg", url: "/api/s3/get?key=fb" },
        // Should be excluded:
        { key: "novels/animal-farm/sprites/napoleon.jpg", url: "/api/s3/get?key=sp" },
        { key: "novels/animal-farm/pages/unabridged/ch1_sc1_p0_hist_123.jpg", url: "/api/s3/get?key=h" },
        { key: "novels/animal-farm/pages/unabridged/ch1_sc1_p0_layers/foreground.png", url: "/api/s3/get?key=l" },
        { key: "novels/animal-farm/chapters/abridged/chapter_1.jpg", url: "/api/s3/get?key=ab" },
      ],
    });

    expect(catalog.map((c) => c.category)).toEqual([
      "cover",
      "chapter",
      "scene",
      "page",
      "background",
    ]);
    expect(catalog[1].label).toContain("The Big Barn");
    expect(catalog[2].label).toContain("Old Major's Speech");
    expect(catalog[3].label).toContain("Ch 1 · Sc 1 · Page 0");
    expect(catalog.some((c) => (c.s3Key || "").includes("/sprites/"))).toBe(false);
    expect(catalog.some((c) => (c.s3Key || "").includes("_hist_"))).toBe(false);
    expect(catalog.some((c) => (c.s3Key || "").includes("_layers/"))).toBe(false);
    expect(catalog.some((c) => (c.s3Key || "").includes("/abridged/"))).toBe(false);
  });

  it("attaches multiple selected style guide anchors (cover + chapter + scene art) alongside continuity and character sprites", () => {
    const beat: BackgroundBeatPlan = {
      id: "beat_1",
      anchorPage: {
        index: 0,
        chapterIndex: 0,
        sceneIndex: 0,
        pageIndex: 0,
        chapterTitle: "Chapter 1",
        sceneTitle: "The Barn",
        sceneId: "ch1_sc1",
        pageKey: "ch1_sc1_p0",
        label: "Ch 1 · P1",
        speaker: "Napoleon",
        text: "Napoleon steps forward in the lantern-lit barn.",
      },
      coveredPages: [
        {
          index: 0,
          chapterIndex: 0,
          sceneIndex: 0,
          pageIndex: 0,
          chapterTitle: "Chapter 1",
          sceneTitle: "The Barn",
          sceneId: "ch1_sc1",
          pageKey: "ch1_sc1_p0",
          label: "Ch 1 · P1",
          speaker: "Napoleon",
          text: "Napoleon steps forward in the lantern-lit barn.",
        },
      ],
      decision: "generate",
      changeType: "opening",
      visualKind: "action_illustration",
      settingKey: "barn_interior",
      locationName: "The Big Barn",
      plotPoint: "Napoleon addresses the animals.",
      reason: "Opening beat",
      visualPrompt: "Warm lantern-lit barn with Napoleon addressing the farm animals.",
    };

    const styleAnchors: StyleAnchorRefInfo[] = [
      { label: "Animal Farm Cover", staticCoverPath: "/images/covers/animal-farm.jpg", category: "cover" },
      { label: "Ch 1: The Big Barn (Chapter Art)", s3Key: "novels/animal-farm/chapters/unabridged/chapter_1.jpg", category: "chapter" },
      { label: "Ch 1 · Old Major's Speech (Scene Art)", s3Key: "novels/animal-farm/scenes/unabridged/ch1_sc1.jpg", category: "scene" },
    ];

    const refs = buildBeatReferenceImages({
      beat,
      preset: STAGE_IMAGE_MODEL_PRESETS.gemini_nano_banana_3,
      enableReferenceGrounding: true,
      styleAnchors,
      continuityAnchor: {
        label: "Previous Beat",
        s3Key: "novels/animal-farm/pages/unabridged/prev_beat.jpg",
      },
      spriteIndex: [
        {
          id: "napoleon",
          name: "Napoleon",
          description: "Large fierce Berkshire boar",
          s3Key: "novels/animal-farm/sprites/napoleon.jpg",
        },
      ],
    });

    const styleRefs = refs.filter((r) => r.role === "style");
    expect(styleRefs).toHaveLength(3);
    expect(styleRefs.map((r) => r.label)).toEqual([
      "Animal Farm Cover",
      "Ch 1: The Big Barn (Chapter Art)",
      "Ch 1 · Old Major's Speech (Scene Art)",
    ]);
    expect(refs.filter((r) => r.role === "continuity")).toHaveLength(1);
    expect(refs.filter((r) => r.role === "character")).toHaveLength(1);

    // Verify Gemini and Responses multimodal prompt builders number multiple style guide refs
    const geminiParts = buildGeminiImageContentParts("Lantern-lit barn", [
      { role: "style", label: "Cover", base64: "AAAA", mimeType: "image/jpeg" },
      { role: "style", label: "Chapter 1 Art", base64: "BBBB", mimeType: "image/jpeg" },
      { role: "style", label: "Scene 1 Art", base64: "CCCC", mimeType: "image/jpeg" },
    ]);
    const geminiTexts = geminiParts.filter((p) => p.text).map((p) => p.text).join("\n");
    expect(geminiTexts).toContain("STYLE GUIDE REFERENCE 1/3 (Cover)");
    expect(geminiTexts).toContain("STYLE GUIDE REFERENCE 2/3 (Chapter 1 Art)");
    expect(geminiTexts).toContain("STYLE GUIDE REFERENCE 3/3 (Scene 1 Art)");
    expect(geminiTexts).toContain("across all 3 style guide reference images");

    const responsesInput = buildResponsesMultimodalInput({
      prompt: "Lantern-lit barn",
      providerLabel: "Meta Muse Image",
      referenceImages: [
        { role: "style", label: "Cover", base64: "AAAA", mimeType: "image/jpeg" },
        { role: "style", label: "Chapter 1 Art", base64: "BBBB", mimeType: "image/jpeg" },
      ],
    });
    const responsesTexts = responsesInput[0].content
      .filter((c) => c.type === "input_text")
      .map((c) => c.text)
      .join("\n");
    expect(responsesTexts).toContain("STYLE GUIDE REFERENCE 1/2 (Cover)");
    expect(responsesTexts).toContain("STYLE GUIDE REFERENCE 2/2 (Chapter 1 Art)");
    expect(responsesTexts).toContain("across all 2 style guide reference images");
  });

  it("preserves user-selected multi-asset styleAnchors across all beats and saves them in checkpoints", async () => {
    const page0: StoryPageDescriptor = {
      index: 0,
      chapterIndex: 0,
      sceneIndex: 0,
      pageIndex: 0,
      chapterTitle: "Chapter 1",
      sceneTitle: "The Barn",
      sceneId: "ch1-s0",
      pageKey: "ch1_s0_p0",
      label: "Ch 1 · P1",
      speaker: "Narrator",
      text: "The barn at dusk.",
    };
    const page1: StoryPageDescriptor = {
      index: 1,
      chapterIndex: 0,
      sceneIndex: 1,
      pageIndex: 1,
      chapterTitle: "Chapter 1",
      sceneTitle: "The Orchard",
      sceneId: "ch1-s1",
      pageKey: "ch1_s1_p1",
      label: "Ch 1 · P2",
      speaker: "Narrator",
      text: "The orchard at dawn.",
    };

    const plan: BackgroundStoryboardPlan = {
      novelId: "animal-farm",
      novelTitle: "Animal Farm",
      assetFilter: "unabridged",
      chapterFilter: "0",
      pacing: "balanced",
      allowLocationReuse: true,
      illustrateActionScenes: true,
      stylePrompt: "Painterly realism",
      totalPages: 2,
      beats: [
        {
          id: "b0",
          anchorPage: page0,
          coveredPages: [page0],
          decision: "generate",
          changeType: "opening",
          visualKind: "environment",
          settingKey: "barn_dusk",
          locationName: "The Barn",
          plotPoint: "Dusk settles on the barn.",
          reason: "Opening",
          visualPrompt: "Empty rustic barn interior at dusk.",
        },
        {
          id: "b1",
          anchorPage: page1,
          coveredPages: [page1],
          decision: "generate",
          changeType: "location",
          visualKind: "environment",
          settingKey: "orchard_dawn",
          locationName: "The Orchard",
          plotPoint: "Morning breaks over the orchard.",
          reason: "New location",
          visualPrompt: "Misty apple orchard at dawn.",
        },
      ],
      createdAt: new Date().toISOString(),
    };

    const customStyleAnchors: StyleAnchorRefInfo[] = [
      { label: "Alt Cover", s3Key: "novels/animal-farm/cover_alt.jpg", category: "cover" },
      { label: "Ch 1 Header", s3Key: "novels/animal-farm/chapters/unabridged/chapter_1.jpg", category: "chapter" },
      { label: "Manor Scene", s3Key: "novels/animal-farm/scenes/unabridged/ch1_sc1.jpg", category: "scene" },
    ];

    const sentStyleRefsPerBeat: string[][] = [];
    let lastSavedCheckpoint: StoryboardRunCheckpoint | null = null;

    setMockFetch(async (input: any, init?: any) => {
      const url = typeof input === "string" ? input : String(input?.url || "");
      if (url.includes("/api/generate-image")) {
        const body = JSON.parse(String(init?.body || "{}"));
        const styles = (body.referenceImages || [])
          .filter((r: any) => r.role === "style")
          .map((r: any) => r.s3Key);
        sentStyleRefsPerBeat.push(styles);
        return new Response(
          JSON.stringify({
            success: true,
            base64: Buffer.from("fake-jpeg").toString("base64"),
            provider: "gemini",
            model: "gemini-3.1-flash-lite-image",
            appliedReferencesCount: (body.referenceImages || []).length,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("/api/s3/")) {
        return new Response(
          JSON.stringify({ success: true, url: "/api/s3/get?key=uploaded" }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        );
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const summary = await executeBackgroundStoryboardPlan({
      plan,
      overwriteExisting: true,
      modelPreset: "gemini_flash_image",
      enableReferenceGrounding: true,
      styleAnchors: customStyleAnchors,
      retryBaseDelayMs: 0,
      interBeatDelayMs: 0,
      onBeatProgress: () => {},
      onApplyPageBindings: async () => {},
      onCheckpointSaved: (cp) => {
        lastSavedCheckpoint = cp;
      },
    });

    expect(summary.generatedCount).toBe(2);
    // Both Beat 1 and Beat 2 must receive ALL 3 pinned style guide anchors (never overwritten by Beat 1)
    expect(sentStyleRefsPerBeat).toEqual([
      [
        "novels/animal-farm/cover_alt.jpg",
        "novels/animal-farm/chapters/unabridged/chapter_1.jpg",
        "novels/animal-farm/scenes/unabridged/ch1_sc1.jpg",
      ],
      [
        "novels/animal-farm/cover_alt.jpg",
        "novels/animal-farm/chapters/unabridged/chapter_1.jpg",
        "novels/animal-farm/scenes/unabridged/ch1_sc1.jpg",
      ],
    ]);
    expect(lastSavedCheckpoint?.selectedStyleAnchors).toHaveLength(3);
  });

  it("composites multi-layer PNG overlays natively via sharp without external ImageMagick binaries", async () => {
    // 160x90 solid blue opaque Layer 0 base
    const basePng = await sharp({
      create: { width: 160, height: 90, channels: 4, background: { r: 20, g: 40, b: 200, alpha: 1 } },
    })
      .png()
      .toBuffer();

    // Differently sized (80x45) semi-transparent red overlay -> must resize 1:1 to 160x90 and alpha-blend
    const overlayPng = await sharp({
      create: { width: 80, height: 45, channels: 4, background: { r: 220, g: 20, b: 20, alpha: 0.5 } },
    })
      .png()
      .toBuffer();

    const composited = await compositeLayerImages([
      { base64: basePng.toString("base64"), mimeType: "image/png", visible: true },
      { base64: overlayPng.toString("base64"), mimeType: "image/png", visible: true },
    ]);

    expect(composited.mimeType).toBe("image/jpeg");
    const outBuf = Buffer.from(composited.base64, "base64");
    const meta = await sharp(outBuf).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.width).toBe(160);
    expect(meta.height).toBe(90);

    // Center pixel should be blended purple (both red > 80 and blue > 80)
    const { data } = await sharp(outBuf).raw().toBuffer({ resolveWithObject: true });
    const centerIdx = (45 * 160 + 80) * 3;
    expect(data[centerIdx]).toBeGreaterThan(80);
    expect(data[centerIdx + 2]).toBeGreaterThan(80);
  });

  it("classifies 'spawn identify ENOENT' (HTTP 500) as fatal_auth_or_config and halts immediately with 0 retries", async () => {
    const classified = classifyHarnessApiError({
      status: 500,
      message: "HTTP 500: spawn identify ENOENT",
    });
    expect(classified.category).toBe("fatal_auth_or_config");
    expect(classified.retryable).toBe(false);
    expect(classified.haltImmediately).toBe(true);

    const makePage = (idx: number, text: string): StoryPageDescriptor => ({
      chapterIndex: 0,
      sceneIndex: 0,
      pageIndex: idx,
      chapterTitle: "Chapter 1",
      sceneTitle: "Arrival",
      sceneId: "ch1-s0",
      pageKey: `ch1_s0_p${idx}`,
      label: `Ch 1 · P${idx + 1}`,
      speaker: "Narrator",
      text,
    });
    const p0 = makePage(0, "K. arrives at the snowy bridge gate.");
    const p1 = makePage(1, "A lantern bearer steps onto the bridge.");
    const p2 = makePage(2, "K. enters the warm village inn.");

    const plan: BackgroundStoryboardPlan = {
      novelId: "the-castle",
      novelTitle: "The Castle",
      assetFilter: "abridged",
      chapterFilter: "0",
      pacing: "balanced",
      allowLocationReuse: true,
      illustrateActionScenes: true,
      stylePrompt: "Atmospheric winter oil painting",
      createdAt: "2026-12-13T00:00:00.000Z",
      totalPages: 3,
      beats: [
        {
          id: "b0",
          anchorPage: p0,
          coveredPages: [p0],
          decision: "generate",
          changeType: "opening",
          locationName: "Bridge Gate",
          settingKey: "bridge",
          visualKind: "environment",
          plotPoint: "Arrival at the snowy bridge gate.",
          reason: "Opening",
          visualPrompt: "Snowy bridge gate at dusk",
          layerAction: "establish_base",
          baseSettingKey: "bridge",
          layerId: "layer_0_bg",
          layerKind: "background",
          layerLabel: "Base environment",
        },
        {
          id: "b1",
          anchorPage: p1,
          coveredPages: [p1],
          decision: "generate",
          changeType: "action",
          locationName: "Bridge Gate",
          settingKey: "bridge",
          visualKind: "environment",
          plotPoint: "Lantern bearer arrives on the bridge.",
          reason: "Foreground overlay",
          visualPrompt: "Lantern bearer arrives",
          layerAction: "add_layer",
          baseSettingKey: "bridge",
          parentBeatId: "b0",
          layerId: "layer_1_fg",
          layerKind: "foreground",
          layerLabel: "Lantern bearer",
        },
        {
          id: "b2",
          anchorPage: p2,
          coveredPages: [p2],
          decision: "generate",
          changeType: "location",
          locationName: "Village Inn",
          settingKey: "inn",
          visualKind: "environment",
          plotPoint: "Entering the village inn.",
          reason: "New location",
          visualPrompt: "Warm inn parlor",
          layerAction: "establish_base",
          baseSettingKey: "inn",
          layerId: "layer_0_bg",
          layerKind: "background",
          layerLabel: "Inn base",
        },
      ],
    };

    let progressiveStepCalls = 0;
    const savedCheckpoints: StoryboardRunCheckpoint[] = [];
    setMockFetch(async (input: any, init?: any) => {
      const url = typeof input === "string" ? input : String(input?.url || "");
      if (url.includes("/api/nano-banana-layers/progressive-step")) {
        progressiveStepCalls += 1;
        const body = JSON.parse(String(init?.body || "{}"));
        if (progressiveStepCalls === 1) {
          return new Response(
            JSON.stringify({
              compositeUrl: `/api/s3/get?key=${encodeURIComponent(body.baseS3Key)}`,
              layers: [
                {
                  id: "layer_0_bg",
                  kind: "background",
                  label: "Base environment",
                  s3Key: `${body.baseS3Key}.png`,
                  assetUrl: "/api/s3/get?key=base0",
                  mimeType: "image/png",
                  visible: true,
                  editCount: 0,
                  updatedAt: new Date().toISOString(),
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({ error: "spawn identify ENOENT" }),
          { status: 500, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ ok: true, url: "/api/s3/get?key=meta" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const summary = await executeBackgroundStoryboardPlan({
      plan,
      overwriteExisting: true,
      modelPreset: "gemini_nano_banana_3",
      progressiveLayering: true,
      enableDirectorQa: false,
      retryBaseDelayMs: 0,
      interBeatDelayMs: 0,
      onBeatProgress: () => {},
      onApplyPageBindings: async () => {},
      onCheckpointSaved: (cp) => savedCheckpoints.push(cp),
    });

    // Beat 0 succeeded (1 call), Beat 1 hit ENOENT -> 0 retries (1 call), Beat 2 NEVER called!
    expect(progressiveStepCalls).toBe(2);
    expect(summary.halted).toBe(true);
    expect(summary.haltCategory).toBe("fatal_auth_or_config");
    expect(summary.haltedAtBeatId).toBe("b1");
    expect(summary.remainingPendingCount).toBe(1);
    expect(savedCheckpoints[savedCheckpoints.length - 1]?.runStatus).toBe("halted");
  });

  it("halts the circuit breaker immediately after a beat exhausts all 3 transient HTTP 503 retries without advancing to the next beat", async () => {
    const p0: StoryPageDescriptor = {
      chapterIndex: 0,
      sceneIndex: 0,
      pageIndex: 0,
      chapterTitle: "Chapter 1",
      sceneTitle: "Road",
      sceneId: "ch1-s0",
      pageKey: "ch1_s0_p0",
      label: "Ch 1 · P1",
      speaker: "Narrator",
      text: "Snowy road in winter mist.",
    };
    const p1: StoryPageDescriptor = {
      chapterIndex: 0,
      sceneIndex: 0,
      pageIndex: 1,
      chapterTitle: "Chapter 1",
      sceneTitle: "Gate",
      sceneId: "ch1-s0",
      pageKey: "ch1_s0_p1",
      label: "Ch 1 · P2",
      speaker: "Narrator",
      text: "Castle gate towering overhead.",
    };

    const plan: BackgroundStoryboardPlan = {
      novelId: "the-castle",
      novelTitle: "The Castle",
      assetFilter: "abridged",
      chapterFilter: "0",
      pacing: "balanced",
      allowLocationReuse: true,
      illustrateActionScenes: true,
      stylePrompt: "Atmospheric winter oil painting",
      createdAt: "2026-12-13T00:00:00.000Z",
      totalPages: 2,
      beats: [
        {
          id: "b0",
          anchorPage: p0,
          coveredPages: [p0],
          decision: "generate",
          changeType: "opening",
          locationName: "Snowy Road",
          settingKey: "snowy_road",
          visualKind: "environment",
          plotPoint: "Walking along the snowy road.",
          reason: "Opening",
          visualPrompt: "Snowy road in winter mist",
        },
        {
          id: "b1",
          anchorPage: p1,
          coveredPages: [p1],
          decision: "generate",
          changeType: "location",
          locationName: "Castle Gate",
          settingKey: "castle_gate",
          visualKind: "environment",
          plotPoint: "Reaching the towering castle gate.",
          reason: "New location",
          visualPrompt: "Castle gate towering overhead",
        },
      ],
    };

    const calledPrompts: string[] = [];
    setMockFetch(async (input: any, init?: any) => {
      const url = typeof input === "string" ? input : String(input?.url || "");
      if (url.includes("/api/generate-image")) {
        const body = JSON.parse(String(init?.body || "{}"));
        calledPrompts.push(String(body.prompt || ""));
        return new Response(
          JSON.stringify({ error: "Service Unavailable" }),
          { status: 503, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    const summary = await executeBackgroundStoryboardPlan({
      plan,
      overwriteExisting: true,
      modelPreset: "gemini_nano_banana_2",
      progressiveLayering: false,
      enableDirectorQa: false,
      maxRetriesPerBeat: 2, // 3 total attempts
      retryBaseDelayMs: 0,
      interBeatDelayMs: 0,
      onBeatProgress: () => {},
      onApplyPageBindings: async () => {},
    });

    // Beat 0 tried 3 times, exhausted retries -> halted immediately; Beat 1 NEVER called!
    expect(calledPrompts).toHaveLength(3);
    expect(calledPrompts.every((p) => p.includes("Snowy road"))).toBe(true);
    expect(summary.halted).toBe(true);
    expect(summary.haltCategory).toBe("transient_retryable");
    expect(summary.haltedAtBeatId).toBe("b0");
    expect(summary.remainingPendingCount).toBe(1);
    expect(summary.haltReason).toContain("3/3");
  });

  it("enforces narrowly tailored 1:1 per-page beats in both Gemini analysis (with 12-page chunking) and deterministic fallback when pacing='per_page'", async () => {
    // 1. Deterministic fallback with pacing='per_page' must produce a unique 'new' beat for EVERY page
    const fallbackPages: StoryPageInput[] = [
      makePageInput({
        index: 0,
        speaker: "K.",
        text: "K. brushed melted snow from his woolen sleeves beside the glowing stove.",
      }),
      makePageInput({
        index: 1,
        speaker: "Landlord",
        text: "The landlord leaned over the oak counter and whispered nervously about Count Westwest.",
      }),
      makePageInput({
        index: 2,
        text: "A heavy brass key clattered onto the floorboards near the frosted doorway.",
      }),
    ];

    const fallbackResult = buildFallbackTransitionDecisions(
      fallbackPages,
      "Moody oil painting",
      null,
      [],
      "per_page",
      true,
    );

    expect(fallbackResult.decisions).toHaveLength(3);
    expect(fallbackResult.decisions.every((d) => d.decision === "new")).toBe(true);
    expect(fallbackResult.decisions[0].visualPrompt).toContain("brushed melted snow");
    expect(fallbackResult.decisions[1].visualPrompt).toContain("whispered nervously");
    expect(fallbackResult.decisions[2].visualPrompt).toContain("heavy brass key clattered");
    // Distinct prompts per page (never recycled)
    expect(new Set(fallbackResult.decisions.map((d) => d.visualPrompt)).size).toBe(3);

    // 2. Gemini analysis with pacing='per_page': chunks at 12 pages (14 pages -> 2 calls),
    // sends EVERY-PAGE EXACT STORY MATCH instructions, and overrides any mistaken 'hold'/'reuse' to 'new'
    const fourteenPages: StoryPageInput[] = Array.from({ length: 14 }, (_, idx) =>
      makePageInput({
        index: idx,
        speaker: idx % 2 === 0 ? "K." : "Frieda",
        text: `Unique page ${idx} story beat: character examines object #${idx} under the lantern.`,
      }),
    );

    const mockPerPageGen = vi.fn().mockImplementation(async (req: any) => {
      const promptText = String(req.contents || "");
      const matches = Array.from(promptText.matchAll(/\[Page index=(\d+)/g)).map((m) =>
        Number(m[1]),
      );
      return {
        text: JSON.stringify({
          pages: matches.map((pageIdx) =>
            pageIdx === 1
              ? {
                  // Deliberately return a mistaken "hold" with empty prompt to verify server hard-enforces "new"
                  index: pageIdx,
                  decision: "hold",
                  changeType: "hold",
                  visualKind: "environment",
                  settingKey: "bridge_inn_taproom",
                  locationName: "Bridge Inn Taproom",
                  indoorOutdoor: "indoor",
                  timeOfDay: "evening",
                  plotPoint: "",
                  focalVisuals: "",
                  reason: "Model mistakenly tried to hold.",
                  visualPrompt: "",
                }
              : pageIdx === 2
                ? {
                    // Deliberately return a mistaken "reuse" to verify server hard-enforces "new"
                    index: pageIdx,
                    decision: "reuse",
                    changeType: "return_to_location",
                    visualKind: "environment",
                    settingKey: "bridge_inn_taproom",
                    reuseSettingKey: "bridge_inn_taproom",
                    locationName: "Bridge Inn Taproom",
                    indoorOutdoor: "indoor",
                    timeOfDay: "evening",
                    plotPoint: "",
                    focalVisuals: "",
                    reason: "Model mistakenly tried to reuse.",
                    visualPrompt: "",
                  }
                : {
                    index: pageIdx,
                    decision: "new",
                    changeType: pageIdx === 0 ? "opening" : "action_shift",
                    visualKind: "action_illustration",
                    settingKey: `taproom_beat_${pageIdx}`,
                    locationName: "Bridge Inn Taproom",
                    indoorOutdoor: "indoor",
                    timeOfDay: "evening",
                    plotPoint: `Exact story action for page ${pageIdx}.`,
                    focalVisuals: `Object #${pageIdx} catching amber lamplight`,
                    reason: `Tailored beat for page ${pageIdx}.`,
                    visualPrompt: `Close cinematic 16:9 illustration of exact story action for page ${pageIdx}, focusing on object #${pageIdx} beneath the amber tavern lantern, painterly realism, no text.`,
                  },
          ),
        }),
      };
    });

    const analyzed = await analyzeChapterBackgroundTransitions({
      gAI: { models: { generateContent: mockPerPageGen } } as any,
      novelTitle: "The Castle",
      author: "Franz Kafka",
      chapterTitle: "Chapter 1",
      stylePrompt: "Moody oil painting",
      pacing: "per_page",
      allowLocationReuse: true, // should be bypassed automatically in per_page mode
      illustrateActionScenes: true,
      pages: fourteenPages,
      withGeminiRetry: (op) => op(),
    });

    // 14 pages split into chunks of 12 -> 2 Gemini calls (12 + 2)
    expect(mockPerPageGen).toHaveBeenCalledTimes(2);
    const firstSys = String(mockPerPageGen.mock.calls[0][0].config?.systemInstruction || "");
    expect(firstSys).toContain("EVERY-PAGE EXACT STORY MATCH");
    expect(String(mockPerPageGen.mock.calls[0][0].contents || "")).toContain(
      "Holding and location reuse are DISABLED",
    );

    // Every single page decision must be 'new' with a non-empty, page-specific visualPrompt
    expect(analyzed.decisions).toHaveLength(14);
    expect(analyzed.decisions.every((d) => d.decision === "new")).toBe(true);
    expect(analyzed.decisions[1].visualPrompt).toContain("object #1");
    expect(analyzed.decisions[2].visualPrompt).toContain("object #2");

    // Compiling into beats produces exactly 14 1-page beats with 0 held pages
    const descriptors = fourteenPages.map((p) => makeDescriptor(p.index));
    const beats = compileDecisionsIntoBeats(descriptors, analyzed.decisions);
    expect(beats).toHaveLength(14);
    expect(beats.every((b) => b.coveredPages.length === 1 && b.decision === "new")).toBe(true);

    const perPagePlan: BackgroundStoryboardPlan = {
      novelId: "the-castle",
      assetFilter: "abridged",
      chapterFilter: "1",
      pacing: "per_page",
      allowLocationReuse: false,
      illustrateActionScenes: true,
      totalPages: 14,
      beats,
      usedFallbackHeuristic: false,
      analyzedAt: new Date().toISOString(),
    };
    const stats = summarizeStoryboardPlan(perPagePlan, false);
    expect(stats.imagesToGenerate).toBe(14);
    expect(stats.heldPagesCount).toBe(0);
    expect(stats.returningLocationReuses).toBe(0);
  });

  it("uses ThinkingLevel.LOW, falls back cleanly when a Gemini chunk stalls past chunkTimeoutMs, and aborts immediately on signal", async () => {
    const pages: StoryPageInput[] = [
      makePageInput({ index: 0, text: "They entered the warm Bridge Inn taproom out of the snow." }),
      makePageInput({ index: 1, text: "The landlord set down a smoking mug of ale." }),
    ];

    // 1. Verify ThinkingLevel.LOW is passed on normal calls
    const mockFastGen = vi.fn().mockResolvedValue({
      text: JSON.stringify({
        pages: [
          {
            index: 0,
            decision: "new",
            changeType: "opening",
            visualKind: "environment",
            settingKey: "bridge_inn",
            locationName: "Bridge Inn",
            indoorOutdoor: "indoor",
            timeOfDay: "evening",
            plotPoint: "Arriving in the taproom.",
            reason: "Opening scene.",
            visualPrompt: "Warm lamplit taproom interior.",
          },
          {
            index: 1,
            decision: "hold",
            changeType: "hold",
            visualKind: "environment",
            settingKey: "bridge_inn",
            locationName: "Bridge Inn",
            indoorOutdoor: "indoor",
            timeOfDay: "evening",
            plotPoint: "",
            reason: "Same room.",
            visualPrompt: "",
          },
        ],
      }),
    });

    await analyzeChapterBackgroundTransitions({
      gAI: { models: { generateContent: mockFastGen } } as any,
      novelTitle: "The Castle",
      pages,
      withGeminiRetry: (op) => op(),
    });
    expect(mockFastGen.mock.calls[0][0].config?.thinkingConfig).toEqual({
      thinkingLevel: ThinkingLevel.LOW,
    });

    // 2. Stalled Gemini promise times out cleanly via chunkTimeoutMs and falls back instead of hanging forever
    const mockHangingGen = vi.fn().mockImplementation(() => new Promise(() => {}));
    const timedOutResult = await analyzeChapterBackgroundTransitions({
      gAI: { models: { generateContent: mockHangingGen } } as any,
      novelTitle: "The Castle",
      pages,
      withGeminiRetry: (op) => op(),
      chunkTimeoutMs: 40,
    });
    expect(timedOutResult.usedFallbackHeuristic).toBe(true);
    expect(timedOutResult.decisions).toHaveLength(2);
    expect(timedOutResult.decisions[0].decision).toBe("new");

    // 3. Aborting via AbortSignal stops immediately with AbortError instead of hanging or falling back
    const ac = new AbortController();
    const abortPromise = analyzeChapterBackgroundTransitions({
      gAI: { models: { generateContent: mockHangingGen } } as any,
      novelTitle: "The Castle",
      pages,
      withGeminiRetry: (op) => op(),
      chunkTimeoutMs: 10_000,
      signal: ac.signal,
    });
    setTimeout(() => ac.abort(), 20);
    await expect(abortPromise).rejects.toMatchObject({ name: "AbortError" });
  });

  it("chunks large chapters into fast single-Gemini-call client slices and chains activeState + progress across slices", async () => {
    const twentyFivePages = Array.from({ length: 25 }, (_, idx) => ({
      characterId: idx % 2 === 0 ? "narrator" : "k",
      text: `Page ${idx + 1} action unfolds carefully inside the snowy inn.`,
    }));

    const mockNovel = {
      id: "the-castle",
      title: "The Castle",
      author: "Franz Kafka",
      characters: {
        narrator: { name: "Narrator", description: "Narrator" },
        k: { name: "K.", description: "Land surveyor in worn dark wool coat" },
      },
      chapters: [
        {
          id: "ch-1",
          title: "Chapter 1: Arrival",
          scenes: [
            {
              id: "ch1-s1",
              title: "The Bridge Inn",
              backgroundDescription: "Lamplit village inn taproom",
              dialogue: twentyFivePages,
            },
          ],
        },
      ],
    } as any;

    const progressUpdates: Array<{ currentChapter: number; totalChapters: number; chapterTitle: string }> = [];
    const seenSliceSizes: number[] = [];
    const seenInitialActiveStates: Array<any> = [];

    setMockFetch(async (_url, init) => {
      const body = JSON.parse(String(init?.body || "{}"));
      const reqPages = Array.isArray(body.pages) ? body.pages : [];
      seenSliceSizes.push(reqPages.length);
      seenInitialActiveStates.push(body.initialActiveState);
      const lastPage = reqPages[reqPages.length - 1];
      return new Response(
        JSON.stringify({
          success: true,
          usedFallbackHeuristic: false,
          decisions: reqPages.map((p: any) => ({
            index: p.index,
            decision: "new",
            changeType: p.index === 0 ? "opening" : "action_shift",
            visualKind: "action_illustration",
            settingKey: `slice_beat_${p.index}`,
            locationName: "Bridge Inn Taproom",
            indoorOutdoor: "indoor",
            timeOfDay: "evening",
            plotPoint: `Moment ${p.index + 1}`,
            reason: `Tailored page ${p.index + 1}`,
            visualPrompt: `Tailored prompt for page ${p.index + 1}.`,
          })),
          finalActiveState: {
            settingKey: `slice_beat_${lastPage.index}`,
            locationName: "Bridge Inn Taproom",
            visualKind: "action_illustration",
            indoorOutdoor: "indoor",
            timeOfDay: "evening",
            visualSummary: `End of slice at page ${lastPage.index}`,
          },
          knownLocations: [],
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    });

    const plan = await analyzeNovelBackgroundStoryboard({
      novelId: "the-castle",
      novelTitle: "The Castle",
      author: "Franz Kafka",
      novelData: mockNovel,
      assetFilter: "abridged",
      chapterFilter: "1",
      stylePrompt: "Moody oil painting",
      pacing: "per_page",
      allowLocationReuse: false,
      illustrateActionScenes: true,
      existingAssets: [],
      existingPageOverrides: {},
      onProgress: (info) => progressUpdates.push(info),
    });

    // 25 pages in per_page mode -> 3 client HTTP slices (12 + 12 + 1)
    expect(seenSliceSizes).toEqual([12, 12, 1]);
    expect(seenInitialActiveStates[0]).toBeNull();
    expect(seenInitialActiveStates[1]?.settingKey).toBe("slice_beat_11");
    expect(seenInitialActiveStates[2]?.settingKey).toBe("slice_beat_23");

    // Progressive slice-by-slice UI progress reported
    expect(progressUpdates).toEqual([
      { currentChapter: 1, totalChapters: 3, chapterTitle: "Chapter 1: Arrival (Pages 1–12 of 25)" },
      { currentChapter: 2, totalChapters: 3, chapterTitle: "Chapter 1: Arrival (Pages 13–24 of 25)" },
      { currentChapter: 3, totalChapters: 3, chapterTitle: "Chapter 1: Arrival (Pages 25–25 of 25)" },
    ]);

    expect(plan.totalPages).toBe(25);
    expect(plan.beats).toHaveLength(25);

    // Verify per-slice client timeout rejects cleanly when a slice HTTP call stalls
    setMockFetch(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
          });
        }),
    );

    await expect(
      analyzeNovelBackgroundStoryboard({
        novelId: "the-castle",
        novelTitle: "The Castle",
        novelData: mockNovel,
        assetFilter: "abridged",
        chapterFilter: "1",
        stylePrompt: "Moody oil painting",
        pacing: "per_page",
        allowLocationReuse: false,
        illustrateActionScenes: true,
        existingAssets: [],
        existingPageOverrides: {},
        sliceTimeoutMs: 40,
      }),
    ).rejects.toMatchObject({ name: "TimeoutError" });
  });
  });
});



