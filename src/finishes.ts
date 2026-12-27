export const finishes = [
  "Kaya",
  "Hinoki",
  "Walnut",
  "Archival Paper",
  "Celadon",
  "Basalt",
  "Indigo",
  "Manaburn",
] as const;
export type Finish = (typeof finishes)[number];

export const stoneStyles = [
  { id: "classic", name: "Classic", sub: "Slate & Clamshell" },
  { id: "matte", name: "Matte", sub: "Obsidian & Alabaster" },
  { id: "manaburn", name: "Manaburn", sub: "Vermilion Accent" },
] as const;
export type StoneStyle = (typeof stoneStyles)[number]["id"];

export const rooms = [
  { id: "paper", name: "Paper" },
  { id: "tatami", name: "Tatami" },
  { id: "clay", name: "Clay wall" },
  { id: "aizome", name: "Indigo cloth" },
  { id: "manaburn", name: "Manaburn" },
  { id: "sumi", name: "Ink wash" },
] as const;
