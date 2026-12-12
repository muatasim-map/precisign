import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowDown, ArrowRight, ArrowUpRight, Bell, FileStack, FileText, GitBranch, Printer } from 'lucide-react';
import { management, roles } from './content';
import { Demo, Journey } from './Workflow';
import { PaperStory } from './PaperStory';
import { ContainerScrollReveal } from './ContainerScrollReveal';
import './styles.css';

const APP_URL = 'https://precisign.preciequip.com/';
const media = (name: string) => `${import.meta.env.BASE_URL}media/${name}`;

function Brand() {
  return <a href="#top" className="brand" aria-label="PreciSign home"><span className="brand-mark"><img src={media('precisign-mark.png')} alt="" width="23" height="23" /></span><span>PreciSign</span></a>;
}

function Launch({ className = '' }: { className?: string }) {
  return <a href={APP_URL} className={`btn btn-primary ${className}`}>Sign in to PreciSign <ArrowUpRight size={17} aria-hidden="true" /></a>;
}

function ProductShot({ image, alt }: { image: string; alt: string }) {
  return <a className="product-shot" href={media(`${image}.webp`)} target="_blank" rel="noreferrer" aria-label={`Open full screenshot: ${alt}`}>
    <img src={media(`${image}.webp`)} alt={alt} width="1320" height="917" loading="lazy" decoding="async" />
  </a>;
}

function RoutePattern() {
  return <svg className="route-pattern" viewBox="0 0 600 250" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <path d="M-40 176H141l43-43h111l58-58h114l49-49h124M-40 212h218l37-37h139l46-46h133l61-61M-40 246h276l37-38h140l46-45h142" />
    <path className="pattern-signal" pathLength="1" d="M141 176l43-43h111l58-58h114" />
    <circle cx="141" cy="176" r="5"/><circle cx="295" cy="133" r="5"/><circle cx="467" cy="75" r="5"/>
  </svg>;
}

function ProductReveal() {
  return <section className="product-launch" id="platform" tabIndex={-1} aria-labelledby="hero-title">
    <div className="wrap">
      <div className="launch-title">
        <p className="index-label">Introducing</p>
        <h2 id="hero-title">PreciSign</h2>
        <p className="launch-promise">See where every request stands.</p>
        <p>One workspace for teams across Precision Engineering Group to submit requests, sign them, and see what happens after approval.</p>
        <div className="launch-actions"><a href="#journey" className="btn btn-primary">Follow a request <ArrowDown size={17} aria-hidden="true" /></a><a href="#practice" className="btn btn-secondary">Try a request <ArrowRight size={17} aria-hidden="true" /></a></div>
      </div>
      <ContainerScrollReveal>
        <div className="product-frame"><div className="frame-bar"><span><span className="signal-dot" /> PreciSign dashboard</span><span className="mono">APP SCREEN · SAMPLE DATA</span></div><ProductShot image="workspace" alt="PreciSign dashboard in Group View, showing requests that need action and their approval status" /></div>
      </ContainerScrollReveal>
    </div>
  </section>;
}

function Platform() {
  return <section className="wrap section-pad" id="preciroute" aria-labelledby="platform-title">
    <div className="platform-intro"><div><h2 id="platform-title">Meet the PreciRoute.</h2></div><div><p className="definition"><strong>A PreciRoute is the path one request takes through PreciSign.</strong> Its form, supporting files, signatures, and decisions stay together under one reference.</p><p className="muted">The company and form determine which signing and follow-up steps apply.</p></div></div>
    <section className="roles" id="roles" aria-labelledby="roles-title"><h3 id="roles-title">Who owns each step?</h3><ol>{roles.map(({ name, verb, text, icon: Icon }) => <li key={name}><Icon size={25} strokeWidth={1.6} aria-hidden="true" /><h4>{name}</h4><strong>{verb}</strong><p>{text}</p></li>)}</ol></section>
  </section>;
}

const benefits = [
  { title: 'Spend less on printing', text: 'Submit, sign, and correct requests digitally. Fewer reprints mean less paper and toner to buy.', icon: Printer },
  { title: 'Open one record', text: 'Find the form, supporting files, signatures, and decision history under one reference.', icon: FileStack },
  { title: 'Know what to sign', text: 'Approvers open Needs my action to see what’s waiting. The action email takes them to the request.', icon: Bell },
  { title: 'See the current status', text: 'Submitters can see who needs to act next and whether the follow-up work is complete.', icon: GitBranch },
];

