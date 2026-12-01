import { memo, useLayoutEffect, useRef } from "react";
import type { InteractiveHtmlTextAnnotation, MaterialTextFormatting } from "./interactive-html-annotations";
import { drawRichTextBitmap, layoutRichText, richTextFont } from "./rich-text";

type AnnotationText = Pick<InteractiveHtmlTextAnnotation, "color" | "fontSize" | "lineHeight" | "text" | "textAlign" | "width">;

const FormattedText = memo(function FormattedText({ formatting, width, lineHeight, className }: {
  formatting: MaterialTextFormatting; width: number; lineHeight: number; className: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const target = canvas.current;
    if (!target) return;
    let active = true;
    const paint = () => {
      if (!active) return;
      const layout = layoutRichText(formatting.document, width, formatting.wrap, lineHeight);
      drawRichTextBitmap(target, layout, lineHeight);
    };
    paint();
    // Room is a separate document and can receive the note before its fonts load.
    const fonts = new Set(formatting.document.runs.map(run => richTextFont(run.style)));
    const missing = [...fonts].filter(font => !document.fonts.check(font));
    if (missing.length) void Promise.allSettled(missing.map(font => document.fonts.load(font))).then(paint);
    document.fonts.addEventListener("loadingdone", paint);
    return () => {
      active = false;
      document.fonts.removeEventListener("loadingdone", paint);
    };
  }, [formatting, width, lineHeight]);
  return <canvas ref={canvas} role="img" aria-label={formatting.document.text} className={className}
    style={{ display: "block" }}>{formatting.document.text}</canvas>;
}, (before, after) =>
  // Room frames clone the document even when only the camera or other ink changed.
  before.formatting.revision === after.formatting.revision && before.formatting.wrap === after.formatting.wrap
  && before.width === after.width && before.lineHeight === after.lineHeight && before.className === after.className);

export function MaterialAnnotationText({ annotation, formatting, className }: {
  annotation: AnnotationText; formatting?: MaterialTextFormatting; className: string;
}) {
  if (formatting) return <FormattedText formatting={formatting} width={annotation.width}
    lineHeight={annotation.lineHeight} className={className}/>;
  return <div className={className} style={{ color: annotation.color, fontSize: annotation.fontSize,
    lineHeight: annotation.lineHeight, textAlign: annotation.textAlign }}>{annotation.text}</div>;
}
