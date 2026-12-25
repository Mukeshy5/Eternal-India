import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { api, apiAssetUrl, apiUrl } from "../api";
import "./PublicDecorations.css";

const DecorationRenderer = lazy(() => import("./DecorationRenderer"));
const empty = { enabled: false, decorations: [], settings: {} };
export default function PublicDecorations({ enabled = true }) {
  const { pathname } = useLocation();
  const [state, setState] = useState(empty);
  const [hiddenFor, setHiddenFor] = useState("");
  const [playing, setPlaying] = useState(false);
  const [playingFor, setPlayingFor] = useState("");
  const [musicError, setMusicError] = useState("");
  const [volume, setVolume] = useState(50);
  const audio = useRef(null);
  const video = useRef(null);
  const decoration = state.enabled ? state.decorations[0] : null;
  const eligible = enabled && decoration && (decoration.displayPosition !== "homepage" || pathname === "/");
  const hidden = eligible && hiddenFor === decoration.id;
  const showMusic = eligible && !hidden && state.settings.musicEnabled && decoration.musicEnabled && decoration.musicUrl;
  const showVideo = eligible && !hidden && decoration.videoEnabled && decoration.videoUrl;
  const musicKey = `${decoration?.id}:${decoration?.musicUrl}`;
  useEffect(() => { setVolume(decoration?.musicVolume ?? 50); }, [musicKey, decoration?.musicVolume]);
  useEffect(() => { if (audio.current) audio.current.volume = Math.max(0, Math.min(100, volume)) / 100; }, [volume, showMusic]);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const refreshState = { lastRefresh: 0 };
    const receive = (result) => { if (!controller.signal.aborted) setState(result); };
    const refresh = async () => {
      if (Date.now() - refreshState.lastRefresh < 10000) return;
      refreshState.lastRefresh = Date.now();
      try { receive(await api("/public/festival-decorations/active", { signal: controller.signal })); }
      catch { if (!controller.signal.aborted) setState(empty); }
    };
    void refresh();
    let source;
    if (typeof window.EventSource === "function") {
      source = new window.EventSource(apiUrl("/public/festival-decorations/events"));
      source.onmessage = (event) => { try { receive(JSON.parse(event.data)); } catch { /* Ignore incomplete stream packets; the next refresh reconciles state. */ } };
      source.onerror = () => { void refresh(); };
    }
    const timer = window.setInterval(() => { if (!document.hidden) void refresh(); }, 60000);
    window.addEventListener("focus", refresh);
    return () => { controller.abort(); source?.close(); window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [enabled]);
  useEffect(() => {
    if (!decoration?.endsAt || !state.serverTime) return;
    // The backend decides activation. This expiry guard also hides stale state during a lost connection.
    const remaining = new Date(decoration.endsAt) - new Date(state.serverTime);
    const timer = window.setTimeout(() => setState(empty), Math.min(2147483647, Math.max(0, remaining)));
    return () => window.clearTimeout(timer);
  }, [decoration?.endsAt, state.serverTime]);
  useEffect(() => {
    const element = audio.current;
    if (!element) return;
    return () => { element.pause(); element.removeAttribute("src"); element.load(); };
  }, [showMusic, decoration?.id, decoration?.musicUrl]);
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    return () => { element.pause(); element.removeAttribute("src"); element.load(); };
  }, [showVideo, decoration?.id, decoration?.videoUrl]);
  useEffect(() => {
    if (!eligible || hidden) return;
    const stopMedia = () => { if (document.hidden) { audio.current?.pause(); video.current?.pause(); setPlaying(false); } };
    document.addEventListener("visibilitychange", stopMedia);
    return () => document.removeEventListener("visibilitychange", stopMedia);
  }, [eligible, hidden]);
  if (!eligible || typeof document === "undefined") return null;
  const destination = decoration.displayPosition === "header" ? document.querySelector(".site-header") : decoration.displayPosition === "footer" ? document.querySelector(".site-footer") : document.body;
  if (!destination) return null;
  async function music() {
    const element = audio.current;
    if (!element) return;
    setMusicError("");
    if (!element.paused) { element.pause(); setPlaying(false); return; }
    try { await element.play(); setPlayingFor(musicKey); setPlaying(true); }
    catch { setPlaying(false); setMusicError("Audio could not be played."); }
  }
  return createPortal(<div className={`public-decoration-host decoration-placement-${decoration.displayPosition}`} data-testid="public-decoration">
    {!hidden && <Suspense fallback={null}><DecorationRenderer decoration={decoration} reducedMotion={state.settings.reducedMotion} mobileOptimization={state.settings.mobileOptimization} greetingEnabled={state.settings.greetingEnabled} /></Suspense>}
    <div className="decoration-visitor-controls">
      {state.settings.visitorHideButton && <button type="button" onClick={() => { audio.current?.pause(); video.current?.pause(); setPlaying(false); setHiddenFor(hidden ? "" : decoration.id); }}>{hidden ? "Show decoration" : "Hide decoration"}</button>}
      {showMusic && <><audio ref={audio} src={apiAssetUrl(decoration.musicUrl)} preload="none" loop hidden /><button type="button" onClick={music}>{playing && playingFor === musicKey ? "Pause festival music" : "Play festival music"}</button><label className="decoration-audio-volume">Volume <input aria-label="Festival audio volume" type="range" min="0" max="100" step="1" value={volume} onChange={(event) => setVolume(Number(event.target.value))} /><span>{volume}%</span></label></>}
      {showVideo && <video className="decoration-video-player" ref={video} src={apiAssetUrl(decoration.videoUrl)} controls playsInline preload="none" aria-label={`${decoration.name} festival video`} />}
      {musicError && <span role="status">{musicError}</span>}
    </div>
  </div>, destination);
}
