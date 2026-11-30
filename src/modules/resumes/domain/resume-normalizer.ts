import { standardizeLabel } from '../../matching/matching';
import type { ResumeData } from './resume-data';

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.filter((value) => value.length > 0))];
}

function toStringArray(value: unknown): string[] {
  const items = Array.isArray(value) ? value : value ? [value] : [];

  return items
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim());
}

function toSalaryNumber(value: unknown): number | undefined {
  const parsed = typeof value === 'number' ? value : Number(value);

  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

/**
 * Padroniza o que a IA extraiu: habilidades conhecidas viram o nome padrão
 * (sem duplicatas) e os campos novos chegam com tipo previsível.
 */
export function normalizeResumeData(data: ResumeData): ResumeData {
  const driverLicense = uniqueStrings(
    toStringArray(data.driverLicense).map((category) => category.toUpperCase()),
  );
  const availability =
    typeof data.availability === 'string' ? data.availability.trim() : '';

  return {
    ...data,
    skills: uniqueStrings(toStringArray(data.skills).map(standardizeLabel)),
    driverLicense,
    availability,
    salaryExpectation: toSalaryNumber(data.salaryExpectation),
  };
}
