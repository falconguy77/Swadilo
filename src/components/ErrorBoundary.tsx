import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import type { FirestoreErrorInfo } from '../types';

interface State {
  hasError: boolean;
  message: string;
  details: FirestoreErrorInfo | null;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', details: null };
  }

  static getDerivedStateFromError(error: Error): State {
    let parsed: FirestoreErrorInfo | null = null;
    try {
      const candidate = JSON.parse(error.message);
      if (candidate && typeof candidate === 'object' && 'operationType' in candidate) {
        parsed = candidate as FirestoreErrorInfo;
      }
    } catch {
      // Plain error message
    }
    return {
      hasError: true,
      message: parsed ? parsed.error : error.message || 'An unexpected error occurred.',
      details: parsed,
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('TablePass ErrorBoundary caught:', error, info);
  }

  handleReset = (): void => {
    this.setState({ hasError: false, message: '', details: null });
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isQuota = this.state.message.toLowerCase().includes('quota exceeded');

    return (
      <div className="min-h-screen bg-[#F8F9FA] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-gray-200 rounded-2xl p-6 space-y-4">
          <div className="w-11 h-11 rounded-xl bg-rose-50 text-rose-700 flex items-center justify-center">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-xl font-semibold text-[#111315]">
              {isQuota ? 'Firestore Daily Quota Reached' : 'Something went wrong'}
            </h1>
            <p className="text-sm text-[#5B6168] leading-relaxed">
              {isQuota
                ? 'The free-tier Firestore daily usage limit has been reached. Quota resets daily at midnight Pacific.'
                : this.state.message}
            </p>
          </div>
          {this.state.details && (
            <div className="text-xs text-[#5B6168] bg-[#F8F9FA] border border-gray-200 rounded-xl p-3 font-mono-code space-y-1">
              <div>Operation: {this.state.details.operationType}</div>
              <div>Path: {this.state.details.path || 'unknown'}</div>
            </div>
          )}
          <button
            type="button"
            onClick={this.handleReset}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#111315] text-white text-sm font-medium hover:bg-[#24282C] transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            Reload TablePass
          </button>
        </div>
      </div>
    );
  }
}
