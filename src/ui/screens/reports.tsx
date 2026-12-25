import { useState } from 'react';
import { go, useApp } from '../ctx';
import { Btn, Empty, Input, Section, U } from '../kit';
import { type ReportKey, REPORTS, reportData, reportDoc } from '../../docs/build';
import { DocButton } from '../docs';
import { KeptDocs } from './present';
export function ReportsTab({ projectId }: { projectId: string }) {
  const { repo, t, lang } = useApp(); const [k, setK] = useState<ReportKey>('due'), [from, setFrom] = useState(''), [to, setTo] = useState(''); const d = reportData(repo, projectId, k, from, to, lang);
  return <Section title={t('Reports')} actions={<DocButton label={t('Print or export')} make={(l) => reportDoc(repo, projectId, k, from, to, l)} keep={{ projectId, kind: `report-${k}` }} />}><div className="grid3"><Input f={{ k: 'k', label: 'Report', type: 'select', options: REPORTS }} v={k} on={(x) => setK(x as ReportKey)} /><Input f={{ k: 'f', label: 'From date', type: 'date' }} v={from} on={(x) => setFrom(String(x))} /><Input f={{ k: 't', label: 'To date', type: 'date' }} v={to} on={(x) => setTo(String(x))} /></div>{d.rows.length ? <div className="card scroll"><table><thead><tr>{d.cols.map((c, i) => <th key={i} className={c.num ? 'n' : ''}>{c.label}</th>)}<th /></tr></thead><tbody>{d.rows.map((r, i) => <tr key={i}>{r.cells.map((x, j) => <td key={j} className={d.cols[j]?.num ? 'n' : ''}><U>{x}</U></td>)}<td><Btn label={t('Open the source entry')} onClick={() => go(r.to)}>{t('Open')}</Btn></td></tr>)}</tbody></table></div> : <Empty text={t('No entries for this report and these dates.')} />}{d.foot.length > 0 && <div className="card"><table><tbody>{d.foot.map(([a, b]) => <tr key={a}><td>{a}</td><td className="n"><b><bdi>{b}</bdi></b></td></tr>)}</tbody></table><p className="muted small">{t('Totals cover the whole project. The dates filter the entries above.')}</p></div>}<KeptDocs projectId={projectId} /></Section>;
}
