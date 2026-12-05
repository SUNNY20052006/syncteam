import type { InputHTMLAttributes, ReactNode } from 'react';

export function FormField({
  label,
  ...input
}: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }) {
  return (
    <label>
      {label}
      <input {...input} />
    </label>
  );
}
export function ErrorNotice({
  children,
  as: Tag = 'p',
}: {
  children: ReactNode;
  as?: 'p' | 'div';
}) {
  return children ? (
    <Tag className="error" role="alert">
      {children}
    </Tag>
  ) : null;
}
