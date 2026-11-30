import {
  prepareText,
  scoreJobMatch,
  standardizeLabel,
  termMatches,
} from './matching';

const matches = (term: string, haystack: string, strict = false) =>
  termMatches(term, prepareText(haystack), { strict });

describe('matching', () => {
  describe('sinônimos e variações', () => {
    it('casa "empilhadeira" com "operador de empilhadeira" nos dois sentidos', () => {
      expect(matches('empilhadeira', 'Operador de Empilhadeira')).toBe(true);
      expect(
        matches(
          'operador de empilhadeira',
          'experiência com empilhadeira',
          true,
        ),
      ).toBe(true);
    });

    it('casa "ReactJS" com "React"', () => {
      expect(matches('ReactJS', 'Desenvolvedor React, TypeScript')).toBe(true);
      expect(matches('React', 'trabalhei com ReactJS', true)).toBe(true);
    });

    it('ignora números e palavras genéricas do requisito', () => {
      expect(matches('5+ anos com React', 'React por 3 anos')).toBe(true);
    });

    it('não confunde Java com JavaScript', () => {
      expect(matches('Java', 'JavaScript e Node.js')).toBe(false);
    });

    it('trata símbolos de tecnologia (C#, .NET)', () => {
      expect(matches('C#', 'Backend em C Sharp')).toBe(true);
      expect(matches('.NET', 'APIs em dotnet')).toBe(true);
    });

    it('ignora acentos e plural', () => {
      expect(matches('inglês', 'ingles avancado')).toBe(true);
      expect(matches('empilhadeiras', 'empilhadeira')).toBe(true);
    });
  });

  describe('standardizeLabel', () => {
    it('devolve o nome padrão de habilidades conhecidas', () => {
      expect(standardizeLabel('reactjs')).toBe('React');
      expect(standardizeLabel('Empilhadeira')).toBe('Operador de Empilhadeira');
    });

    it('mantém o que não está na lista', () => {
      expect(standardizeLabel(' Habilidade Rara ')).toBe('Habilidade Rara');
    });
  });

  describe('scoreJobMatch', () => {
    it('pesa requisito mais que diferencial e explica o resultado', () => {
      const result = scoreJobMatch('react e excel', {
        requirements: ['ReactJS', 'Docker'],
        differentials: ['Excel'],
      });

      // pesos: React 3 (ok) + Docker 3 (falta) + Excel 1 (ok) = 4/7
      expect(result.score).toBe(57);
      expect(result.details).toEqual([
        { term: 'ReactJS', kind: 'requirement', weight: 3, matched: true },
        { term: 'Docker', kind: 'requirement', weight: 3, matched: false },
        { term: 'Excel', kind: 'differential', weight: 1, matched: true },
      ]);
    });

    it('devolve nota nula sem critérios', () => {
      expect(
        scoreJobMatch('qualquer', { requirements: [], differentials: [] }),
      ).toEqual({ score: null, details: [] });
    });
  });
});
