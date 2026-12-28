import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faCamera, faLightbulb } from '@fortawesome/free-solid-svg-icons';
import { useT } from '../i18n/I18nContext';
import DialogHeader from '../ui/DialogHeader';
import { canUseCamera, cameraProblem, isTouch, makeReader, openCamera, scanGate } from './cameraReader';
import './cameraScan.css';

const EVERY = 120; // ms between two looks at the picture

// While the camera window is open the counter does not put the cursor in a box: that would open the phone's keyboard over it.
export const cameraIsOpen = () => document.querySelector('[data-camera-scan]') !== null;

function beep(sound) {
  navigator.vibrate?.(60);
  if (!sound) return;
  try {
    const tone = sound.createOscillator();
    const loud = sound.createGain();
    tone.frequency.value = 1600;
    loud.gain.value = 0.2;
    tone.connect(loud);
    loud.connect(sound.destination);
    tone.start();
    tone.stop(sound.currentTime + 0.09);
  } catch { /* a phone without sound still scans */ }
}

function CameraWindow({ onScan, note, once, sound, onClose }) {
  const t = useT();
  const videoRef = useRef(null);
  const boxRef = useRef(null);
  const trackRef = useRef(null);
  const scanRef = useRef(null);
  scanRef.current = async (code) => {
    beep(sound);
    if (once) onClose();
    await onScan(code);
  };
  const [problem, setProblem] = useState('');
  const [state, setState] = useState('starting');
  const [light, setLight] = useState(null); // null: this camera has no light

  useEffect(() => {
    let live = true;
    let stream = null;
    let timer = null;
    const stop = () => stream?.getTracks().forEach((track) => track.stop());
    (async () => {
      try {
        const [camera, read] = await Promise.all([openCamera().then((s) => { stream = s; if (!live) stop(); return s; }), makeReader()]);
        if (!live) return;
        const video = videoRef.current;
        video.srcObject = camera;
        await video.play();
        if (!live) return;
        [trackRef.current] = camera.getVideoTracks();
        if (trackRef.current?.getCapabilities?.().torch) setLight(false);
        setState('ready');
        const isNew = scanGate();
        const look = async () => {
          const code = await read(video);
          if (!live) return;
          if (isNew(code, Date.now())) await scanRef.current(code);
          if (live) timer = setTimeout(look, EVERY);
        };
        look();
      } catch (error) {
        stop();
        if (live) setProblem(cameraProblem(error));
      }
    })();
    return () => {
      live = false;
      clearTimeout(timer);
      stop();
    };
  }, []);

  useEffect(() => {
    boxRef.current?.focus();
    const onKey = (e) => {
      // The keys belong to this window: the page or form under it must not see Enter or a function key.
      e.stopPropagation();
      if (e.key !== 'Escape') return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const switchLight = async () => {
    try {
      await trackRef.current.applyConstraints({ advanced: [{ torch: !light }] });
      setLight(!light);
    } catch {
      setLight(null);
    }
  };

  return (
    <div className="pos-overlay" data-camera-scan>
      <div ref={boxRef} tabIndex={-1} data-window-focus="window" className="pos-dialog d-flex flex-column gap-3" role="dialog" aria-modal="true" aria-labelledby="camera-scan-title">
        <DialogHeader id="camera-scan-title" title={t('retail.camera.title')} onClose={onClose} />
        {problem ? <div className="alert alert-warning mb-0" role="alert">{t(problem)}</div> : (
          <div className="camera-scan-picture">
            <video ref={videoRef} playsInline muted aria-label={t('retail.camera.picture')} />
            <span className="camera-scan-line" aria-hidden="true" />
          </div>
        )}
        {!problem && <p className="pos-hint mb-0">{t(state === 'ready' ? 'retail.camera.hint' : 'retail.camera.starting')}</p>}
        <p className="camera-scan-note mb-0" role="status" data-testid="camera-scan-note">{note}</p>
        <div className="pos-dialog-actions mt-0">
          {light !== null && (
            <button type="button" className="btn btn-outline-secondary" aria-pressed={light} onClick={switchLight}>
              <FontAwesomeIcon icon={faLightbulb} fixedWidth aria-hidden="true" className="me-1" />{t('retail.camera.light')}
            </button>
          )}
          <button type="button" className="btn btn-primary" onClick={onClose}>{t('retail.camera.done')}</button>
        </div>
      </div>
    </div>
  );
}

// The camera button next to a scan box: on phones and tablets, or everywhere with `always`. onScan(code) gets each barcode and
// may answer a promise: the next one is read after it. once: the window closes after the first barcode. note: shown under the picture.
export default function CameraScan({ onScan, note = '', once = false, always = false, words = false, className = '', onClosed }) {
  const t = useT();
  const [sound, setSound] = useState(undefined); // undefined: closed
  if (!canUseCamera() || !(always || isTouch())) return null;

  const open = () => {
    const Sound = window.AudioContext || window.webkitAudioContext;
    let made = null;
    try { made = Sound ? new Sound() : null; } catch { /* no sound */ }
    setSound(made);
  };
  const close = () => {
    sound?.close?.();
    setSound(undefined);
    onClosed?.();
  };

  return (
    <>
      <button type="button" className={`btn btn-outline-primary px-3 ${className}`.trim()} onClick={open}
        aria-label={words ? undefined : t('retail.camera.open')} title={words ? undefined : t('retail.camera.open')}>
        <FontAwesomeIcon icon={faCamera} fixedWidth aria-hidden="true" className={words ? 'me-1' : undefined} />{words && t('retail.camera.open')}
      </button>
      {sound !== undefined && createPortal(<CameraWindow onScan={onScan} note={note} once={once} sound={sound} onClose={close} />, document.body)}
    </>
  );
}
