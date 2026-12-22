import React from 'react';
import { createPortal } from 'react-dom';
import type { Lang } from '../../../shared/constants.ts';
import { nameTab } from './page.ts';

/*
 * Written into the page itself, so nothing of the new look's styles is in it: they come with the parts, and it is a part
 * that is missing here. (The colours are those of ../stage/hud/tokens.css.)
 */
const LINE: React.CSSProperties = { position: 'fixed', left: 0, right: 0, bottom: 28, zIndex: 12, margin: 0, color: '#929baa', font: "500 14px/1.6 'Office Sans','Noto Sans SC','PingFang SC','Microsoft YaHei',system-ui,sans-serif", textAlign: 'center', textShadow: '0 0 6px #000' };
const BUTTON: React.CSSProperties = { minHeight: 44, marginTop: 10, padding: '0 24px', border: '1px solid rgba(94,156,255,.6)', borderRadius: 4, background: 'rgba(94,156,255,.14)', color: '#e6ebf2', font: 'inherit', fontWeight: 700, cursor: 'pointer' };

/**
 * Round a part of the new look that is loaded on its own (`React.lazy`). While it is on its way a word at the lower
 * edge (`wait`; without it nothing), and when it does not come, or breaks, a way out instead of an empty page. Both are
 * put into the body: the page's first picture (index.html) lies over everything else until the menu takes it.
 */
export class Part extends React.Component<{ lang: Lang; wait?: boolean; children: React.ReactNode }, { broken: boolean; slow: boolean }> {
  state = { broken: false, slow: false };
  private timer = 0;

  static getDerivedStateFromError(): { broken: boolean } {
    return { broken: true };
  }

  componentDidMount(): void {
    nameTab(this.props.lang);
    // (a word that is gone again at once would only flash)
    if (this.props.wait) this.timer = window.setTimeout(() => this.setState({ slow: true }), 700);
  }

  componentDidUpdate(): void {
    nameTab(this.props.lang);
  }

  componentWillUnmount(): void {
    window.clearTimeout(this.timer);
  }

  render(): React.ReactNode {
    const { lang, wait, children } = this.props;
    if (this.state.broken) {
      return createPortal(
        <div style={LINE} role="alert" data-part="broken">
          {lang === 'en' ? 'Part of the page did not load. Reload it. Nothing is lost.' : '有一部分没加载出来。刷新一下就好，不会掉东西。'}
          <br />
          <button type="button" style={BUTTON} onClick={() => location.reload()}>
            {lang === 'en' ? 'Reload' : '刷新'}
          </button>
        </div>,
        document.body,
      );
    }
    const word = wait && this.state.slow ? createPortal(
      <p style={LINE} role="status" data-part="waiting">
        {lang === 'en' ? 'Connecting to the office network' : '正在连公司内网'}
      </p>,
      document.body,
    ) : null;
    return <React.Suspense fallback={word}>{children}</React.Suspense>;
  }
}
