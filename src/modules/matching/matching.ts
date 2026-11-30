import { SYNONYM_GROUPS } from './synonyms';

export const REQUIREMENT_WEIGHT = 3;
export const DIFFERENTIAL_WEIGHT = 1;

const PARTIAL_MATCH_RATIO = 0.5;

const STOPWORDS = new Set([
  'a',
  'o',
  'as',
  'os',
  'um',
  'uma',
  'de',
  'do',
  'da',
  'dos',
  'das',
  'em',
  'no',
  'na',
  'nos',
  'nas',
  'e',
  'ou',
  'com',
  'para',
  'por',
  'ao',
  'anos',
  'ano',
  'experiencia',
  'conhecimento',
  'conhecimentos',
  'nivel',
  'avancado',
  'intermediario',
  'basico',
  'desejavel',
  'necessario',
  'minimo',
  'superior',
  'completo',
]);

/** Minúsculas, sem acentos, símbolos de tecnologia padronizados e só letras/números separados por espaço. */
export function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/c\+\+/g, 'cpp')
    .replace(/c#/g, 'csharp')
    .replace(/\.net\b/g, 'dotnet')
    .replace(/(\p{L})\.(\p{L})/gu, '$1$2')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const VARIANT_TO_CANONICAL = new Map<string, string>();
const CANONICAL_TO_LABEL = new Map<string, string>();

for (const [label, ...variants] of SYNONYM_GROUPS) {
  const canonical = normalizeText(label);

  CANONICAL_TO_LABEL.set(canonical, label);

  for (const variant of [label, ...variants]) {
    const normalized = normalizeText(variant);

    if (normalized && !VARIANT_TO_CANONICAL.has(normalized)) {
      VARIANT_TO_CANONICAL.set(normalized, canonical);
    }
  }
}

const VARIANT_PATTERN = new RegExp(
  `(?<![\\p{L}\\p{N}])(${[...VARIANT_TO_CANONICAL.keys()]
    .sort((first, second) => second.length - first.length)
    .map(escapeRegExp)
    .join('|')})(?![\\p{L}\\p{N}])`,
  'gu',
);

/** Normaliza e troca cada variação conhecida pelo termo padrão ("ReactJS" -> "react"). */
export function canonicalizeText(value: string): string {
  return normalizeText(value).replace(
    VARIANT_PATTERN,
    (variant) => VARIANT_TO_CANONICAL.get(variant) ?? variant,
  );
}

/** Nome padronizado de uma habilidade/cargo conhecido, ou o próprio texto se não estiver na lista. */
export function standardizeLabel(value: string): string {
  const canonical = VARIANT_TO_CANONICAL.get(normalizeText(value));

  return (canonical && CANONICAL_TO_LABEL.get(canonical)) || value.trim();
}

function stem(token: string): string {
  return token.length > 3 && token.endsWith('s') ? token.slice(0, -1) : token;
}

function significantTokens(canonicalText: string): string[] {
  return canonicalText
    .split(' ')
    .filter((token) => token && !STOPWORDS.has(token) && !/^\d+$/.test(token))
    .map(stem);
}

export interface MatchableText {
  tokens: Set<string>;
}

/** Prepara um texto (currículo ou campo) uma vez para vários termos. */
export function prepareText(value: string): MatchableText {
  return { tokens: new Set(significantTokens(canonicalizeText(value))) };
}

/**
 * Verifica se um termo aparece no texto.
 * - `strict`: todas as palavras relevantes do termo precisam aparecer (filtros de busca).
 * - padrão: basta metade delas (critérios de vaga, mais tolerante).
 */
export function termMatches(
  term: string,
  text: MatchableText,
  options: { strict?: boolean } = {},
): boolean {
  const tokens = significantTokens(canonicalizeText(term));

  if (tokens.length === 0) {
    return false;
  }

  const hits = tokens.filter((token) => text.tokens.has(token)).length;
  const ratio = options.strict ? 1 : PARTIAL_MATCH_RATIO;

  return hits / tokens.length >= ratio;
}

export type CriterionKind = 'requirement' | 'differential';

export interface CriterionMatch {
  term: string;
  kind: CriterionKind;
  weight: number;
  matched: boolean;
}

export interface JobMatchResult {
  score: number | null;
  details: CriterionMatch[];
}

/** Nota ponderada: requisito pesa mais que diferencial. Devolve também o que foi atendido ou não. */
export function scoreJobMatch(
  resumeText: string,
  jobOpening: { requirements: string[]; differentials: string[] },
): JobMatchResult {
  const criteria = [
    ...jobOpening.requirements.map((term) => ({
      term,
      kind: 'requirement' as const,
      weight: REQUIREMENT_WEIGHT,
    })),
    ...jobOpening.differentials.map((term) => ({
      term,
      kind: 'differential' as const,
      weight: DIFFERENTIAL_WEIGHT,
    })),
  ];

  if (criteria.length === 0) {
    return { score: null, details: [] };
  }

  const text = prepareText(resumeText);
  const details = criteria.map((criterion) => ({
    ...criterion,
    matched: termMatches(criterion.term, text),
  }));

  const totalWeight = details.reduce((sum, item) => sum + item.weight, 0);
  const matchedWeight = details
    .filter((item) => item.matched)
    .reduce((sum, item) => sum + item.weight, 0);

  return {
    score: Math.round((matchedWeight / totalWeight) * 100),
    details,
  };
}