const forms = [
  ['Administrative & Payment Request', 'Route an employee request for review and follow-up.'],
  ['IT Request', 'Request equipment, access, or support.'],
  ['Cash Voucher', 'Request and record a cash payout.'],
  ['Expense Claim', 'Submit expenses with supporting receipts.'],
  ['R&D Initiative', 'Propose an initiative for evaluation.'],
];

function Workday() {
  return <section className="wrap section-pad workday" aria-labelledby="workday-title">
    <div className="section-intro"><h2 id="workday-title">What changes in the workday?</h2></div>
    <div className="workday-list">{benefits.map(({ title, text, icon: Icon }) => <div key={title}><Icon size={25} aria-hidden="true" /><h3>{title}</h3><p>{text}</p></div>)}</div>
  </section>;
}

function Forms() {
  return <section className="forms-section section-pad" id="forms" aria-labelledby="forms-title"><div className="wrap">
    <div className="section-intro"><h2 id="forms-title">Start with a form your team knows.</h2></div>
    <div className="management-layout">
      <dl className="form-catalog">{forms.map(([name, use]) => <div key={name}><dt><FileText size={17} aria-hidden="true" />{name}</dt><dd>{use}</dd></div>)}</dl>
      <div className="product-frame"><div className="frame-bar"><span>Forms Library</span><span className="mono">APP SCREEN · SAMPLE DATA</span></div><ProductShot image="forms" alt="Forms Library in PreciSign" /></div>
    </div>
    <div className="form-invitation" id="suggest-form" tabIndex={-1}><h3>What’s one form your team still prints?</h3><p>Bring a blank copy or redacted example to IT. Tell us the company or department, who fills it in, who signs it, and who acts after approval. We’ll help you set it up in PreciSign.</p></div>
  </div></section>;
}

function Management() {
  const [selected, setSelected] = useState(0);
  const feature = management[selected];
  return <section id="management" className="management-section section-pad" aria-labelledby="management-title">
    <div className="wrap">
      <div className="section-intro"><p className="index-label">Administration and records</p><h2 id="management-title">How PreciSign is managed.</h2></div>
      <div className="selector" role="group" aria-label="Management screens">
        {management.map(({ label }, i) => <button type="button" key={label} aria-pressed={selected === i} onClick={() => setSelected(i)}>{label}</button>)}
      </div>
      <div className="management-layout">
        <div className="management-copy" aria-live="polite" aria-atomic="true"><h3>{feature.title}</h3><p>{feature.text}</p></div>
        <div className="product-frame"><div className="frame-bar"><span>{feature.label}</span><span className="mono">APP SCREEN · SAMPLE DATA</span></div><ProductShot image={feature.image} alt={feature.alt} /></div>
      </div>
      <div className="management-notes">
        <p><strong>Departments and reporting.</strong> Maintain each employee’s company, department, position, and reporting manager.</p>
        <p><strong>Saved signatures.</strong> Employees can upload, crop, or draw a signature in their profile and use it when signing an assigned request.</p>
      </div>
    </div>
  </section>;
}

function App() {
  return <>
    <a className="skip" href="#main">Skip to content</a>
    <header className="site-header wrap" id="top">
      <Brand />
      <nav aria-label="Presentation"><a href="#platform">PreciSign</a><a href="#journey">Follow a request</a><a href="#forms">Forms</a><a href="#management">Group controls</a></nav>
      <Launch />
    </header>
    <main id="main" tabIndex={-1}>
      <PaperStory />
      <ProductReveal />
      <Platform />
      <Journey />
      <Demo />
      <Workday />
      <Forms />
      <Management />
      <section className="closing" aria-labelledby="closing-title">
        <RoutePattern />
        <div className="wrap closing-inner">
          <div><h2 id="closing-title">Which form would you bring into PreciSign?</h2></div>
          <div><p>Think of one form your team uses today. We’ll help you map its approval route.</p><div className="closing-actions"><a className="btn btn-primary" href="#suggest-form">See what to share</a><Launch className="closing-sign-in" /></div></div>
        </div>
      </section>
    </main>
    <footer className="wrap site-footer"><Brand /><span>Internal presentation for Precision Engineering Group</span><a href="#top">Back to top <ArrowRight size={14} aria-hidden="true" /></a></footer>
  </>;
}

createRoot(document.getElementById('root')!).render(<App />);
