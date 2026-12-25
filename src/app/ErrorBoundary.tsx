import { Component, type ErrorInfo, type ReactNode } from 'react';
import { logger } from '@/lib/logger';

interface Props {
  children: ReactNode;
}

interface State {
  failed: boolean;
}

/** شبكة أمان أخيرة: أي خطأ غير متوقع في العرض يظهر برسالة واضحة بدل شاشة بيضاء. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    logger.error('React render error', error, { componentStack: info.componentStack });
  }

  render(): ReactNode {
    if (this.state.failed) {
      return (
        <div className="fatal" role="alert">
          <h1>حدث خطأ غير متوقع</h1>
          <p>نعتذر عن ذلك. أعد تحميل الصفحة، وإن تكرر الأمر فتواصل مع الإدارة.</p>
          <button type="button" className="btn btn--primary" onClick={() => window.location.reload()}>
            إعادة التحميل
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
