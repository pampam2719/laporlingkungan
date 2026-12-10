import { Component } from 'react';
import { AlertTriangle, Refresh } from './icons.jsx';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    // eslint-disable-next-line no-console
    console.error('UI error:', error, info);
  }

  reset = () => this.setState({ hasError: false, error: null });

  render() {
    if (this.state.hasError) {
      return (
        <div className="container page-narrow" style={{ textAlign: 'center', padding: '64px 0' }}>
          <span className="success-icon" style={{ background: '#fef2f2', color: '#dc2626' }}>
            <AlertTriangle size={30} />
          </span>
          <h1 style={{ marginTop: 16 }}>Terjadi kesalahan</h1>
          <p style={{ color: 'var(--gov-body)', maxWidth: 460, margin: '8px auto 24px' }}>
            Halaman ini mengalami gangguan. Muat ulang, atau kembali ke beranda. Jika masalah berlanjut, hubungi
            pengurus kota.
          </p>
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-navy btn-lg" onClick={() => window.location.reload()}>
              <Refresh size={17} /> Muat ulang
            </button>
            <button type="button" className="btn btn-ghost btn-lg" onClick={this.reset}>
              Coba lagi
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}