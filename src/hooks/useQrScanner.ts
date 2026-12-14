import { useCallback, useEffect, useRef, useState } from 'react';
import {
  createQrDetector,
  describeCameraError,
  openCamera,
  DECODER_LOAD_MESSAGE,
  INSECURE_CONTEXT_MESSAGE,
  NO_CAMERA_API_MESSAGE,
  type QrDecoderKind,
  type QrDetector,
} from '../lib/qrCamera.ts';

export type QrScannerStatus =
  | 'idle'
  | 'starting'
  | 'scanning'
  | 'denied'
  | 'unavailable'
  | 'insecure'
  | 'error';

/** Pause zwischen zwei Decode-Versuchen (~6–7 fps, schont Akku/CPU). */
const SCAN_INTERVAL_MS = 150;

interface UseQrScannerOptions {
  /** Wird genau einmal pro Scan-Durchlauf mit dem QR-Inhalt aufgerufen; die Kamera ist dann bereits gestoppt. */
  onDetect: (text: string) => void;
  /** Kamera automatisch starten, wenn die Berechtigung schon erteilt ist. */
  autoStart?: boolean;
}

/**
 * Live-QR-Scanner: verwaltet Kamera-Stream, Scan-Schleife und Fehlerzustände.
 * Der Stream wird bei Treffer, `stop()`, Unmount und beim Wechsel in den
 * Hintergrund (visibilitychange) vollständig beendet.
 */
export function useQrScanner({ onDetect, autoStart = true }: UseQrScannerOptions) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectorRef = useRef<QrDetector | null>(null);
  const timerRef = useRef<number | null>(null);
  // Jeder start()/stop() erhöht die Run-ID — laufende async-Schritte eines
  // alten Durchlaufs erkennen so, dass sie verworfen werden müssen.
  const runIdRef = useRef(0);
  const onDetectRef = useRef(onDetect);

  const [status, setStatus] = useState<QrScannerStatus>('idle');
  const [errorMessage, setErrorMessage] = useState('');
  const [decoderKind, setDecoderKind] = useState<QrDecoderKind | null>(null);

  useEffect(() => {
    onDetectRef.current = onDetect;
  }, [onDetect]);

  const releaseCamera = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.srcObject = null;
    }
  }, []);

  const stop = useCallback(() => {
    runIdRef.current += 1;
    releaseCamera();
    setStatus((s) => (s === 'scanning' || s === 'starting' ? 'idle' : s));
  }, [releaseCamera]);

  const scanLoop = useCallback(
    async (runId: number) => {
      if (runId !== runIdRef.current) return;
      const video = videoRef.current;
      const detector = detectorRef.current;

      if (video && detector && video.readyState >= 2) {
        const text = await detector.detect(video);
        if (runId !== runIdRef.current) return;
        if (text) {
          stop();
          onDetectRef.current(text);
          return;
        }
      }

      timerRef.current = window.setTimeout(() => void scanLoop(runId), SCAN_INTERVAL_MS);
    },
    [stop]
  );

  const start = useCallback(async () => {
    if (streamRef.current) return;
    const runId = ++runIdRef.current;
    setErrorMessage('');

    if (typeof window === 'undefined' || !window.isSecureContext) {
      setStatus('insecure');
      setErrorMessage(INSECURE_CONTEXT_MESSAGE);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus('unavailable');
      setErrorMessage(NO_CAMERA_API_MESSAGE);
      return;
    }

    setStatus('starting');

    let stream: MediaStream;
    try {
      stream = await openCamera();
    } catch (err) {
      if (runId !== runIdRef.current) return;
      const failure = describeCameraError(err);
      setStatus(failure.status);
      setErrorMessage(failure.message);
      return;
    }

    if (runId !== runIdRef.current) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    streamRef.current = stream;

    const video = videoRef.current;
    if (!video) {
      stop();
      return;
    }
    video.srcObject = stream;
    try {
      await video.play();
    } catch {
      // muted + playsInline darf ohne Geste abspielen; falls nicht, liefert
      // die Scan-Schleife einfach erst ab dem ersten Frame Ergebnisse.
    }

    try {
      detectorRef.current = detectorRef.current ?? (await createQrDetector());
    } catch {
      if (runId !== runIdRef.current) return;
      runIdRef.current += 1;
      releaseCamera();
      setStatus('error');
      setErrorMessage(DECODER_LOAD_MESSAGE);
      return;
    }

    if (runId !== runIdRef.current) return;
    setDecoderKind(detectorRef.current.kind);
    setStatus('scanning');
    void scanLoop(runId);
  }, [releaseCamera, scanLoop, stop]);

  // Autostart nur bei bereits erteilter Berechtigung — kein Überraschungs-
  // Prompt beim Öffnen der Seite (iOS ohne Permissions-API → Button).
  useEffect(() => {
    if (!autoStart || typeof navigator === 'undefined' || !navigator.permissions?.query) return;
    let cancelled = false;
    navigator.permissions
      .query({ name: 'camera' as PermissionName })
      .then((perm) => {
        if (!cancelled && perm.state === 'granted') void start();
      })
      .catch(() => {
        /* 'camera' nicht abfragbar (Firefox/ältere Safari) */
      });
    return () => {
      cancelled = true;
    };
  }, [autoStart, start]);

  // Kamera nie im Hintergrund oder nach dem Verlassen der Seite offen lassen.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') stop();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      stop();
    };
  }, [stop]);

  return { videoRef, status, errorMessage, decoderKind, start, stop };
}
