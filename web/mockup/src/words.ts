import { letter } from '@app/strings';
import { check, isDraft, length, limits, type Issue, type Question } from './logic.ts';

const number = new Intl.NumberFormat('id-ID');

/** What is wrong, said beside its field. */
export function explain(issue: Issue, q: Question): string {
  const over = (text: string, limit: number) => `Kelebihan ${number.format(length(text) - limit)} karakter. Paling banyak ${number.format(limit)}. Perubahan belum disimpan sampai ini dipendekkan.`;
  switch (issue.code) {
    case 'text_missing':
      return 'Pertanyaannya belum ditulis.';
    case 'option_empty':
      return q.options.length > 2 && q.type === 'multiple_choice' ? 'Masih kosong. Isi atau hapus pilihan ini.' : 'Pilihan ini masih kosong.';
    case 'correct_missing':
      return 'Jawaban benar belum ditandai.';
    case 'options_too_few':
      return 'Perlu paling sedikit 2 pilihan.';
    case 'options_too_many':
      return 'Pilihannya terlalu banyak untuk jenis soal ini.';
    case 'correct_invalid':
      return 'Tandai ulang jawaban yang benar.';
    case 'text_too_long':
      return over(q.text, limits.text);
    case 'option_too_long':
      return over(q.options[issue.option! - 1], limits.option);
    case 'explanation_too_long':
      return over(q.explanation, limits.explanation);
  }
}

const listing = new Intl.ListFormat('id-ID', { type: 'conjunction' });

const part = (issue: Issue) =>
  ({
    text_missing: 'pertanyaan',
    option_empty: `pilihan ${letter((issue.option ?? 1) - 1)}`,
    option_too_long: `pilihan ${letter((issue.option ?? 1) - 1)}`,
    correct_missing: 'jawaban benar',
    options_too_few: 'pilihan',
    options_too_many: 'pilihan',
    correct_invalid: 'jawaban benar',
    text_too_long: 'pertanyaan',
    explanation_too_long: 'penjelasan',
  })[issue.code];

/** One line for the list of questions, or nothing when the question is finished. */
export function summary(q: Question): { text: string; blocked: boolean } | null {
  const issues = check(q);
  const blocked = issues.filter((i) => !isDraft(i));
  if (blocked.length) return { text: `Terlalu panjang: ${listing.format(blocked.map(part))}`, blocked: true };
  if (!issues.length) return null;
  const empty = issues.filter((i) => i.code === 'option_empty');
  const names = empty.length > 2 ? [...new Set(issues.map((i) => (i.code === 'option_empty' ? `${empty.length} pilihan` : part(i))))] : issues.map(part);
  return { text: `Belum ada: ${listing.format(names)}`, blocked: false };
}
