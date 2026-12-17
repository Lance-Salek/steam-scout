// Choices offered by the guided advisor. Values are Steam user-tag names, so the
// server can use them directly for tag-based matching when AI is unavailable.

import type { GuidedAnswers } from "./types.js";

export const GENRE_OPTIONS = [
  "Action",
  "RPG",
  "Strategy",
  "Simulation",
  "Adventure",
  "Puzzle",
  "Platformer",
  "Shooter",
  "Survival",
  "Horror",
  "Racing",
  "Sports",
  "Fighting",
  "Card Game",
  "City Builder",
  "Visual Novel",
] as const;

export const ELEMENT_OPTIONS = [
  "Open World",
  "Story Rich",
  "Exploration",
  "Roguelike",
  "Souls-like",
  "Metroidvania",
  "Deckbuilding",
  "Turn-Based Tactics",
  "Crafting",
  "Base Building",
  "Sandbox",
  "Management",
  "Choices Matter",
  "Loot",
  "Stealth",
  "Co-op",
  "PvP",
  "Atmospheric",
  "Pixel Graphics",
  "Great Soundtrack",
] as const;

export const PLAYER_OPTIONS = [
  { value: "solo", label: "Solo" },
  { value: "multiplayer", label: "With friends or online" },
  { value: "either", label: "Either is fine" },
] as const;

export const PACE_OPTIONS = [
  { value: "relaxed", label: "Relaxed" },
  { value: "balanced", label: "Somewhere in between" },
  { value: "intense", label: "Intense and challenging" },
  { value: "any", label: "No preference" },
] as const;

export const BUDGET_OPTIONS = [
  { value: 0, label: "Free only" },
  { value: 10, label: "Under $10" },
  { value: 20, label: "Under $20" },
  { value: 40, label: "Under $40" },
  { value: null, label: "Any price" },
] as const;

/** Turns guided answers into the plain-language request sent to the advisor. */
export function describeAnswers(answers: GuidedAnswers): string {
  const lines = [
    answers.genres.length ? `Genres I like: ${answers.genres.join(", ")}.` : "",
    answers.elements.length ? `Gameplay I enjoy: ${answers.elements.join(", ")}.` : "",
    answers.players === "solo"
      ? "I mostly play solo."
      : answers.players === "multiplayer"
        ? "I want something to play with friends or online."
        : "",
    answers.pace === "relaxed"
      ? "I prefer relaxed, low-pressure games."
      : answers.pace === "intense"
        ? "I like intense, challenging games."
        : answers.pace === "balanced"
          ? "I like a mix of calm and intense moments."
          : "",
    answers.maxPriceDollars === 0
      ? "It has to be free to play."
      : answers.maxPriceDollars !== null
        ? `My budget is under $${answers.maxPriceDollars}.`
        : "",
    answers.likedGames.trim() ? `Games I've enjoyed: ${answers.likedGames.trim()}.` : "",
  ];
  return lines.filter(Boolean).join("\n");
}
