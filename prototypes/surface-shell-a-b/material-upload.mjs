export const wordDocumentImportHint = "Word-Dateien bitte als PDF speichern und importieren.";

export function isDocxFileName(fileName) {
  return fileName.trim().toLowerCase().endsWith(".docx");
}
