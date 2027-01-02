export const rollerColors = ["#2d695c", "#336e94", "#ac5841", "#b79f78", "#41474e", "#e5dcc7"];
export const rollerFabrics = [
  { pitch: 4, thickness: 0.86 },
  { pitch: 6, thickness: 1.06 },
  { pitch: 0, thickness: 0.62 },
];
export type RollerFinish = { color: number; fabric: number };
export function rollerFinish(value?: Partial<RollerFinish> | null): RollerFinish {
  const valid = (index: number | undefined, size: number) =>
    typeof index === "number" && Number.isInteger(index) && index >= 0 && index < size ? index : 0;
  return { color: valid(value?.color, rollerColors.length), fabric: valid(value?.fabric, rollerFabrics.length) };
}
