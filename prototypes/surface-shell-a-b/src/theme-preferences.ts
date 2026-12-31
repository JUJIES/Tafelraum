export type Theme = "light" | "dark";

export const canvasBackgrounds: Record<Theme, string> = {
  light: "#efe8da",
  dark: "#27292c",
};

export function isTheme(value: string | null): value is Theme {
  return value === "light" || value === "dark";
}

// Room receives a literal background, including from older scenes. Leave
// the scene colour alone and choose only the surrounding controls.
export function roomTheme(background?: string): Theme {
  const color = background?.toLowerCase();
  return color === canvasBackgrounds.dark || color === "#2b2726" || color === "#162a42" ? "dark" : "light";
}
