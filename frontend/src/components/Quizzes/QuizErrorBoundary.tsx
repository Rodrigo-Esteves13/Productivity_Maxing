import { Component, Fragment, type ErrorInfo, type ReactNode } from 'react';
import { reportClientError } from '../../api/telemetryService';
import { clearStoredQuizSession } from '../../hooks/useQuizSession';
import { translateNow } from '../../i18n/translate';
import { telemetryUrl } from '../../lib/telemetryUrl';
import PageLayout from '../Layout/PageLayout';
import ErrorState from '../UI/ErrorState';

interface QuizErrorBoundaryProps {
  children: ReactNode;
}

interface QuizErrorBoundaryState {
  hasError: boolean;
  // Changes on each recovery: remounts the page with clean state.
  attempt: number;
}

// Safety net of the quiz page: if a saved attempt blows up
// rendering, deletes it from the device (so it does not blow up again) and shows
// an error with "try again", without taking down the whole app.
export default class QuizErrorBoundary extends Component<QuizErrorBoundaryProps, QuizErrorBoundaryState> {
  state: QuizErrorBoundaryState = { hasError: false, attempt: 0 };

  static getDerivedStateFromError(): Partial<QuizErrorBoundaryState> {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    clearStoredQuizSession();
    reportClientError({ message: error.message, stack: error.stack, componentStack: info.componentStack ?? undefined, url: telemetryUrl() });
  }

  reset = (): void => {
    clearStoredQuizSession();
    this.setState((prev) => ({ hasError: false, attempt: prev.attempt + 1 }));
  };

  render() {
    if (this.state.hasError) {
      return (
        <PageLayout>
          <ErrorState message={translateNow('common.error.body')} onRetry={this.reset} />
        </PageLayout>
      );
    }
    return <Fragment key={this.state.attempt}>{this.props.children}</Fragment>;
  }
}
