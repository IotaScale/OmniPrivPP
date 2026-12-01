'use client';

import React from 'react';

/**
 * A filter <select> that applies itself on change by submitting its GET form.
 * Without JavaScript it behaves like a plain select and the form's Apply
 * button still works.
 */
export function AutoSubmitSelect(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  const { onChange, ...rest } = props;
  return (
    <select
      {...rest}
      onChange={(e) => {
        onChange?.(e);
        e.currentTarget.form?.requestSubmit();
      }}
    />
  );
}
