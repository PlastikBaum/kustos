import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "./ui";

type Props = {
  children: ReactNode;
};

type State = {
  error: Error | null;
};

export default class AppErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Kustos render error", error, info.componentStack);
  }

  render() {
    if (!this.state.error) {
      return this.props.children;
    }

    return (
      <div className="fatal-error" role="alert">
        <p className="eyebrow">Kustos</p>
        <h1>Something went wrong while rendering.</h1>
        <p className="muted">{this.state.error.message || "Unknown render error"}</p>
        <Button variant="primary" onClick={() => window.location.reload()}>
          Reload Kustos
        </Button>
      </div>
    );
  }
}
