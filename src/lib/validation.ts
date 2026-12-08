import { z } from 'zod';
import { localDate } from './time';

const id = z.uuid();
export const dateField = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Unesite ispravan datum.')
  .refine(value => !value.startsWith('0000') && localDate(value).isValid, 'Unesite ispravan datum.');
const dateTime = z.iso.datetime({ offset: true });
const number = (max: number) => z.number().int().min(1).max(max);
const text = (max: number) => z.string().trim().max(max, 'Unos je predugačak.');
export const phonePattern = /^\+?[0-9][0-9 ()/-]*[0-9]$/;
const phone = text(35).refine(value => phonePattern.test(value) && /^(?:\D*\d){7,15}\D*$/.test(value),
  'Unesite telefonski broj sa 7 do 15 cifara.');
const email = z.union([z.literal(''), z.email('Unesite ispravnu e-mail adresu.')]);
export const clientFields = {
  name: text(100).min(2, 'Unesite ime i prezime.'),
  phone,
  email: text(254).pipe(email),
  note: text(500),
};
const serviceFields = {
  name: text(100).min(2, 'Unesite naziv usluge.'),
  description: text(260),
  price: number(1_000_000),
  duration: number(1440),
};
export const booking = z.object({
  action: z.literal('book'), serviceId: id, start: dateTime, key: id,
  price: number(1_000_000), duration: number(1440),
  ...clientFields,
});
const intervals = z.array(z.object({
  start: z.number().int().min(0).max(1439), end: number(1440),
})).max(12);
const week = z.array(intervals).length(7);
export const command = z.discriminatedUnion('action', [
  booking,
  z.object({ action: z.literal('service'), id: id.optional(), ...serviceFields }),
  z.object({ action: z.literal('removeService'), id }),
  z.object({ action: z.literal('move'), id, start: dateTime }),
  z.object({ action: z.literal('cancel'), id }),
  z.object({ action: z.literal('delete'), id }),
  z.object({ action: z.literal('block'), date: dateField, allDay: z.boolean(),
    start: z.number().int().min(0).max(1439), end: number(1440), reason: text(200) }),
  z.object({ action: z.literal('unblock'), id }),
  z.object({ action: z.literal('weekly'), weekly: week, previous: week, confirmed: z.boolean(), acknowledgedIds: z.array(id).max(5000).optional() }),
  z.object({ action: z.literal('exception'), date: dateField, intervals: intervals.nullable(), previous: intervals.nullable(),
    confirmed: z.boolean(), acknowledgedIds: z.array(id).max(5000).optional() }),
  z.object({ action: z.literal('reset') }),
  z.object({ action: z.literal('retryEmail'), id }),
]);
export type Command = z.infer<typeof command>;
export type BookingCommand = z.infer<typeof booking>;
export const groupFields = z.object({ date: dateField, count: z.number().int().min(3).max(100), note: text(500) });
