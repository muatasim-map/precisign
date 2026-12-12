import React, { useId, useRef, useState } from 'react';
import { Mail } from 'lucide-react';
import previews from 'virtual:precisign-sample-emails';

export function EmailPreview({ stage }: { stage: number }) {
  const [selection, setSelection] = useState({ stage, index: 0 });
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const options = previews[selection.stage];
  const email = options[selection.index];
  const count = previews[stage].length;

  if (count === 0) return null;
  return <>
    <button type="button" className="btn btn-secondary email-preview-trigger" onClick={() => {
      setSelection({ stage, index: 0 });
      dialog.current?.showModal();
    }}><Mail size={16} aria-hidden="true" /> {count === 1 ? 'Preview email' : `Preview ${count} emails`}</button>
    <dialog className="email-dialog" aria-labelledby={id + '-title'} ref={dialog}>
      <div className="email-dialog-header">
        <div><h2 id={id + '-title'}>PreciSign email preview</h2><p>Sample data · No email is sent</p></div>
        <form method="dialog"><button className="btn btn-secondary" autoFocus>Close</button></form>
      </div>
      {email && <>
        <div className="email-envelope">
          {options.length > 1 && <label>Message
            <select value={selection.index} onChange={event => setSelection({ stage: selection.stage, index: Number(event.target.value) })}>
              {options.map((option, index) => <option key={option.role} value={index}>{option.role}</option>)}
            </select>
          </label>}
          <dl><div><dt>To</dt><dd>{email.name} &lt;{email.to}&gt; · {email.role}</dd></div><div><dt>Subject</dt><dd>{email.subject}</dd></div></dl>
        </div>
        <iframe title={email.role + ' email body'} sandbox="" srcDoc={email.html} />
      </>}
    </dialog>
  </>;
}
