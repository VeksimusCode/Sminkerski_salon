'use client';

import type { Client } from '@/lib/types';

const fields = [
  { key: 'name', label: 'Ime i prezime', type: 'text', autoComplete: 'name', required: true, maxLength: 100 },
  { key: 'phone', label: 'Telefon', type: 'tel', autoComplete: 'tel', required: true, maxLength: 35 },
  { key: 'email', label: 'E-mail (opciono)', type: 'email', autoComplete: 'email', required: false, maxLength: 254 },
  { key: 'note', label: 'Napomena (opciono)', type: 'text', autoComplete: 'off', required: false, maxLength: 500 },
] as const;

export const emptyClient: Client = { name: '', phone: '', email: '', note: '' };

export function ClientFields({ values, update, errors, prefix }: {
  values: Client; update: (field: keyof Client, value: string) => void; errors: Record<string, string>; prefix: string;
}) {
  return fields.map(({ key, label, type, required, maxLength, autoComplete }) => {
    const props = {
      id: prefix + '-' + key, name: key, value: values[key], required, maxLength, autoComplete,
      'aria-invalid': Boolean(errors[key]), 'aria-describedby': errors[key] ? prefix + '-' + key + '-error' : undefined,
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => update(key, event.target.value),
    };
    return <label className="field" key={key}>
      {label}
      {key === 'note' ? <textarea {...props} /> : <input type={type} {...props} />}
      {errors[key] && <small id={prefix + '-' + key + '-error'}>{errors[key]}</small>}
    </label>;
  });
}
