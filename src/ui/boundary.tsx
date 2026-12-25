import { Component, type ReactNode } from 'react';
/** A broken page never takes the app or the data with it. Details stay on screen; nothing is sent anywhere. */
export class ErrorBoundary extends Component<{ children: ReactNode; t: (k: string) => string }, { e: Error | null }> {
  override state = { e: null as Error | null }; static getDerivedStateFromError(e: Error) { return { e }; }
  override render() { const { t } = this.props; return this.state.e ? <div className="note bad stack" role="alert"><b>{t('This page could not be shown.')}</b><span>{t('Your saved records are not affected.')}</span><details><summary>{t('Details')}</summary><bdi>{this.state.e.message}</bdi></details><div><button type="button" className="btn" onClick={() => this.setState({ e: null })}>{t('Try again')}</button></div></div> : this.props.children; }
}
