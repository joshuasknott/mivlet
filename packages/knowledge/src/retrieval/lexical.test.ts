import { describe, expect, it } from "vitest";
import { tokenize } from "./lexical";

describe("tokenize", () => {
  it("keeps ASCII behavior: lowercases, splits on punctuation, drops 1-char noise", () => {
    expect(tokenize("A Launch-plan, v2 x")).toEqual(["launch", "plan", "v2"]);
  });

  it("splits Japanese into overlapping character bigrams", () => {
    expect(tokenize("東京会議")).toEqual(["東京", "京会", "会議"]);
  });

  it("keeps the katakana prolonged sound mark inside a bigram run", () => {
    expect(tokenize("コーヒー")).toEqual(["コー", "ーヒ", "ヒー"]);
  });

  it("keeps a lone CJK character as a token", () => {
    expect(tokenize("京")).toEqual(["京"]);
  });

  it("splits mixed-script words at the script boundary", () => {
    expect(tokenize("Q3予算review")).toEqual(["q3", "予算", "review"]);
  });

  it("keeps a single digit attached to CJK text", () => {
    expect(tokenize("第4四半期")).toEqual(["第", "4", "四半", "半期"]);
  });

  it("lowercases non-Latin cased scripts", () => {
    expect(tokenize("ОТЧЁТ")).toEqual(["отчёт"]);
  });

  it("matches composed and decomposed spellings", () => {
    expect(tokenize("cafe\u0301")).toEqual(tokenize("café"));
    expect(tokenize("\u1100\u1161\u1100\u1161")).toEqual(tokenize("가가"));
  });

  it("keeps combining marks inside a word", () => {
    expect(tokenize("बजट समीक्षा")).toEqual(["बजट", "समीक्षा"]);
  });
});
