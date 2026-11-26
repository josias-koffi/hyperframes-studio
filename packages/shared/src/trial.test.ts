import { describe, expect, it } from "vitest";
import { trialStoryboard, type Storyboard } from "./storyboard";

const scene = (id: string, duration: number) => ({ id, title: id, block: "ed-title", duration, props: {}, voiceover: "", transition: "cut" as const, variables: {} });
const board = (durations: number[], overlays: Storyboard["overlays"] = []): Storyboard => ({
  version: 1,
  title: "T",
  audio: { voice: true, music: null },
  scenes: durations.map((d, i) => scene(`s${i + 1}`, d)),
  overlays,
});

describe("trialStoryboard", () => {
  it("garde les premières scènes jusqu'à environ 15 s", () => {
    const out = trialStoryboard(board([4, 5, 4, 6, 8]));
    expect(out.storyboard.scenes.map((s) => s.id)).toEqual(["s1", "s2", "s3", "s4"]);
    expect(out.duration).toBe(19);
    expect(out.whole).toBe(false);
  });

  it("compte la voix, qui allonge une scène", () => {
    const out = trialStoryboard(board([3, 3, 3, 3, 3, 3]), { voices: [{ frame: 1, path: "v1.mp3", duration_s: 14 }] });
    expect(out.storyboard.scenes.map((s) => s.id)).toEqual(["s1", "s2"]);
  });

  it("dit quand la vidéo entière tient dans l'essai", () => {
    expect(trialStoryboard(board([4, 4])).whole).toBe(true);
  });

  it("garde les surimpressions qui commencent dans l'essai, coupées à sa fin", () => {
    const out = trialStoryboard(
      board([8, 8, 8], [
        { id: "o1", block: "captions", from: "s1", to: "s3", props: {} },
        { id: "o2", block: "lower-third", from: "s3", to: "s3", props: {} },
      ]),
    );
    expect(out.storyboard.overlays).toEqual([{ id: "o1", block: "captions", from: "s1", to: "s2", props: {} }]);
  });
});
