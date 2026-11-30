'use client';

import React, { useCallback, useEffect, useId, useRef, useState, useTransition } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react';
import { Button } from './button';
import { toast } from './toast';
import { fieldBaseClass, fieldLabelClass, fieldStateClass } from './field-styles';

export interface ActionResult {
  success?: boolean;
  error?: string;
  message?: string;
  inviteUrl?: string;
}

export interface ActionDialogProps {
  /** Trigger button label. */
  label: string;
  icon?: React.ReactNode;
  variant?: 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost';
  size?: 'sm' | 'md';
  triggerClassName?: string;
  /** Dialog heading and body. */
  title: string;
  description?: React.ReactNode;
  /** Hidden fields sent with the form. */
  fields?: Record<string, string>;
  /** Ask for a reason (sent as `reason`). */
  reason?: 'required' | 'optional';
  reasonLabel?: string;
  /** Extra form controls rendered inside the dialog (their `name`s are submitted). */
  children?: React.ReactNode;
  confirmLabel?: string;
  tone?: 'default' | 'danger';
  /** Server action. Authorization is enforced there, never here. */
  action: (formData: FormData) => Promise<ActionResult>;
  successMessage?: string;
  disabled?: boolean;
  disabledReason?: string;
}

/**
 * Confirmation dialog for console / portal decisions (approve, reject,
 * suspend, assign...). Same look and keyboard behaviour as `ConfirmDelete`.
 */
export function ActionDialog({
  label,
  icon,
  variant = 'outline',
  size = 'sm',
  triggerClassName,
  title,
  description,
  fields,
  reason,
  reasonLabel = 'Reason',
  children,
  confirmLabel,
  tone = 'default',
  action,
  successMessage = 'Saved',
  disabled,
  disabledReason,
}: ActionDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();
  const reasonId = useId();

  const close = useCallback(() => {
    if (isPending) return;
    setOpen(false);
    setError(null);
    setInviteUrl(null);
    requestAnimationFrame(() => triggerRef.current?.focus());
  }, [isPending]);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const first = panelRef.current?.querySelector<HTMLElement>('textarea, select, input:not([type=hidden]), button[type=submit]');
    first?.focus();
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
      return;
    }
    if (e.key !== 'Tab' || !panelRef.current) return;
    const focusables = panelRef.current.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), [href]'
    );
    if (focusables.length === 0) return;
    const firstEl = focusables[0];
    const lastEl = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === firstEl) {
      e.preventDefault();
      lastEl.focus();
    } else if (!e.shiftKey && document.activeElement === lastEl) {
      e.preventDefault();
      firstEl.focus();
    }
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isPending) return;
    const formData = new FormData(e.currentTarget);
    if (reason === 'required' && !String(formData.get('reason') || '').trim()) {
      setError('Please give a reason.');
      return;
    }
    setError(null);
    startTransition(async () => {
      let res: ActionResult;
      try {
        res = await action(formData);
      } catch {
        res = { error: 'The request failed. Please try again.' };
      }
      if (!res?.success) {
        setError(res?.error || 'The request failed.');
        toast.error('Not saved', res?.error);
        return;
      }
      toast.success(successMessage, res.message);
      router.refresh();
      if (res.inviteUrl) {
        setInviteUrl(res.inviteUrl);
        return;
      }
      setOpen(false);
    });
  };

  const danger = tone === 'danger';

  const dialog =
    open && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
            onClick={(e) => {
              e.stopPropagation();
              if (e.target === e.currentTarget) close();
            }}
            onKeyDown={handleKeyDown}
          >
            <div
              ref={panelRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby={titleId}
              aria-describedby={description ? descId : undefined}
              className="w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl border border-line bg-surface text-ink-soft shadow-[var(--op-pop-shadow)]"
            >
              <form onSubmit={handleSubmit}>
                {fields &&
                  Object.entries(fields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
                <div className="flex items-start gap-3 px-5 pt-5">
                  <span
                    className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                      danger ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400' : 'bg-brand/10 text-brand-ink'
                    }`}
                  >
                    {danger ? <AlertTriangle className="h-4.5 w-4.5" aria-hidden="true" /> : <CheckCircle2 className="h-4.5 w-4.5" aria-hidden="true" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 id={titleId} className="font-heading text-base font-bold text-ink leading-snug">
                      {title}
                    </h2>
                    {description && (
                      <div id={descId} className="mt-1 text-[0.8125rem] text-ink-muted leading-relaxed break-words">
                        {description}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={close}
                    disabled={isPending}
                    aria-label="Close"
                    className="-m-1 shrink-0 rounded-lg p-1.5 text-ink-subtle hover:bg-surface-hover hover:text-ink transition-colors disabled:opacity-50"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <div className="space-y-3 px-5 py-4">
                  {children}
                  {reason && (
                    <div className="space-y-1.5">
                      <label htmlFor={reasonId} className={fieldLabelClass}>
                        {reasonLabel}
                        {reason === 'required' ? <span className="text-brand-ink ml-1">*</span> : <span className="text-ink-subtle font-normal"> (optional)</span>}
                      </label>
                      <textarea
                        id={reasonId}
                        name="reason"
                        rows={3}
                        maxLength={1000}
                        disabled={isPending}
                        className={`${fieldBaseClass} ${fieldStateClass.normal} px-3.5 py-2.5 resize-none`}
                      />
                    </div>
                  )}
                  {inviteUrl && (
                    <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-3 text-[0.8125rem] text-amber-800 dark:text-amber-300 space-y-2">
                      <p>Share this single-use link with the recipient (valid for 7 days):</p>
                      <input
                        readOnly
                        value={inviteUrl}
                        onFocus={(e) => e.currentTarget.select()}
                        className={`${fieldBaseClass} ${fieldStateClass.normal} h-9 px-3 text-xs font-mono`}
                        aria-label="Invitation link"
                      />
                    </div>
                  )}
                  {error && (
                    <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-[0.8125rem] text-rose-700 dark:text-rose-300">
                      {error}
                    </div>
                  )}
                </div>

                <div className="flex flex-col-reverse gap-2 border-t border-line bg-surface-muted px-5 py-3.5 sm:flex-row sm:justify-end">
                  <Button type="button" variant="secondary" size="sm" onClick={close} disabled={isPending} className="w-full sm:w-auto">
                    {inviteUrl ? 'Done' : 'Cancel'}
                  </Button>
                  {!inviteUrl && (
                    <Button
                      type="submit"
                      variant={danger ? 'danger' : 'primary'}
                      size="sm"
                      isLoading={isPending}
                      className="w-full sm:w-auto"
                    >
                      {confirmLabel || label}
                    </Button>
                  )}
                </div>
              </form>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <span title={disabledReason} className="inline-flex">
        <Button
          ref={triggerRef}
          type="button"
          variant={variant}
          size={size}
          className={triggerClassName}
          disabled={disabled || Boolean(disabledReason)}
          onClick={(e) => {
            e.stopPropagation();
            setOpen(true);
          }}
          aria-haspopup="dialog"
        >
          {icon}
          <span>{label}</span>
        </Button>
      </span>
      {dialog}
    </>
  );
}
