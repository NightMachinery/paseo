import { expect, it } from "vitest";
import { hearablesOfCard, soundsOf } from "./sounds.js";

const named = (source: string, mode: "hidden" | "blank") =>
  soundsOf(hearablesOfCard(source, { language: "de", mode })).map(({ text, speed }) =>
    speed === "slow" ? text : `${text} (1x)`,
  );

it("takes a sentence and its words slowly, and then the sentence at natural speed", () => {
  expect(named("Der | Zug, | der | fährt.\n-\nthe | train | that | goes\n= x", "hidden")).toEqual([
    "Der Zug, der fährt.",
    "Der",
    "Zug",
    "der",
    "fährt",
    "Der Zug, der fährt. (1x)",
  ]);
});

it("takes every sentence of an exercise, without its brackets", () => {
  const source = "Ich | gehe | mit | mein[em] | Hund.\n\nJa!";
  expect(named(`${source}\n= Yes!`, "blank")[0]).toBe("Ich gehe mit meinem Hund.");
  const two = named("[Ja], | gern.\n= Yes\n\nNein, | [danke].\n= No", "blank");
  expect(two.slice(0, 4)).toEqual(["Ja, gern.", "Ja", "gern", "Nein, danke."]);
  expect(two.slice(-2)).toEqual(["Ja, gern. (1x)", "Nein, danke. (1x)"]);
});

it("asks for nothing on an empty card, and says one word only slowly", () => {
  expect(named("", "hidden")).toEqual([]);
  expect(named("Hallo!\n-\nhi", "hidden")).toEqual(["Hallo!", "Hallo"]);
});
