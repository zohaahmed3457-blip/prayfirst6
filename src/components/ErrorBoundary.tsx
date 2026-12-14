import React from 'react';

interface Props {
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  friendlyMessage: string;
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, friendlyMessage: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    let message = 'Something unexpected happened while loading PrayFirst.';
    try {
      const parsed = JSON.parse(error.message);
      if (parsed?.error && String(parsed.error).toLowerCase().includes('permission')) {
        message = 'Your session permissions changed. Please sign in again or continue locally.';
      }
    } catch {
      // Keep calm user-friendly message without exposing technical stack traces
    }
    return { hasError: true, friendlyMessage: message };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[#FAF9F6] dark:bg-[#111311] text-[#1C1D1B] dark:text-[#F2F2EE]">
          <div className="max-w-md w-full rounded-2xl border border-[#E5E4DE] dark:border-[#2A2E2A] bg-white dark:bg-[#191C19] p-6 space-y-4">
            <h1 className="text-lg font-semibold">PrayFirst</h1>
            <p className="text-sm text-[#5B5E58] dark:text-[#A0A49C] leading-relaxed">
              {this.state.friendlyMessage}
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, friendlyMessage: '' });
                window.location.reload();
              }}
              className="w-full min-h-[44px] rounded-xl bg-[#1B4D3E] hover:bg-[#153D31] dark:bg-[#2E7D63] dark:hover:bg-[#256852] text-white text-sm font-medium transition-colors"
            >
              Reload PrayFirst
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
