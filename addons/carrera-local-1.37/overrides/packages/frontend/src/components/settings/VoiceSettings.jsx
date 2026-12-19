import { selectLocalVoice } from "@addon/source/packages/frontend/src/lib/piperSelection.js";
import OfflineVoiceSettings from "@addon/source/packages/frontend/src/components/config/OfflineVoiceSettings.jsx";
import { Loader2 } from "lucide-react";
import { useEffect, useState, useRef, useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Mic, Play, Timer, Volume2 } from "lucide-react";
import { useVoice } from "@/context/VoiceContext";
import { voicesByLanguage } from "@/lib/speech";
import SettingSwitch from "./SettingSwitch";
import SettingsPanel, { SettingRow } from "./SettingsPanel";

const VOICE_RETRIES = [100, 500, 1500, 4000];

/**
 * Spoken announcements: the best lap, after how many laps it starts being announced (a setting of its
 * own), the podium, and the voice that speaks.
 */
export default function VoiceSettings() {
  const { t, i18n } = useTranslation("settings");
  const {
    bestLapEnabled,
    saveBestLapEnabled,
    podiumEnabled,
    savePodiumEnabled,
    minLaps,
    saveMinLaps,
    voiceId,
    saveVoiceId,
    speak,
    cancelSpeech,
    localVoices,
    refreshLocalVoices,
    voiceState,
  } = useVoice();
  const [previewState, setPreviewState] = useState("idle");
  const previewRef = useRef(null);
  useEffect(() => () => clearTimeout(previewRef.current?.timer), []);
  const isPiperChoice =
    typeof voiceId === "string" && voiceId.startsWith("_piper");
  const selectedLocalVoice = selectLocalVoice(
    localVoices,
    voiceId,
    i18n.resolvedLanguage,
  );

  // Firefox can expose thousands of voices. Enumerate only on demand.
  const [browse, setBrowse] = useState(false);
  const [voices, setVoices] = useState([]);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const pageSize = 60;
  useEffect(() => {
    const engine = globalThis.speechSynthesis;
    if (!browse || !engine) return;
    let timer,
      attempt = 0;
    function load() {
      clearTimeout(timer);
      const options = voicesByLanguage(i18n.resolvedLanguage);
      setVoices(options);
      setPage(0);
      if (!options.length && attempt < VOICE_RETRIES.length)
        timer = setTimeout(load, VOICE_RETRIES[attempt++]);
    }
    function refresh() {
      clearTimeout(timer);
      timer = setTimeout(load, 150);
    }
    engine.addEventListener("voiceschanged", refresh);
    load();
    return () => {
      clearTimeout(timer);
      engine.removeEventListener("voiceschanged", refresh);
    };
  }, [browse, i18n.resolvedLanguage]);
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? voices.filter((v) => v.search.includes(q)) : voices;
  }, [voices, query]);
  const selected = useMemo(
    () => voices.find((v) => v.voiceURI === voiceId),
    [voices, voiceId],
  );
  const from = page * pageSize;
  const visible = browse ? matches.slice(from, from + pageSize) : [];
  const lang = i18n.resolvedLanguage;
  const browseTitle =
    lang === "fr"
      ? "Voix du navigateur"
      : lang === "en"
        ? "Browser voices"
        : "Browserstimmen";
  const searchTitle =
    lang === "fr"
      ? "Nom ou langue"
      : lang === "en"
        ? "Name or language"
        : "Name oder Sprache";

  function stopPreview() {
    clearTimeout(previewRef.current?.timer);
    previewRef.current = null;
    cancelSpeech();
    setPreviewState("idle");
  }
  function handleVoiceChange(voiceURI) {
    if (isPiperChoice || voiceURI.startsWith("_piper")) stopPreview();
    saveVoiceId(voiceURI);
  }

  function testVoice() {
    if (!isPiperChoice) {
      speak(t("appearance.testVoicePhrase"));
      return;
    }
    stopPreview();
    const preview = {};
    previewRef.current = preview;
    setPreviewState("loading");
    const finish = (state) => {
      if (previewRef.current !== preview) return;
      clearTimeout(preview.timer);
      previewRef.current = null;
      setPreviewState(state);
    };
    const utterance = speak(t("appearance.testVoicePhrase"), {
      force: true,
      preview: true,
    });
    if (!utterance) {
      finish("failed");
      return;
    }
    utterance.onend = () => finish("done");
    utterance.onerror = () => finish("failed");
    preview.timer = setTimeout(() => {
      cancelSpeech();
      finish("failed");
    }, 35000);
  }

  const STEP =
    "size-7 rounded border border-border flex items-center justify-center text-sm hover:bg-muted";

  return (
    <SettingsPanel title={t("appearance.voiceTitle")} testId="settings-voice">
      <SettingRow
        label={t("appearance.bestLapVoice")}
        description={t("appearance.bestLapVoiceDesc")}
        icon={
          <Volume2
            className={`size-4 ${bestLapEnabled ? "text-orange-500" : "text-muted-foreground"}`}
          />
        }
      >
        <SettingSwitch
          on={bestLapEnabled}
          onToggle={() => saveBestLapEnabled(!bestLapEnabled)}
          label={t("appearance.bestLapVoice")}
        />
      </SettingRow>

      {/* A setting of its own, shown while the announcement it holds back is on */}
      {bestLapEnabled && (
        <SettingRow
          sub
          testId="settings-min-laps"
          label={t("appearance.minLapsBeforeAnnounce")}
          description={t("appearance.minLapsDesc")}
          icon={<Timer className="size-4 text-orange-500" />}
        >
          <button
            onClick={() => saveMinLaps(minLaps - 1)}
            className={STEP}
            aria-label={t("appearance.fewerLaps")}
          >
            −
          </button>
          <span className="w-8 text-center font-mono text-sm">{minLaps}</span>
          <button
            onClick={() => saveMinLaps(minLaps + 1)}
            className={STEP}
            aria-label={t("appearance.moreLaps")}
          >
            +
          </button>
        </SettingRow>
      )}

      <SettingRow
        label={t("appearance.podiumVoice")}
        description={t("appearance.podiumVoiceDesc")}
        icon={
          <Volume2
            className={`size-4 ${podiumEnabled ? "text-yellow-500" : "text-muted-foreground"}`}
          />
        }
      >
        <SettingSwitch
          on={podiumEnabled}
          onToggle={() => savePodiumEnabled(!podiumEnabled)}
          label={t("appearance.podiumVoice")}
        />
      </SettingRow>

      {(bestLapEnabled || podiumEnabled) && (
        <SettingRow
          label={t("appearance.voice")}
          icon={<Mic className="size-4 text-muted-foreground" />}
        >
          {/* One voice per interface language, the language's default voice unless chosen */}
          <select
            value={
              selectedLocalVoice
                ? "_piper:" + selectedLocalVoice.id
                : voiceId || "_default"
            }
            data-testid="voice-selector"
            className="h-8 max-w-56 min-w-0 flex-1 rounded-lg border border-input bg-background px-2 text-sm"
            aria-label={t("offlineVoices:selection")}
            onChange={(event) => {
              const value = event.target.value;
              handleVoiceChange(value === "_default" ? "" : value);
            }}
          >
            <option value="_default">{t("appearance.defaultVoice")}</option>
            {localVoices
              .filter((voice) => voice.language === i18n.resolvedLanguage)
              .map((voice) => (
                <option key={voice.id} value={"_piper:" + voice.id}>
                  {voice.name} · {voice.locale} · Piper
                </option>
              ))}
            {isPiperChoice && !selectedLocalVoice && (
              <option value={voiceId}>
                {t("offlineVoices:savedUnavailable")}
              </option>
            )}
            {voiceId && !isPiperChoice && (
              <option value={voiceId}>
                {selected
                  ? selected.name + " (" + selected.lang + ")"
                  : voiceId}
              </option>
            )}
            {visible
              .filter((v) => v.voiceURI !== voiceId)
              .map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {v.name} ({v.lang})
                </option>
              ))}
          </select>
          <button
            data-testid="voice-test"
            onClick={testVoice}
            className="size-8 shrink-0 rounded border border-border flex items-center justify-center hover:bg-muted"
            title={t("appearance.testVoice")}
          >
            {previewState === "loading" ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Play className="size-3.5" />
            )}
          </button>
        </SettingRow>
      )}
      {(bestLapEnabled || podiumEnabled) && (
        <details
          className="px-4 pb-3 text-sm"
          onToggle={(e) => setBrowse(e.currentTarget.open)}
        >
          <summary className="cursor-pointer text-muted-foreground">
            {browseTitle}
          </summary>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input
              type="search"
              className="min-w-0 flex-1 rounded border bg-background p-1"
              aria-label={searchTitle}
              placeholder={searchTitle}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
            />
            <button
              type="button"
              className={STEP}
              disabled={!page}
              aria-label={browseTitle + " −"}
              onClick={() => setPage(page - 1)}
            >
              ‹
            </button>
            <span aria-live="polite">
              {matches.length ? from + 1 : 0}–{from + visible.length} /{" "}
              {matches.length}
            </span>
            <button
              type="button"
              className={STEP}
              disabled={from + pageSize >= matches.length}
              aria-label={browseTitle + " +"}
              onClick={() => setPage(page + 1)}
            >
              ›
            </button>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {lang === "fr"
              ? "Choisir la voix dans la liste ci-dessus."
              : lang === "en"
                ? "Select a voice from the list above."
                : "Stimme oben in der Auswahlliste wählen."}
          </p>
        </details>
      )}
      {previewState !== "idle" && (
        <p
          data-testid="voice-preview-status"
          role="status"
          className="px-4 text-sm"
        >
          {t("offlineVoices:preview" + previewState)}
        </p>
      )}
      <div className="p-4">
        <OfflineVoiceSettings
          onChanged={refreshLocalVoices}
          voiceState={voiceState}
        />
      </div>
    </SettingsPanel>
  );
}
