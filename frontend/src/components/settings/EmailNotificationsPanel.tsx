import { useState } from 'react';
import { emailNotificationGroups, type EmailNotificationSettings } from '../../../../shared/types/emailNotifications';
import type { IAccountAdministrationRepository } from '../../services/repository';

export function EmailNotificationsPanel({ repository }: { repository: IAccountAdministrationRepository }) {
  const [settings, setSettings] = useState<EmailNotificationSettings>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function update(event?: string, enabled?: boolean) {
    setBusy(true);
    setError('');
    try {
      if (event && enabled !== undefined) await repository.setEmailNotification?.(event, enabled);
      setSettings(await repository.getEmailNotifications?.());
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not load email settings.');
    } finally {
      setBusy(false);
    }
  }

  return <details className="rounded-xl border border-slate-200 bg-white p-4"
    onToggle={event => { if (event.currentTarget.open && !settings && !busy) void update(); }}>
    <summary className="cursor-pointer font-semibold">Email notifications</summary>
    <p className="mt-2 text-sm text-slate-600">Queued emails wait until re-enabled. Password reset emails require a new request after re-enabling.</p>
    <button type="button" className="workspace-control mt-3 min-h-9 px-3 text-sm" disabled={busy} onClick={() => void update()}>
      {busy ? 'Updating…' : 'Refresh delivery status'}
    </button>
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    {settings && Object.entries(emailNotificationGroups).map(([group, events]) => (
      <fieldset key={group} className="mt-4 space-y-2">
        <legend className="font-semibold">{group}</legend>
        {Object.entries(events).map(([event, label]) => (
          <div key={event} className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 py-2">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" disabled={busy} checked={!settings.disabled.includes(event)}
                onChange={change => void update(event, change.target.checked)} />
              {label}
            </label>
            <span className="text-xs text-slate-600">{settings.delivery.filter(row => row.event === event)
              .map(row => `${row.count} ${row.status.replaceAll('_', ' ')}`).join(' · ') || 'No queued emails'}</span>
          </div>
        ))}
      </fieldset>
    ))}
  </details>;
}
