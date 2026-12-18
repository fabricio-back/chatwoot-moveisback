import { isSystemLabel, applySystemLabelDefaults } from '../kanbanSystemLabels';

describe('isSystemLabel', () => {
  it('reconhece acao-*, estado-* e visita-confirmar-data', () => {
    ['acao-agendar', 'acao-x', 'estado-triagem', 'estado-perdido', 'visita-confirmar-data', 'ESTADO-VENDA'].forEach(t =>
      expect(isSystemLabel(t)).toBe(true)
    );
  });

  it('não pega etiquetas comuns nem parecidas', () => {
    ['lead', 'visita', 'visita-confirmada', 'reacao-boa', 'estado', 'acao', 'meu-estado-x', '', null, undefined].forEach(t =>
      expect(isSystemLabel(t)).toBe(false)
    );
  });
});

describe('applySystemLabelDefaults', () => {
  it('oculta etiqueta de sistema vista pela primeira vez e marca como tratada', () => {
    const r = applySystemLabelDefaults({
      titles: ['lead', 'estado-triagem', 'acao-agendar'],
      hidden: new Set(['vendido']),
      defaulted: new Set(),
    });
    expect([...r.hidden].sort()).toEqual(['acao-agendar', 'estado-triagem', 'vendido']);
    expect([...r.defaulted].sort()).toEqual(['acao-agendar', 'estado-triagem']);
    expect(r.changed).toBe(true);
  });

  it('não oculta de novo a que o usuário reexibiu', () => {
    const r = applySystemLabelDefaults({
      titles: ['estado-triagem'],
      hidden: new Set(),
      defaulted: new Set(['estado-triagem']),
    });
    expect(r.hidden.size).toBe(0);
    expect(r.changed).toBe(false);
  });

  it('não mexe em etiquetas comuns nem altera os conjuntos recebidos', () => {
    const hidden = new Set(['x']);
    const defaulted = new Set();
    const r = applySystemLabelDefaults({ titles: ['lead', 'x', 'y'], hidden, defaulted });
    expect(r.changed).toBe(false);
    expect([...r.hidden]).toEqual(['x']);
    expect(r.hidden).not.toBe(hidden);
    expect(defaulted.size).toBe(0);
  });
});
