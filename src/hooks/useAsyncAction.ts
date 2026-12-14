import { useState, useCallback, useRef } from 'react';
import toast from 'react-hot-toast';

export interface UseAsyncActionOptions<TArgs extends any[], TResult> {
  successMessage?: string | ((result: TResult, ...args: TArgs) => string);
  errorMessage?: string | ((err: Error) => string);
  onSuccess?: (result: TResult, ...args: TArgs) => void;
  onError?: (err: Error, ...args: TArgs) => void;
  showSuccessToast?: boolean;
  showErrorToast?: boolean;
}

export interface UseAsyncActionResult<TArgs extends any[], TResult> {
  pending: boolean;
  error: string | null;
  run: (...args: TArgs) => Promise<TResult | null>;
  reset: () => void;
}

export function useAsyncAction<TArgs extends any[] = [], TResult = unknown>(
  action: (...args: TArgs) => Promise<TResult>,
  options: UseAsyncActionOptions<TArgs, TResult> = {}
): UseAsyncActionResult<TArgs, TResult> {
  const {
    successMessage,
    errorMessage,
    onSuccess,
    onError,
    showSuccessToast = true,
    showErrorToast = true,
  } = options;

  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);
  const inFlightRef = useRef(false);

  const run = useCallback(
    async (...args: TArgs): Promise<TResult | null> => {
      if (inFlightRef.current) return null;
      inFlightRef.current = true;
      setPending(true);
      setError(null);
      try {
        const result = await action(...args);
        if (!mountedRef.current) return result;
        if (showSuccessToast && successMessage) {
          const msg = typeof successMessage === 'function' ? successMessage(result, ...args) : successMessage;
          if (msg) toast.success(msg);
        }
        onSuccess?.(result, ...args);
        return result;
      } catch (e: any) {
        if (!mountedRef.current) return null;
        const err = e instanceof Error ? e : new Error(String(e?.message || e));
        setError(err.message);
        if (showErrorToast) {
          const msg = errorMessage ? (typeof errorMessage === 'function' ? errorMessage(err) : errorMessage) : err.message;
          if (msg) toast.error(msg);
        }
        onError?.(err, ...args);
        return null;
      } finally {
        inFlightRef.current = false;
        if (mountedRef.current) setPending(false);
      }
    },
    [action, successMessage, errorMessage, onSuccess, onError, showSuccessToast, showErrorToast]
  );

  const reset = useCallback(() => {
    setError(null);
    setPending(false);
  }, []);

  return { pending, error, run, reset };
}
