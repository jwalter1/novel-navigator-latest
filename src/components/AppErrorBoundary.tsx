import React from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { reportClientError } from "../services/errorRepositoryService";

interface AppErrorBoundaryProps {
  children: React.ReactNode;
}

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  errorStack?: string;
  reportedErrorId?: string;
}

export class AppErrorBoundary extends React.Component<
  AppErrorBoundaryProps,
  AppErrorBoundaryState
> {
  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: "",
    };
  }

  static getDerivedStateFromError(error: Error): Partial<AppErrorBoundaryState> {
    return {
      hasError: true,
      errorMessage: error?.message || "Unexpected rendering error.",
      errorStack: error?.stack,
    };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    console.error("[AppErrorBoundary] React render error:", error, errorInfo);
    void reportClientError({
      source: "client",
      severity: "fatal",
      category: "react_render_error",
      module: "React ErrorBoundary",
      error,
      componentStack: errorInfo?.componentStack || undefined,
    }).then((result) => {
      if (result?.id) {
        this.setState({ reportedErrorId: result.id });
      }
    });
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="min-h-screen bg-[#141210] text-[#f5efe6] flex items-center justify-center p-6">
        <div className="max-w-lg w-full rounded-sm border border-[#4a3b2c] bg-[#1d1814] p-6 shadow-2xl space-y-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-6 h-6 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <h1 className="text-lg font-serif font-bold text-[#f5efe6]">
                Something went wrong while rendering the page
              </h1>
              <p className="text-xs text-[#cfc3b3] mt-1">
                Full diagnostic context has been logged to the Central Error Repository so it can be inspected and fixed.
              </p>
            </div>
          </div>

          <div className="rounded-sm bg-[#120f0c] border border-[#352c23] p-3 text-xs font-mono text-rose-300 break-words">
            {this.state.errorMessage}
          </div>

          {this.state.reportedErrorId && (
            <p className="text-[11px] font-mono text-[#a89b8b]">
              Error ID: {this.state.reportedErrorId}
            </p>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-sm bg-[#8b7355] hover:bg-[#a08666] text-white text-xs font-bold uppercase tracking-wider transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reload App
            </button>
            <button
              type="button"
              onClick={() =>
                this.setState({
                  hasError: false,
                  errorMessage: "",
                  errorStack: undefined,
                })
              }
              className="px-4 py-2 rounded-sm border border-[#4a3b2c] text-xs font-semibold text-[#e6dfd3] hover:bg-[#2a231d] transition-colors"
            >
              Try Recovering
            </button>
          </div>
        </div>
      </div>
    );
  }
}
