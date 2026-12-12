import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, RotateCcw } from 'lucide-react';
import { MacbookReveal } from './MacbookReveal';
import { DeskFilm } from './DeskFilm';

const scenes = [
  { label: 'Employee’s desk', title: '“I’ve handed it over.”', detail: 'An employee prints a request and sends it to the department signer.' },
  { label: 'Department signer', title: '“I’ve signed it. It’s on its way.”', detail: 'The department signer reviews the request, signs it, and sends the same sheet to the final approver.' },
  { label: 'Final approver’s desk', title: '“I think it’s in that pile.”', detail: 'Other requests land on top. Someone stops work to find it. A correction can mean printing another copy.' },
  { label: 'Outgoing tray', title: '“It’s approved. Has the work started?”', detail: 'The signed copy waits in the outgoing tray. The person responsible for the next step may still be waiting for it.' },
  { label: 'Introducing PreciSign', title: 'See where every request stands.', detail: 'The signed request is ready for its next action. Anyone with access can see what’s complete and who acts next.' },
];

const desks = [
  { x: 36, label: 'Employee', ink: '#61c9c4' },
  { x: 362, label: 'Department signer', ink: '#76a9d0' },
  { x: 688, label: 'Final approver', ink: '#dfb77f' },
];

const sheetPositions = [
  { x: 129, y: 159, angle: -10, scale: 1 },
  { x: 454, y: 150, angle: 4, scale: 1 },
  { x: 777, y: 164, angle: -11, scale: 1 },
  { x: 831, y: 119, angle: 4, scale: .88 },
  { x: 448, y: 140, angle: 0, scale: 1.12 },
];

const pile = [
  { x: 789, y: 164, angle: 9, color: '#cbd9e6', company: 'ICCL' },
  { x: 798, y: 153, angle: -4, color: '#e5dfd6', company: 'PEW' },
  { x: 805, y: 163, angle: 7, color: '#f6e6d0', company: 'FSG' },
];

function Desk({ x, label, ink, active }: typeof desks[number] & { active: boolean }) {
  return <g transform={`translate(${x} 93)`}>
    <path d="M10 52h264l19 242H4z" fill="#040d19" opacity=".55" />
    <path d="M18 34h254l18 222-18 18H16L0 256z" fill="#101f2d" stroke="#253d51" />
    <path d="M18 34h254l18 222H0z" fill="url(#desk-light)" stroke="#4d6779" strokeWidth="1.2" />
    <path className="paper-desk-light" opacity={active ? 1 : 0} d="M18 34h254l18 222H0z" fill="url(#desk-spot)" stroke={ink} strokeWidth="1.4" />
    <path d="M14 242h262M18 231h253" fill="none" stroke="#365063" strokeWidth="1" />
    <rect x="29" y="48" width="74" height="42" rx="6" fill="#172c3d" stroke="#597385" />
    <path d="M40 59h52v13H40z" fill={ink} opacity=".34" />
    <path d="M47 81h11m7 0h11m7 0h5" stroke="#b0c9d4" strokeWidth="2" strokeLinecap="round" />
    <circle cx="242" cy="73" r="19" fill="#192c3a" stroke="#657e8d" />
    <circle cx="242" cy="73" r="12" fill="#273e4d" />
    <path d="M259 67c13-1 14 14-1 13" fill="none" stroke="#657e8d" strokeWidth="3" />
    <rect x="23" y="187" width="62" height="33" rx="5" fill="#182d3f" stroke="#456175" />
    <path d="M31 197h45m-45 5h45m-45 5h33" stroke="#567184" strokeWidth="2" />
    <path d="M208 200l48-15 2 5-48 15-6-1z" fill={ink} opacity=".72" />
    <path d="M86 39h117v58H86z" fill="#0d1e2b" fillOpacity=".15" />
    <circle cx="143" cy="306" r="4" fill={active ? ink : '#607789'} />
    <text className="paper-desk-label" x="143" y="332" textAnchor="middle">{label}</text>
  </g>;
}

