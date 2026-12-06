import React from 'react';
import { useT } from '../i18n/I18nContext';
import { reportError } from '../errorReport';

function ErrorFallback() {
  const t = useT();
  return (
    <div className="container py-5">
      <div className="alert alert-danger d-flex flex-wrap align-items-center justify-content-between gap-3" role="alert">
        <span>{t('errorBoundary.message')}</span>
        <button type="button" className="btn btn-outline-danger btn-sm" style={{ minHeight: '44px' }} onClick={() => window.location.reload()}>
          {t('errorBoundary.reload')}
        </button>
      </div>
    </div>
  );
}

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    const compStack = info?.componentStack ? String(info.componentStack).slice(0, 1000) : '';
    const errStack = error?.stack ? String(error.stack).slice(0, 2900) : '';
    const stack = [errStack, compStack].filter(Boolean).join('\n');
    reportError(error?.message || String(error || 'React render error'), stack, 'react');
  }

  render() {
    if (this.state.hasError) return this.props.fallback || <ErrorFallback />;
    return this.props.children;
  }
}
