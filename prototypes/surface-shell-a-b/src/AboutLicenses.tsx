import { useEffect, useState } from "react";
import { t } from "./i18n";

export type LicenseView = "Lizenz" | "Drittanbieter-Lizenzen";

// Only enumerate shipped notices. Read the selected original from the local app server.
const notices = Object.keys(import.meta.glob([
  "/public/licenses/**/{LICENSE,LICENSE_*,COPYING,*.txt}",
  "!/public/licenses/tafelraum/**",
])).sort().map(path => path.slice("/public/licenses/".length));

export function AboutLicenses({ view }: { view: LicenseView }) {
  const project = view === "Lizenz";
  const [file, setFile] = useState(project ? "tafelraum/LICENSE" : notices[0]);
  return <>
    {project ? <span>Tafelraum · GPL-3.0-or-later</span> :
      <select aria-label={t("Lizenz auswählen")} value={file} onChange={event => setFile(event.target.value)}>
        {notices.map(path => <option key={path} value={path}>{path.replace(/\/(LICENSE|License)(\.txt)?$/, "").replaceAll("/", " › ")}</option>)}
      </select>}
    <LicenseText key={file} file={file}/>
  </>;
}

function LicenseText({ file }: { file: string }) {
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/licenses/" + file, { signal: controller.signal }).then(response => {
      if (!response.ok || response.headers.get("content-type")?.includes("text/html")) throw new Error();
      return response.text();
    }).then(value => {
      if (!controller.signal.aborted) setText(value);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [file]);
  if (failed) return <p role="alert">{t("Lizenzen konnten nicht geöffnet werden")}</p>;
  return <pre tabIndex={0} aria-label={file} aria-busy={text === null}>{text ?? "…"}</pre>;
}