function PaperScene({ stage }: { stage: number }) {
  const paper = sheetPositions[stage];
  const currentDesk = Math.min(stage, desks.length - 1);
  return <svg className="paper-illustration" viewBox="0 0 1014 446" aria-hidden="true" focusable="false" data-stage={stage}>
    <defs>
      <linearGradient id="room-light" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#243e54" /><stop offset=".52" stopColor="#102639" /><stop offset="1" stopColor="#071421" /></linearGradient>
      <linearGradient id="desk-light" x1="0" y1="0" x2=".9" y2="1"><stop stopColor="#3b5264" /><stop offset="1" stopColor="#253b4c" /></linearGradient>
      <radialGradient id="desk-spot" cx=".55" cy=".4" r=".62"><stop stopColor="#c6e2ea" stopOpacity=".34" /><stop offset="1" stopColor="#95c1cf" stopOpacity="0" /></radialGradient>
      <linearGradient id="sheet-light" x1="0" y1="0" x2=".2" y2="1"><stop stopColor="#fffdf5" /><stop offset="1" stopColor="#eae2d1" /></linearGradient>
      <pattern id="room-grid" width="28" height="28" patternUnits="userSpaceOnUse"><path d="M28 0H0v28" fill="none" stroke="#b8dbef" strokeOpacity=".08" /></pattern>
    </defs>
    <rect width="1014" height="446" fill="url(#room-light)" />
    <rect width="1014" height="446" fill="url(#room-grid)" />
    <path d="M45 78h924M44 391h925" stroke="#64879d" opacity=".28" />
    <path d="M68 78H206m140 0h162m146 0h160" stroke="#8ec5cd" opacity=".32" strokeWidth="2" />
    {desks.map(desk => <Desk key={desk.label} {...desk} active={desk === desks[currentDesk]} />)}
    <g className="paper-followup" opacity={stage === 2 ? 1 : 0}>
      <path d="M168 115C273 17 716 14 830 115" fill="none" stroke="#f1bd79" strokeWidth="2.2" strokeDasharray="6 8" />
      <circle cx="168" cy="115" r="4" fill="#f1bd79" /><circle cx="830" cy="115" r="4" fill="#f1bd79" />
      <rect x="428" y="36" width="158" height="35" rx="4" fill="#392d2a" stroke="#d49b62" />
      <text className="paper-annotation" x="507" y="59" textAnchor="middle">FOLLOW-UP CALL</text>
    </g>
    <g className="paper-outbox" opacity={stage === 3 ? 1 : 0}>
      <path d="M805 129l147 2 2 115H807z" fill="#132a3a" stroke="#7594a6" strokeWidth="2" />
      <path d="M812 146h133v86H812z" fill="#213a4c" />
      <path d="M815 193h125m-125 8h125m-125 8h125" stroke="#416073" />
    </g>
    <g className="paper-request-sheet" style={{ transform: `translate(${paper.x}px, ${paper.y}px) rotate(${paper.angle}deg) scale(${paper.scale})` }}>
      <rect x="10" y="12" width="109" height="146" rx="5" fill="#060e1a" opacity=".34" />
      <path d="M0 0h89l20 20v126H0z" fill="url(#sheet-light)" stroke="#c2b898" strokeWidth="1.3" />
      <path d="M89 0v20h20" fill="#e2d5bc" stroke="#d5c6a9" />
      <rect x="9" y="10" width="30" height="17" rx="3" fill="#80cec3" />
      <text x="24" y="22" textAnchor="middle" className="paper-company">PEW</text>
      <text x="10" y="45" className="paper-doc-title">Staff request</text>
      <path d="M10 57h86M10 66h79M10 75h85" stroke="#929f9d" opacity=".68" strokeWidth="2" strokeLinecap="round" />
      <path d="M10 100h86M10 126h86" stroke="#a9aaa0" strokeWidth="1" />
      <path className="paper-first-signature" opacity={stage >= 1 ? 1 : 0} d="M12 97c12-5 19-20 23-13 2 5-12 12-4 12 5-1 8-10 12-8 3 2 1 7 13 3" fill="none" stroke="#126e78" strokeWidth="2.2" strokeLinecap="round" />
      <path className="paper-final-signature" opacity={stage >= 3 ? 1 : 0} d="M13 121c8-1 18-15 22-10 4 5-10 7-2 10 6 1 15-9 17-7l-2 4 20-4" fill="none" stroke="#126e78" strokeWidth="2.2" strokeLinecap="round" />
    </g>
    <g className="paper-pile" data-visible={stage === 2}>
      {pile.map(({ x, y, angle, color, company }, i) => <g key={company} className="paper-pile-layer" style={{ '--pile-order': i } as React.CSSProperties}>
        <g transform={`translate(${x} ${y}) rotate(${angle})`}>
          <rect x="8" y="9" width="111" height="134" rx="4" fill="#0b1825" opacity=".34" />
          <rect width="111" height="134" rx="4" fill={color} stroke="#9da7a8" />
          <text className="paper-doc-title" x="12" y="23">{company}</text>
          <path d="M12 38h86M12 47h79M12 56h80M12 67h65" stroke="#66717b" strokeOpacity=".4" strokeWidth="2" />
        </g>
      </g>)}
    </g>
    <g className="paper-outbox" opacity={stage === 3 ? 1 : 0}>
      <path d="M803 235h53l8 8h30l9-8h55l-6 29H808z" fill="#334e62" stroke="#81a0b3" strokeWidth="2" strokeLinejoin="round" />
      <text x="880" y="257" textAnchor="middle" className="paper-tray-label">OUTGOING</text>
    </g>
  </svg>;
}

