import assert from "node:assert/strict";
import test from "node:test";
import type { RichTextLayout } from "./rich-text.ts";
import { bulletSelection, richTextCaretRect, richTextOffsetAtPoint, richTextParagraphRange, richTextSelectionRects, richTextWordRange, transformBulletedLines } from "./rich-text-selection.ts";

const style = { color: "#ffffff", fontFamily: 6, fontSize: 28, underline: false, strike: false };
const layout: RichTextLayout = {
  width: 120, height: 60,
  lines: [
    { start: 0, end: 4, x: 40, y: 0, width: 40, height: 30, align: "center",
      chars: [..."Wort"].map((value, index) => ({ value, style, width: 10, start: index, end: index + 1 })) },
    { start: 5, end: 9, x: 0, y: 30, width: 40, height: 30, align: "left",
      chars: [..."Text"].map((value, index) => ({ value, style, width: 10, start: index + 5, end: index + 6 })) },
  ],
};

test("pointer hit testing follows the displayed alignment on each line", () => {
  assert.equal(richTextOffsetAtPoint(layout, 56, 12), 2);
  assert.equal(richTextOffsetAtPoint(layout, 16, 42), 7);
  assert.equal(richTextOffsetAtPoint(layout, 90, 42), 9);
});

test("a multi-line selection highlights only displayed glyphs", () => {
  assert.deepEqual(richTextSelectionRects(layout, 2, 7), [
    { x: 60, y: 0, width: 20, height: 30 },
    { x: 0, y: 30, width: 20, height: 30 },
  ]);
  assert.deepEqual(richTextCaretRect(layout, 6), { x: 10, y: 30, width: 1.5, height: 30 });
});

test("Alt-double click can still select a word around the visible hit", () => {
  assert.deepEqual(richTextWordRange("• Motoren\n• Antrieb", 5), { start: 2, end: 9 });
  assert.deepEqual(richTextWordRange("• Motoren\n• Antrieb", 15), { start: 12, end: 19 });
});

test("double click selects the authored paragraph including its bullet and wrapped content", () => {
  const text = "Titel\n• Ein längerer Aufzählungspunkt mit Umbruch\n• Zweiter Punkt";
  assert.deepEqual(richTextParagraphRange(text, text.indexOf("längerer") + 3), {
    start: 6, end: text.indexOf("\n", 6),
  });
  assert.equal(text.slice(...Object.values(richTextParagraphRange(text, text.indexOf("Umbruch")))).startsWith("• "), true);
  assert.deepEqual(richTextParagraphRange(text, text.indexOf("Zweiter")), {
    start: text.lastIndexOf("\n") + 1, end: text.length,
  });
  assert.deepEqual(richTextParagraphRange(text, text.indexOf("\n")), { start: 0, end: 5 });
  assert.deepEqual(richTextParagraphRange("\nText", 0), { start: 0, end: 0 });
});

test("bullets leave the unselected next paragraph alone", () => {
  assert.deepEqual(transformBulletedLines("Eins\nZwei", 0, 5), {
    blockStart: 0, blockEnd: 4, replacement: "• Eins",
  });
});

test("bullets preserve existing markers, indentation and blank lines in a mixed range", () => {
  const mixed = "  • Eins\n\n  Zwei";
  const marked = "  • Eins\n\n  • Zwei";
  assert.deepEqual(transformBulletedLines(mixed, 0, mixed.length), {
    blockStart: 0, blockEnd: mixed.length, replacement: marked,
  });
  assert.equal(transformBulletedLines(marked, 0, marked.length).replacement, "  Eins\n\n  Zwei");
});

test("a caret on an empty first line produces a valid empty replacement range", () => {
  assert.deepEqual(transformBulletedLines("\nZwei", 0, 0), {
    blockStart: 0, blockEnd: 0, replacement: "",
  });
  assert.deepEqual(transformBulletedLines("\nZwei", 1, 1), {
    blockStart: 1, blockEnd: 5, replacement: "• Zwei",
  });
});

test("bullet status and toggling use exactly the same written paragraphs", () => {
  const value = "• Eins\nZwei\n";
  assert.equal(bulletSelection(value).active, false);
  assert.equal(bulletSelection(value, 3, 3).active, true);
  assert.equal(bulletSelection(value, 0, 7).active, true);
  assert.equal(bulletSelection(value, 7, 7).active, false);
  assert.equal(bulletSelection("\n   ").active, false);
  const marked = transformBulletedLines(value);
  assert.deepEqual(marked, { blockStart: 0, blockEnd: value.length, replacement: "• Eins\n• Zwei\n" });
  assert.equal(bulletSelection(marked.replacement).active, true);
  assert.equal(transformBulletedLines(marked.replacement).replacement, "Eins\nZwei\n");
});
