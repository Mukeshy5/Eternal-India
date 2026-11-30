import { useEffect, useState } from "react";
import { api } from "../api";

export default function LetterMark({ imageId, apiBase, alt, className = "" }) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    api(`${apiBase}/letters/images/${imageId}`, { signal: controller.signal }).then((result) => {
      if (!controller.signal.aborted) setResult({ id: imageId, src: result.dataUrl });
    }).catch(() => { if (!controller.signal.aborted) setResult({ id: imageId, failed: true }); });
    return () => controller.abort();
  }, [imageId, apiBase]);
  const current = result?.id === imageId ? result : null;
  return current?.failed
    ? <span className="letter-company-mark-status" role="alert">{alt} could not be loaded.</span>
    : current
      ? <img className={`letter-company-mark-image ${className}`} src={current.src} alt={alt} onError={() => setResult({ id: imageId, failed: true })} />
      : <span className="letter-company-mark-status" role="status">{`Loading ${alt.toLowerCase()}…`}</span>;
}
