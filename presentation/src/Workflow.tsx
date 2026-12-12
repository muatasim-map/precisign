import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, Check, FileText, Mail, RotateCcw } from 'lucide-react';
import { example, journey } from './content';
import { EmailPreview } from './EmailPreview';

const steps = ['Submitter', 'Department signer', 'Final approver', 'Process'];
const stepByStage = [0, 1, 2, 3, 3, 3];

function RouteStepper({ stage, complete = false }: { stage: number; complete?: boolean }) {
  const current = stepByStage[stage];
  return <ol className="route-stepper" aria-label="PreciRoute progress">
    {steps.map((step, i) => {
      const done = i < current || complete;
      return <li key={step} data-state={done ? 'done' : i === current ? 'current' : 'waiting'} aria-current={!done && i === current ? 'step' : undefined}>
        <span>{done ? <Check size={15} aria-label="Complete" /> : i + 1}</span><strong>{step}</strong>
      </li>;
    })}
  </ol>;
}

function RequestCard({ stage }: { stage: number }) {
  const step = journey[stage];
  return <div className="journey-display">
    <div className="stage-bar"><span><FileText size={16} aria-hidden="true" /> Example PreciRoute</span><span className="mono">{example.id}</span></div>
    <div className="journey-paper">
      <div className="paper-top"><span className="mono">{example.company} / SAMPLE DATA</span><span className="paper-status" key={step.status}>{step.status}</span></div>
      <h3>{example.reason}</h3>
      <p>{example.form}</p>
      <RouteStepper stage={stage} complete={stage === journey.length - 1} />
      <div className="route-email"><Mail size={18} aria-hidden="true" /><div><strong>Email at this step</strong><p>{step.email}</p><EmailPreview stage={stage} /></div></div>
    </div>
  </div>;
}

export function Journey() {
  const [active, setActive] = useState(0);
  const stepRefs = useRef<(HTMLLIElement | null)[]>([]);

  useEffect(() => {
    const observer = new IntersectionObserver(entries => {
      const visible = entries.find(entry => entry.isIntersecting);
      if (visible) setActive(Number((visible.target as HTMLElement).dataset.step));
    }, { rootMargin: '-38% 0px -48% 0px' });
    stepRefs.current.forEach(step => { if (step) observer.observe(step); });
    return () => observer.disconnect();
  }, []);

  return <section className="journey-section" id="journey" aria-labelledby="journey-title">
    <div className="wrap"><div className="section-intro dark-intro"><p className="index-label">PreciRoute walkthrough <ArrowDown size={15} aria-hidden="true" /></p><h2 id="journey-title">Follow an Iqama Renewal request.</h2><p>See who acts next and which emails PreciSign queues as the request moves.</p></div></div>
    <div className="wrap journey-layout">
      <div className="journey-sticky">
        <RequestCard stage={active} />
        <div className="mobile-journey">
          <div aria-live="polite" aria-atomic="true"><span className="mono">{journey[active].owner}</span><h3>{journey[active].title}</h3><p>{journey[active].detail} {journey[active].email}</p></div>
          <div><EmailPreview stage={active} /></div>
          <div className="journey-pager"><button type="button" disabled={active === 0} onClick={() => setActive(active - 1)}><ArrowLeft size={17} aria-hidden="true" /> Previous</button><button type="button" disabled={active === journey.length - 1} onClick={() => setActive(active + 1)}>Next step <ArrowRight size={17} aria-hidden="true" /></button></div>
        </div>
      </div>
      <ol className="journey-steps">
        {journey.map(({ title, detail, owner }, i) => <li key={title} ref={el => { stepRefs.current[i] = el; }} data-step={i} data-active={i === active}>
          <button type="button" aria-current={i === active ? 'step' : undefined} onClick={() => { setActive(i); stepRefs.current[i]?.scrollIntoView({ block: 'center' }); }}><span className="mono">0{i + 1} / {owner}</span><strong>{title}</strong></button><p>{detail}</p>
        </li>)}
      </ol>
    </div>
  </section>;
}

