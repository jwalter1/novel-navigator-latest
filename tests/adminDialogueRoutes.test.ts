import { describe, expect, it } from "vitest";
import {
  applyDialogueBlockCorrection,
  applyDialogueBlockCorrectionsBatch,
  DialogueCorrectionValidationError,
} from "../server/adminDialogueRoutes";
import type { Chapter, Character } from "../src/types";

const SAMPLE_CHARACTERS: Record<string, Character> = {
  elizabeth: { id: "elizabeth", name: "Elizabeth Bennet", color: "#c8a97e" },
  darcy: { id: "darcy", name: "Mr. Darcy", color: "#5b7c99" },
};

function makeSampleChapters(): Chapter[] {
  return [
    {
      id: 1,
      title: "Chapter 1",
      scenes: [
        {
          id: "ch1-s1",
          title: "Longbourn",
          background: "/bg.jpg",
          dialogue: [
            {
              text: "It is a truth universally acknowledged.",
            },
            {
              characterId: "elizabeth",
              text: "He is tolerable, I suppose.",
              emotion: "amused",
              modernText: "He seems okay, I guess.",
            },
          ],
        },
      ],
    },
  ];
}

describe("applyDialogueBlockCorrection", () => {
  it("reassigns a dialogue block to another character and corrects its text immutably", () => {
    const original = makeSampleChapters();
    const { updatedChapters, updatedLine, previousLine } =
      applyDialogueBlockCorrection(original, SAMPLE_CHARACTERS, {
        chapterIndex: 0,
        sceneIndex: 0,
        dialogueIndex: 1,
        characterId: "darcy",
        text: "  She is tolerable, but not handsome enough to tempt me.  ",
        emotion: "cold",
      });

    expect(updatedLine).toEqual({
      characterId: "darcy",
      text: "She is tolerable, but not handsome enough to tempt me.",
      emotion: "cold",
      modernText: "He seems okay, I guess.",
    });
    expect(previousLine.characterId).toBe("elizabeth");
    // Input array was not mutated
    expect(original[0].scenes[0].dialogue[1].characterId).toBe("elizabeth");
    expect(updatedChapters[0].scenes[0].dialogue[1]).toEqual(updatedLine);
  });

  it("reassigns a character block to Narrator (omits characterId) for null or 'narrator'", () => {
    const chapters = makeSampleChapters();
    const resNull = applyDialogueBlockCorrection(chapters, SAMPLE_CHARACTERS, {
      chapterIndex: 0,
      sceneIndex: 0,
      dialogueIndex: 1,
      characterId: null,
      text: "So spoke Mr. Darcy.",
      emotion: null,
      modernText: "",
    });
    expect(resNull.updatedLine).toEqual({ text: "So spoke Mr. Darcy." });
    expect("characterId" in resNull.updatedLine).toBe(false);
    expect("emotion" in resNull.updatedLine).toBe(false);
    expect("modernText" in resNull.updatedLine).toBe(false);

    const resNarratorStr = applyDialogueBlockCorrection(chapters, SAMPLE_CHARACTERS, {
      chapterIndex: 0,
      sceneIndex: 0,
      dialogueIndex: 1,
      characterId: "narrator",
      text: "Narrative line.",
    });
    expect("characterId" in resNarratorStr.updatedLine).toBe(false);
  });

  it("reassigns a narrator block to a character", () => {
    const chapters = makeSampleChapters();
    const { updatedLine } = applyDialogueBlockCorrection(chapters, SAMPLE_CHARACTERS, {
      chapterIndex: 0,
      sceneIndex: 0,
      dialogueIndex: 0,
      characterId: "elizabeth",
      text: "A corrected opening quote.",
    });
    expect(updatedLine.characterId).toBe("elizabeth");
    expect(updatedLine.text).toBe("A corrected opening quote.");
  });

  it("rejects unknown characterId values not in the book's cast", () => {
    const chapters = makeSampleChapters();
    expect(() =>
      applyDialogueBlockCorrection(chapters, SAMPLE_CHARACTERS, {
        chapterIndex: 0,
        sceneIndex: 0,
        dialogueIndex: 0,
        characterId: "ghost-character",
        text: "Valid text",
      }),
    ).toThrow(DialogueCorrectionValidationError);
  });

  it("rejects empty text and out-of-range indices", () => {
    const chapters = makeSampleChapters();
    expect(() =>
      applyDialogueBlockCorrection(chapters, SAMPLE_CHARACTERS, {
        chapterIndex: 0,
        sceneIndex: 0,
        dialogueIndex: 0,
        characterId: null,
        text: "   ",
      }),
    ).toThrow(DialogueCorrectionValidationError);

    expect(() =>
      applyDialogueBlockCorrection(chapters, SAMPLE_CHARACTERS, {
        chapterIndex: 5,
        sceneIndex: 0,
        dialogueIndex: 0,
        characterId: null,
        text: "Valid text",
      }),
    ).toThrow(DialogueCorrectionValidationError);
  });
});

describe("applyDialogueBlockCorrectionsBatch", () => {
  it("applies multiple dialogue edits atomically in one batch", () => {
    const original = makeSampleChapters();
    const { updatedChapters, applied } = applyDialogueBlockCorrectionsBatch(
      original,
      SAMPLE_CHARACTERS,
      [
        {
          chapterIndex: 0,
          sceneIndex: 0,
          dialogueIndex: 0,
          characterId: "elizabeth",
          text: "First line assigned to Elizabeth.",
        },
        {
          chapterIndex: 0,
          sceneIndex: 0,
          dialogueIndex: 1,
          characterId: "darcy",
          text: "Second line reassigned to Darcy.",
          emotion: "reserved",
        },
      ],
    );

    expect(applied).toHaveLength(2);
    expect(updatedChapters[0].scenes[0].dialogue[0]).toEqual({
      characterId: "elizabeth",
      text: "First line assigned to Elizabeth.",
    });
    expect(updatedChapters[0].scenes[0].dialogue[1]).toMatchObject({
      characterId: "darcy",
      text: "Second line reassigned to Darcy.",
      emotion: "reserved",
    });
    // Input remains untouched
    expect(original[0].scenes[0].dialogue[0].characterId).toBeUndefined();
    expect(original[0].scenes[0].dialogue[1].characterId).toBe("elizabeth");
  });

  it("rejects empty batches or batches containing an invalid edit without mutating input", () => {
    const original = makeSampleChapters();
    expect(() =>
      applyDialogueBlockCorrectionsBatch(original, SAMPLE_CHARACTERS, []),
    ).toThrow(DialogueCorrectionValidationError);

    expect(() =>
      applyDialogueBlockCorrectionsBatch(original, SAMPLE_CHARACTERS, [
        {
          chapterIndex: 0,
          sceneIndex: 0,
          dialogueIndex: 0,
          characterId: "darcy",
          text: "Valid first edit",
        },
        {
          chapterIndex: 0,
          sceneIndex: 0,
          dialogueIndex: 1,
          characterId: "unknown-char",
          text: "Invalid second edit",
        },
      ]),
    ).toThrow(DialogueCorrectionValidationError);

    expect(original[0].scenes[0].dialogue[0].characterId).toBeUndefined();
  });
});
