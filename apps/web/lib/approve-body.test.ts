import { describe, expect, it } from "vitest";
import { approveBody } from "./approve-body";

describe("approveBody", () => {
  it("renvoie un corps vide hors cadrage", () => {
    expect(approveBody({})).toEqual({});
  });

  it("regroupe la direction et les réponses du cadrage", () => {
    expect(approveBody({ family: "editorial", a_voix: "Non", a_duree: "15 s", other: 3 })).toEqual({
      cadrage: { family: "editorial", answers: { voix: "Non", duree: "15 s" } },
    });
  });
});
