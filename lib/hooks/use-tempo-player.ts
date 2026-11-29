'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  PHASE_TONE,
  buildTimeline,
  repDoneTimes,
  type Segment,
  type TempoSettings,
} from '@/lib/tempo';

export type PlayerStatus = 'idle' | 'running' | 'paused' | 'done';

export type PlayerState = {
  status: PlayerStatus;
  /** Sekunden seit Start-Tipp (läuft im Pausenmodus nicht weiter). */
  elapsed: number;
  segment: Segment | null;
  /** Bereits geschaffte Wiederholungen. */
  repsDone: number;
  total: number;
};

const IDLE: PlayerState = { status: 'idle', elapsed: 0, segment: null, repsDone: 0, total: 0 };

/** Ein geplanter Ton, Zeit in Sekunden ab Start-Tipp. */
type Beep = { t: number; freq: number; type: OscillatorType; dur: number; vol: number };

/** So weit (s) im Voraus werden Töne an die Audio-Ausgabe übergeben. */
const LOOKAHEAD = 0.15;
/** Töne, die mehr als so viel (s) zu spät dran wären, werden verworfen statt nachgeholt. */
const LATE_TOLERANCE = 0.05;

/**
 * Metronom-Engine fürs Tempotraining.
 *
 * Takt und Anzeige laufen auf einer eigenen Uhr (performance.now). Die Töne
 * werden jeweils kurz vorher (LOOKAHEAD) auf der Web-Audio-Uhr eingeplant – das
 * bleibt sekundengenau. Wichtig fürs iPhone: Unterbricht iOS die Audio-Ausgabe
 * (z. B. wegen der Sprachansage), zählt der Timer trotzdem weiter und die Töne
 * setzen wieder ein, sobald das Audio zurück ist.
 */
