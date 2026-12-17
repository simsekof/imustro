import { Component, type ReactNode } from 'react';

/**
 * Bir bölümde ya da sayfada hata çıkarsa yalnız orası "Burada bir sorun oldu"
 * gösterir; menü ve sayfanın kalanı çalışmaya devam eder. Dış hata izleme
 * hizmeti yok (maliyet, KVKK); danışan verisi konsola yazılmaz, yalnız hata adı.
 */
export class ErrorBoundary extends Component<
  { children: ReactNode; label?: string },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown) {
    console.error('Bölüm hatası:', error instanceof Error ? error.name : 'Hata');
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="card stack error-box" role="alert">
        <strong>Burada bir sorun oldu{this.props.label ? ` (${this.props.label})` : ''}.</strong>
        <span className="muted">Sayfanın geri kalanı çalışıyor. Yeniden deneyebilirsiniz.</span>
        <div>
          <button
            type="button"
            className="secondary"
            onClick={() => this.setState({ failed: false })}
          >
            Yeniden dene
          </button>
        </div>
      </div>
    );
  }
}