const nextActions = ['Submit request', 'Review & sign', 'Give final approval', 'Mark as paid', 'Mark as processed'];
const loggedActions = ['Submitter sent', 'Department signer signed', 'Final approver signed', 'Payment processor recorded payment for', 'GRO processor completed'];
const corrections = 'Returned to the submitter. Reason: add the renewal supporting document.';

export function Demo() {
  const [stage, setStage] = useState(0);
  const [returned, setReturned] = useState(false);
  const [version, setVersion] = useState(1);
  const [history, setHistory] = useState<string[]>([]);
  const statusRef = useRef<HTMLParagraphElement>(null);

  function advance() {
    statusRef.current?.focus({ preventScroll: true });
    if (returned) {
      setHistory(previous => [...previous, 'Submitter sent corrected version 2.']);
      setVersion(2);
      setReturned(false);
      return;
    }
    setHistory(previous => [...previous, `${loggedActions[stage]} version ${version}.`]);
    setStage(stage + 1);
  }

  return <section id="practice" className="wrap practice section-pad" aria-labelledby="practice-title">
    <div className="section-intro"><p className="index-label">Try the PreciRoute</p><h2 id="practice-title">Take the next action.</h2><p>Use the same Iqama Renewal example. Try a correction or follow it through signing, Payment, and GRO.</p></div>
    <div className="demo-app">
      <div className="demo-bar"><span><span className="signal-dot" /> {example.company} · {example.id} <span className="demo-only">Simulation</span></span><button type="button" className="demo-reset" onClick={() => { setStage(0); setReturned(false); setVersion(1); setHistory([]); }}><RotateCcw size={15} aria-hidden="true" /> Reset request</button></div>
      <div className="demo-grid">
        <div className="demo-content">
          <div className="demo-request"><p className="mono">{example.form} / VERSION {version}</p><h3>{example.reason}</h3>
            <p role="status" ref={statusRef} tabIndex={-1} className="demo-state">{returned ? 'Returned for correction' : journey[stage].status}</p>
            <p>{returned ? corrections : journey[stage].detail}</p>
          </div>
          <RouteStepper stage={returned ? 0 : stage} complete={stage === journey.length - 1} />
          <div className="demo-actions">
            {stage < journey.length - 1 && <button type="button" className="btn btn-primary" onClick={advance}>{returned ? 'Resubmit corrected version' : nextActions[stage]}</button>}
            {stage === 1 && !returned && version === 1 && <button type="button" className="btn btn-secondary" onClick={() => { statusRef.current?.focus({ preventScroll: true }); setReturned(true); setHistory(previous => [...previous, corrections]); }}>Return for correction</button>}
            {stage === journey.length - 1 && <details className="demo-completed"><summary>View completed request</summary><dl><div><dt>Document</dt><dd>Signed version {version}</dd></div><div><dt>Supporting file</dt><dd>{example.attachment}</dd></div><div><dt>Processing</dt><dd>Payment and GRO completed</dd></div></dl></details>}
          </div>
        </div>
        <aside className="demo-history">
          <h3><Mail size={17} aria-hidden="true" /> Email at this step</h3>
          <p>{returned ? 'The submitter sees the correction in Needs my action.' : stage === 1 && version > 1 ? 'The corrected request returns to the department signer’s queue. This action does not queue an email.' : journey[stage].email}</p>
          {!returned && (stage !== 1 || version === 1) && <EmailPreview stage={stage} />}
          <h3>Request history</h3>
          {history.length ? <ol>{history.map((entry, i) => <li key={i}>{entry}</li>)}</ol> : <p>Actions will appear here after submission.</p>}
        </aside>
      </div>
    </div>
    <p className="email-note">PreciSign sends transactional email through Resend’s API when enabled. These previews use the app’s email templates with fictional recipients.</p>
  </section>;
}
