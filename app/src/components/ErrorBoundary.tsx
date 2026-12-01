import { Component, type ErrorInfo, type ReactNode } from "react";

interface State {
  error?: Error;
}

export default class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = {};

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Unhandled UI error", error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div
        role="alert"
        className="m-6 rounded-lg border border-red-300 bg-red-50 p-4 text-sm dark:border-red-900 dark:bg-red-950/40"
      >
        <p className="font-medium">Something went wrong.</p>
        <p className="mt-1 text-zinc-600 dark:text-zinc-400">{this.state.error.message}</p>
        <button
          className="mt-3 rounded border border-zinc-300 px-3 py-1 dark:border-zinc-700"
          onClick={() => this.setState({ error: undefined })}
        >
          Try again
        </button>
      </div>
    );
  }
}