export function useTempoPlayer() {
  const [state, setState] = useState<PlayerState>(IDLE);

  const ctxRef = useRef<AudioContext | null>(null);
  /** Ausgang des laufenden Satzes – Trennen lässt alle geplanten Töne verstummen. */
  const masterRef = useRef<GainNode | null>(null);
  const beepsRef = useRef<Beep[]>([]);
  const nextBeepRef = useRef(0);
  const timelineRef = useRef<Segment[]>([]);
  const repTimesRef = useRef<number[]>([]);
  const announcedRef = useRef(0);
  const voiceRef = useRef(true);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const statusRef = useRef<PlayerStatus>('idle');
  // Eigene Uhr: Startzeitpunkt + aufsummierte Pausen (ms).
  const startedAtRef = useRef(0);
  const pausedAtRef = useRef(0);
  const pausedTotalRef = useRef(0);

  const elapsedNow = () =>
    (performance.now() - startedAtRef.current - pausedTotalRef.current) / 1000;

  // --- Bildschirm wach halten (Handy im Stativ) ---------------------------
  const lockScreen = useCallback(async () => {
    try {
      if ('wakeLock' in navigator && !wakeLockRef.current) {
        wakeLockRef.current = await navigator.wakeLock.request('screen');
        wakeLockRef.current.addEventListener('release', () => {
          wakeLockRef.current = null;
        });
      }
    } catch {
      // Nicht unterstützt / abgelehnt – dann eben ohne.
    }
  }, []);

  const unlockScreen = useCallback(() => {
    wakeLockRef.current?.release().catch(() => {});
    wakeLockRef.current = null;
  }, []);

  const speak = useCallback((text: string) => {
    if (!voiceRef.current || typeof window === 'undefined' || !window.speechSynthesis) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'de-DE';
    u.rate = 1.1;
    window.speechSynthesis.cancel(); // nie Ansagen stauen lassen
    window.speechSynthesis.speak(u);
  }, []);

  /** Satz beenden; nach „Fertig" leicht verzögert, damit der Abschluss-Ton ausklingt. */
  const teardown = useCallback(
    (fadeOut = false) => {
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = null;
      const master = masterRef.current;
      masterRef.current = null;
      if (master) {
        if (fadeOut) setTimeout(() => master.disconnect(), 1000);
        else master.disconnect();
      }
      unlockScreen();
    },
    [unlockScreen],
  );

  /** Ein kurzer Ton mit schnellem Anschlag und Abklingen, `at` auf der Audio-Uhr. */
  const playBeep = (ctx: AudioContext, master: GainNode, b: Beep, at: number) => {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = b.type;
    osc.frequency.value = b.freq;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(b.vol, at + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, at + b.dur);
    osc.connect(g).connect(master);
    osc.start(at);
    osc.stop(at + b.dur + 0.02);
  };

  /** Fällige Töne an die Audio-Ausgabe übergeben (oder verwerfen, wenn Audio weg war). */
  const scheduleBeeps = (elapsed: number) => {
    const ctx = ctxRef.current;
    const master = masterRef.current;
    const beeps = beepsRef.current;
    if (!ctx || !master) return;
    const audioOk = ctx.state === 'running';
    // iOS kann die Ausgabe unterbrechen („interrupted"/„suspended") – wieder anstoßen.
    if (!audioOk) void ctx.resume().catch(() => {});

    while (nextBeepRef.current < beeps.length) {
      const b = beeps[nextBeepRef.current];
      if (b.t > elapsed + LOOKAHEAD) break;
      nextBeepRef.current++;
      if (!audioOk || b.t < elapsed - LATE_TOLERANCE) continue; // verpasst: nicht nachholen
      playBeep(ctx, master, b, ctx.currentTime + Math.max(0, b.t - elapsed));
    }
  };

  // --- Takt: Anzeige, Töne, Ansagen ----------------------------------------
  const tick = useCallback(() => {
    if (statusRef.current !== 'running') return;
    const elapsed = Math.max(0, elapsedNow());
    const timeline = timelineRef.current;
    const total = timeline[timeline.length - 1].end;

    scheduleBeeps(elapsed);

    const segment = timeline.find((s) => elapsed < s.end) ?? null;
    const repsDone = repTimesRef.current.filter((t) => elapsed >= t).length;
    if (repsDone > announcedRef.current) {
      announcedRef.current = repsDone;
      const isLast = repsDone === repTimesRef.current.length;
      speak(isLast ? `${repsDone}. Fertig` : String(repsDone));
    }

    if (elapsed >= total) {
      // Abschluss-Dreiklang braucht noch kurz – Töne bis total + 0,5 s sind bereits geplant.
      if (nextBeepRef.current < beepsRef.current.length && elapsed < total + 0.5) {
        setState({ status: 'running', elapsed: total, segment: null, repsDone, total });
        return;
      }
      statusRef.current = 'done';
      setState({ status: 'done', elapsed: total, segment: null, repsDone, total });
      teardown(true);
      return;
    }
    setState({ status: 'running', elapsed, segment, repsDone, total });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speak, teardown]);

  const stop = useCallback(() => {
    statusRef.current = 'idle';
    window.speechSynthesis?.cancel();
    teardown();
    setState(IDLE);
  }, [teardown]);

  const start = useCallback(
    (settings: TempoSettings) => {
      stop();

      // iPhone: Web-Audio ist im Stumm-Modus sonst lautlos. Als „Wiedergabe"
      // markiert, spielt es wie Musik (Safari 16.4+).
      try {
        const nav = navigator as Navigator & { audioSession?: { type: string } };
        if (nav.audioSession) nav.audioSession.type = 'playback';
      } catch {
        // nicht unterstützt
      }

      if (!ctxRef.current || ctxRef.current.state === 'closed') {
        const Ctx: typeof AudioContext =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        ctxRef.current = new Ctx();
      }
      const ctx = ctxRef.current;
      void ctx.resume().catch(() => {}); // iOS: muss im Tipp-Handler passieren

      const master = ctx.createGain();
      master.gain.value = 0.9;
      master.connect(ctx.destination);
      masterRef.current = master;

      // iOS gibt die Sprachausgabe erst nach einem Aufruf im Tipp-Handler frei.
      voiceRef.current = settings.voice;
      if (settings.voice && window.speechSynthesis) {
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(new SpeechSynthesisUtterance(''));
      }

      const timeline = buildTimeline(settings);
      timelineRef.current = timeline;
      repTimesRef.current = repDoneTimes(timeline, settings.reps);
      announcedRef.current = 0;

      // Alle Töne des Satzes vorab berechnen (Übergabe ans Audio erst kurz vorher).
      const beeps: Beep[] = [];
      for (const seg of timeline) {
        const len = Math.round(seg.end - seg.start);
        for (let k = 0; k < len; k++) {
          const t = seg.start + k;
          if (seg.kind === 'countdown') {
            // Vorlauf: neutrale Klicks, die letzten 3 etwas lauter.
            const last3 = len - k <= 3;
            beeps.push({ t, freq: 1200, type: 'sine', dur: 0.05, vol: last3 ? 0.35 : 0.18 });
          } else {
            const tone = PHASE_TONE[seg.phase];
            // Phasenbeginn = langer, lauter Ton; jede weitere Sekunde = kurzer Klick.
            beeps.push(
              k === 0
                ? { t, freq: tone.freq, type: tone.type, dur: 0.22, vol: 0.4 }
                : { t, freq: tone.freq, type: tone.type, dur: 0.045, vol: 0.2 },
            );
          }
        }
      }
      // Abschluss: kleiner Dreiklang nach oben.
      const end = timeline[timeline.length - 1].end;
      [880, 1109, 1319].forEach((freq, i) =>
        beeps.push({ t: end + i * 0.12, freq, type: 'triangle', dur: 0.25, vol: 0.35 }),
      );
      beepsRef.current = beeps;
      nextBeepRef.current = 0;

      // Kleiner Vorsprung, damit der erste Klick nicht abgeschnitten wird.
      startedAtRef.current = performance.now() + 100;
      pausedTotalRef.current = 0;
      statusRef.current = 'running';
      void lockScreen();
      timerRef.current = setInterval(tick, 25);
      tick();
    },
    [lockScreen, stop, tick],
  );

  const pause = useCallback(() => {
    if (statusRef.current !== 'running') return;
    statusRef.current = 'paused';
    pausedAtRef.current = performance.now();
    // Bereits übergebene Töne (max. LOOKAHEAD voraus) verstummen lassen.
    masterRef.current?.gain.setValueAtTime(0, ctxRef.current?.currentTime ?? 0);
    window.speechSynthesis?.cancel();
    setState((s) => ({ ...s, status: 'paused' }));
  }, []);

  const resume = useCallback(() => {
    if (statusRef.current !== 'paused') return;
    pausedTotalRef.current += performance.now() - pausedAtRef.current;
    // Vor der Pause übergebene Töne sind (stumm) längst durch – Lautstärke wieder auf.
    const ctx = ctxRef.current;
    if (ctx) {
      void ctx.resume().catch(() => {});
      masterRef.current?.gain.setValueAtTime(0.9, ctx.currentTime);
    }
    statusRef.current = 'running';
    void lockScreen();
    setState((s) => ({ ...s, status: 'running' }));
  }, [lockScreen]);

  // Wake-Lock fällt beim App-Wechsel weg – beim Zurückkommen neu holen.
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible' && statusRef.current === 'running') void lockScreen();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [lockScreen]);

  // Beim Verlassen der Seite alles sauber beenden.
  useEffect(
    () => () => {
      window.speechSynthesis?.cancel();
      teardown();
      ctxRef.current?.close().catch(() => {});
      ctxRef.current = null;
    },
    [teardown],
  );

  return { state, start, pause, resume, stop };
}