export function PaperStory() {
  const [progress, setProgress] = useState(0);
  const [animate, setAnimate] = useState(false);
  const [scrollMode, setScrollMode] = useState(false);
  const track = useRef<HTMLElement>(null);
  const sticky = useRef<HTMLDivElement>(null);
  const last = scenes.length - 1;
  const stage = Math.round(progress);
  const scene = scenes[stage];
  const revealed = stage === last;
  const readyToReveal = stage === last - 1;

  useEffect(() => {
    const query = matchMedia('(min-width: 900px) and (min-height: 600px) and (prefers-reduced-motion: no-preference)');
    const sync = () => setScrollMode(query.matches);
    sync();
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (!scrollMode || !track.current || !sticky.current) return;
    const section = track.current, pin = sticky.current;
    let frame = 0;
    function update() {
      frame = 0;
      const span = section.offsetHeight - pin.offsetHeight;
      if (span > 0) setProgress(Math.max(0, Math.min(last, -section.getBoundingClientRect().top / span * last)));
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [last, scrollMode]);

  function goTo(next: number, pointer: boolean) {
    setAnimate(pointer);
    setProgress(next);
    if (scrollMode && track.current && sticky.current) {
      const span = track.current.offsetHeight - sticky.current.offsetHeight;
      window.scrollTo({ top: scrollY + track.current.getBoundingClientRect().top + span * next / last, behavior: 'instant' });
    }
  }

  return <section ref={track} className="paper-opening" id="paper-story" aria-labelledby="opening-title" data-scroll={scrollMode}>
    <div ref={sticky} className="wrap paper-opening-layout">
      <div className="paper-opening-copy">
        <p className="index-label">PRECISION ENGINEERING GROUP</p>
        <h1 id="opening-title">Who has my request?</h1>
        <p>Follow one paper request from the employee’s desk to final approval.</p>
        {scrollMode && <p className="paper-scroll-hint">Scroll to follow the paper, or use the scene controls.</p>}
        <a className="paper-skip" href="#platform">Skip to PreciSign <ArrowDown size={15} aria-hidden="true" /></a>
      </div>
      <div className="paper-stage" data-animate={animate || scrollMode} data-revealed={revealed}>
        <div className="paper-stage-bar">
          <span>{revealed ? 'PreciSign workspace · Sample data' : 'Paper approval · Illustrative example'}</span>
          <span className="mono">{String(stage + 1).padStart(2, '0')} / {String(scenes.length).padStart(2, '0')}</span>
        </div>
        <div className="paper-canvas">
          <PaperScene stage={stage} />
          {scrollMode && <DeskFilm progress={progress} />}
          <div className="paper-app-reveal" aria-hidden={!revealed}>
            <MacbookReveal />
            <div className="paper-reveal-status"><span className="signal-dot" />Signing complete · Processing pending</div>
          </div>
        </div>
        <div className="paper-caption" aria-live="polite" aria-atomic="true">
          <p className="mono">{scene.label}</p>
          <h2>{scene.title}</h2>
          <p>{scene.detail}</p>
        </div>
        <div className="paper-controls">
          <button type="button" className="btn btn-secondary" disabled={stage === 0} onClick={event => goTo(stage - 1, event.detail > 0)}><ArrowLeft size={16} aria-hidden="true" /> Previous</button>
          <button type="button" className="paper-replay" disabled={stage === 0} onClick={event => goTo(0, event.detail > 0)}><RotateCcw size={15} aria-hidden="true" /> Restart</button>
          <button type="button" className="btn btn-primary" onClick={event => {
            if (!revealed) goTo(stage + 1, event.detail > 0);
            else {
              window.location.hash = 'platform';
              document.getElementById('platform')?.focus({ preventScroll: true });
            }
          }}>{revealed ? 'Explore PreciSign' : readyToReveal ? 'Reveal PreciSign' : 'Next scene'}{revealed ? <ArrowDown size={16} aria-hidden="true" /> : <ArrowRight size={16} aria-hidden="true" />}</button>
        </div>
      </div>
    </div>
  </section>;
}
