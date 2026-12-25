import { type ReactNode, useEffect, useState, useSyncExternalStore } from 'react';
import { drafts, go, useApp } from '../ctx';
import { Badge, Btn, DateText, Ltr, Section, U } from '../kit';
import { licence, type KeyProblem } from '../../licence/licence';
import { fullBackup } from './data';
import { LangPicker } from './settings';
import { DrivePanel } from './drive';

export const useLicence = () => useSyncExternalStore(licence.subscribe, licence.get, licence.get);
/** Counts a new day when the app comes back to the front. It never shuts a screen that holds unsaved work. */
export function useLicenceClock() {
  const { repo } = useApp();
  useEffect(() => { const f = () => { if (document.visibilityState === 'visible' && !drafts.has() && !repo.pending && !document.querySelector('[role=dialog]')) void licence.refresh(); }; document.addEventListener('visibilitychange', f); const i = setInterval(f, 3600000); return () => { document.removeEventListener('visibilitychange', f); clearInterval(i); }; }, [repo]);
}
const ERR: Record<KeyProblem, string> = {
  format: 'This is not a complete key. Copy the whole key again, from the first letter to the last.', prefix: 'This key belongs to another product, not to Site Sathi.', signature: 'This key is not genuine, or a letter changed while it was copied. Copy it again.',
  wrong_machine: 'This key was made for another device. Send the device code above and ask for a key for this device.', wrong_domain: 'This key was made for another web address.', expired: 'This key has ended.', clock: 'The date on this device is wrong: it is earlier than the day the key was made. Correct the date, then try again.', cannotCheck: 'This browser could not check the key. Update the browser, or open the app in Chrome, Edge or Safari.',
};
const Left = ({ n }: { n: number }) => { const { t } = useApp(); return <>{n === 1 ? t('Free trial: today is the last day') : t('Free trial: {n} days left', { n })}</>; };
function KeyBox() {
  const { t, toast } = useApp(); const s = useLicence(); const [v, setV] = useState(''), [bad, setBad] = useState<{ problem: KeyProblem; expires: string } | null>(null);
  const copy = async () => { try { await navigator.clipboard.writeText(s.device); toast(t('Copied')); } catch { toast(t('Not copied. Select the text and copy it yourself.')); } };
  const use = async () => { const r = await licence.enter(v); if (r.problem) { setBad({ problem: r.problem, expires: r.expires }); return; } setBad(null); setV(''); toast(t('The key is accepted. Thank you.')); };
  return <><div className="card stack"><h3>{t('Device code')}</h3><div className="row between"><b className="code"><Ltr>{s.device}</Ltr></b><Btn onClick={copy}>{t('Copy the code')}</Btn></div><p className="small">{t('Send this code to the person who gave you Site Sathi. They make your key and send it to you. One key opens your phone and your computer once both are connected to the same Google Drive.')}</p>{s.contact && <p><U>{s.contact}</U></p>}</div>
    <div className="card stack"><label className="f"><span>{t('Licence key')}</span><textarea dir="ltr" className="code" rows={4} value={v} spellCheck={false} autoComplete="off" autoCapitalize="characters" onChange={(e) => { setV(e.target.value); setBad(null); }} /></label>
      {bad && <div className="note bad" role="alert">{t(ERR[bad.problem])}{bad.problem === 'expired' && bad.expires && <> <DateText d={bad.expires} /></>}</div>}<div><Btn kind="pri" disabled={!v.trim()} onClick={use}>{t('Use this key')}</Btn></div>
      <p className="muted small">{t('The key works without internet. It is not part of a backup file. On a new device, or after the data of this site was cleared, connect the same Google Drive and the key is there again.')}</p></div></>;
}
export function LicencePage() {
  const { t } = useApp(); const s = useLicence();
  return <Section title={t('Licence')}><div className="card stack">{s.mode === 'key' ? <><div><Badge k="good">{t('Licensed')}</Badge></div>{s.customer && <U>{s.customer}</U>}<span>{s.expires ? <>{t('Last day')}: <DateText d={s.expires} /></> : t('No end date')}</span></> : s.mode === 'trial' ? <b><Left n={s.left!} /></b> : <b>{t('The free trial has ended.')}</b>}{s.problem && <div className="note warn">{t('The saved key does not count now.')} {t(ERR[s.problem])}</div>}</div><KeyBox /></Section>;
}
/** One line on Home: days left in the trial, or a key that ends within a week. */
export function LicenceNote() {
  const { t } = useApp(); const s = useLicence(); if (s.mode === 'off' || (s.mode === 'key' && (s.left == null || s.left > 7))) return null;
  return <div className={`note row between ${s.mode === 'trial' && s.left! > 3 ? '' : 'warn'}`}><span>{s.mode === 'trial' ? <Left n={s.left!} /> : s.mode === 'key' ? <>{t('Your licence key ends soon. Last day')}: <DateText d={s.expires} /></> : t('The free trial has ended.')}</span><Btn onClick={() => go('licence')}>{t('Enter a key')}</Btn></div>;
}
/** Stands in for the app when neither the trial nor a key is running. The records stay where they are, and a backup can always be made. */
export function LicenceGate({ bar }: { bar: ReactNode }) {
  const app = useApp(), { t, run } = app; const s = useLicence();
  return <div className="shell"><header className="top"><h1 className="grow">Site Sathi</h1></header>{bar}<main id="main" className="stack" tabIndex={-1}><h2>{s.problem === 'expired' ? t('Your licence key has ended') : t('Your free trial has ended')}</h2><div className="note good">{t('Everything you saved is still on this device. Nothing was deleted. Enter a key and the app opens again as it was.')}</div>{s.problem && s.problem !== 'expired' && <div className="note warn">{t('The saved key does not count now.')} {t(ERR[s.problem])}</div>}
    <KeyBox /><h2>{t('Google Drive')}</h2><DrivePanel /><div className="card stack"><h3>{t('Your records')}</h3><p>{t('You can save a full backup file of your records at any time, also without a key.')}</p><div><Btn onClick={() => run(() => fullBackup(app, 'licence'))}>{t('Save backup file')}</Btn></div></div><LangPicker /></main></div>;
}
