import { Component, Suspense, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  /** What failed, for the console. */
  name: string;
  loading: ReactNode;
  failed: (retry: () => void) => ReactNode;
  /** A new one tries again after a failure. */
  resetKey?: string | undefined;
  children: ReactNode;
}

/** Keeps one module's loading and errors to itself, so the rest of the page goes on. */
export class Contain extends Component<Props, { broken: boolean }> {
  override state = { broken: false };

  static getDerivedStateFromError() {
    return { broken: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`${this.props.name} failed`, error, info.componentStack);
  }

  override componentDidUpdate(before: Props) {
    if (this.state.broken && before.resetKey !== this.props.resetKey) this.#retry();
  }

  #retry = () => {
    this.setState({ broken: false });
  };

  override render() {
    const { children, failed, loading } = this.props;
    return this.state.broken ? (
      failed(this.#retry)
    ) : (
      <Suspense fallback={loading}>{children}</Suspense>
    );
  }
}
