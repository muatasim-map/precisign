import React, { useEffect, useRef, useState } from 'react';
import type { mountDeskStage } from './deskStage';

export function DeskFilm({ progress }: { progress: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const controller = useRef<ReturnType<typeof mountDeskStage> | null>(null);
  const position = useRef(progress);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    position.current = progress;
    controller.current?.move(progress);
  }, [progress]);

  useEffect(() => {
    const surface = canvas.current;
    if (!surface) return;
    let cancelled = false;
    const fallback = () => setReady(false);
    surface.addEventListener('webglcontextlost', fallback);
    void import('./deskStage').then(({ mountDeskStage }) => {
      if (cancelled) return;
      controller.current = mountDeskStage(surface);
      controller.current.move(position.current);
      setReady(true);
    }).catch(fallback);
    return () => {
      cancelled = true;
      surface.removeEventListener('webglcontextlost', fallback);
      controller.current?.dispose();
      controller.current = null;
    };
  }, []);

  return <div className="desk-film" data-ready={ready} aria-hidden="true">
    <canvas ref={canvas} />
    <div className="desk-film-labels">{['Employee', 'Department signer', 'Final approver'].map((label, index) =>
      <span key={label} data-current={Math.min(2, Math.round(progress)) === index}>{label}</span>)}</div>
  </div>;
}
