import { AlertTriangle, CheckCircle2 } from 'lucide-react';

export interface ToastData {
  id: number;
  type: 'success' | 'error';
  message: string;
}

export function Toast({ toast }: { toast: ToastData | null }) {
  if (!toast) return null;

  const isError = toast.type === 'error';

  return (
    <div className="pointer-events-none fixed inset-x-0 top-4 z-50 flex justify-center px-4">
      <div
        className={`flex max-w-sm items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium shadow-2xl backdrop-blur-md transition-all ${
          isError
            ? 'border-rose-500/50 bg-rose-950/90 text-rose-100'
            : 'border-amber-400/50 bg-slate-900/95 text-amber-100'
        }`}
      >
        {isError ? (
          <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
        ) : (
          <CheckCircle2 className="h-4 w-4 shrink-0 text-amber-400" />
        )}
        <span>{toast.message}</span>
      </div>
    </div>
  );
}
