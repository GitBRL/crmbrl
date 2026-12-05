import type { ItemDaAgenda } from './agenda.api';
import {
  dataNoDia,
  faixasOcupadas,
  faixasSombreadas,
  inicioDaSemana,
  limitarSobreposicao,
  minutosDaPosicao,
  paraCampoLocal,
  posicaoDoAgora,
  posicionarBlocos,
} from './agenda-calculo';

const DIA = new Date(2026, 11, 7); // segunda-feira

function item(id: string, inicio: [number, number], fim: [number, number]): ItemDaAgenda {
  return {
    id,
    tipo: 'REUNIAO',
    titulo: id,
    status: 'PENDENTE',
    inicioEm: new Date(2026, 11, 7, inicio[0], inicio[1]).toISOString(),
    fimEm: new Date(2026, 11, 7, fim[0], fim[1]).toISOString(),
    responsavelId: 'u1',
  };
}

describe('agenda-calculo', () => {
  it('posiciona topo e altura em % das 24 horas', () => {
    const [bloco] = posicionarBlocos([item('a', [9, 0], [10, 30])], DIA);
    expect(bloco.topo).toBeCloseTo((9 / 24) * 100);
    expect(bloco.altura).toBeCloseTo((1.5 / 24) * 100);
    expect(bloco.colunas).toBe(1);
  });

  it('põe lado a lado os blocos que se sobrepõem', () => {
    const blocos = posicionarBlocos(
      [item('a', [9, 0], [11, 0]), item('b', [10, 0], [12, 0]), item('c', [13, 0], [14, 0])],
      DIA,
    );
    const por = Object.fromEntries(blocos.map((b) => [b.item.id, b]));
    expect(por['a'].colunas).toBe(2);
    expect(por['b'].colunas).toBe(2);
    expect(por['a'].coluna).not.toBe(por['b'].coluna);
    expect(por['c'].colunas).toBe(1);
  });

  it('encostar não é sobrepor', () => {
    const blocos = posicionarBlocos([item('a', [9, 0], [10, 0]), item('b', [10, 0], [11, 0])], DIA);
    expect(blocos.every((b) => b.colunas === 1)).toBe(true);
  });

  it('ignora o que é de outro dia e garante altura mínima', () => {
    const outro = {
      ...item('x', [9, 0], [9, 0]),
      inicioEm: new Date(2026, 11, 8, 9).toISOString(),
    };
    const curto = item('y', [9, 0], [9, 5]);
    const blocos = posicionarBlocos([outro, curto], DIA);
    expect(blocos).toHaveLength(1);
    expect(blocos[0].fim - blocos[0].inicio).toBeGreaterThanOrEqual(25);
  });

  it('sombreia fora do horário de trabalho e o dia sem expediente inteiro', () => {
    const horario = {
      fusoHorario: 'America/Sao_Paulo',
      dias: {
        '1': [
          { inicio: '08:00', fim: '12:00' },
          { inicio: '13:00', fim: '18:00' },
        ],
      },
    };
    const sombras = faixasSombreadas(horario, DIA);
    expect(sombras).toHaveLength(3); // 0–8, 12–13, 18–24
    expect(sombras[1].topo).toBeCloseTo((12 / 24) * 100);
    expect(sombras[1].altura).toBeCloseTo((1 / 24) * 100);
    const domingo = faixasSombreadas(horario, new Date(2026, 11, 6));
    expect(domingo).toEqual([{ topo: 0, altura: 100 }]);
  });

  it('usa o padrão (seg a sex, 8h às 18h) sem horário definido', () => {
    expect(faixasSombreadas(null, DIA)).toHaveLength(2);
    expect(faixasSombreadas(null, new Date(2026, 11, 5))).toHaveLength(1); // sábado
  });

  it('linha do agora só no dia de hoje', () => {
    const agora = new Date(2026, 11, 7, 12, 0);
    expect(posicaoDoAgora(agora, DIA)).toBeCloseTo(50);
    expect(posicaoDoAgora(agora, new Date(2026, 11, 8))).toBeNull();
  });

  it('converte posição em minutos de 30 em 30', () => {
    expect(minutosDaPosicao(0)).toBe(0);
    expect(minutosDaPosicao(0.5)).toBe(720);
    expect(minutosDaPosicao((9.74 * 60) / 1440)).toBe(9 * 60 + 30);
    expect(minutosDaPosicao(5)).toBe(1440 - 30);
  });

  it('semana começa na segunda e o campo local sai no formato esperado', () => {
    expect(inicioDaSemana(new Date(2026, 11, 6)).getDate()).toBe(30); // domingo → segunda 30/11
    expect(inicioDaSemana(DIA).getDate()).toBe(7);
    expect(paraCampoLocal(dataNoDia(DIA, 9 * 60 + 30))).toBe('2026-12-07T09:30');
  });

  it('limita a 3 lado a lado e resume o resto num "+N" que cobre o horário do grupo', () => {
    const itens = Array.from({ length: 8 }, (_, i) =>
      item(`r${i}`, [10, 0], [11, i === 7 ? 30 : 0]),
    );
    const { blocos, excedentes } = limitarSobreposicao(posicionarBlocos(itens, DIA));
    expect(blocos).toHaveLength(2);
    expect(blocos.every((b) => b.colunas === 3 && b.coluna < 2)).toBe(true);
    expect(excedentes).toHaveLength(1);
    expect(excedentes[0].quantidade).toBe(6);
    expect(excedentes[0].coluna).toBe(2);
    expect(excedentes[0].itens).toHaveLength(6);
    expect(excedentes[0].altura).toBeCloseTo((1.5 / 24) * 100);
    // Nenhum bloco passa da própria coluna.
    expect(blocos.every((b) => ((b.coluna + 1) / b.colunas) * 100 <= 100)).toBe(true);
  });

  it('até 3 sobrepostos não geram "+N"', () => {
    const itens = [
      item('a', [9, 0], [10, 0]),
      item('b', [9, 0], [10, 0]),
      item('c', [9, 0], [10, 0]),
    ];
    const { blocos, excedentes } = limitarSobreposicao(posicionarBlocos(itens, DIA));
    expect(blocos).toHaveLength(3);
    expect(excedentes).toHaveLength(0);
  });
});

describe('faixasOcupadas', () => {
  const ocupado = (ini: Date, fim: Date, titulo?: string) => ({
    usuarioId: 'u1',
    inicioEm: ini.toISOString(),
    fimEm: fim.toISOString(),
    titulo,
  });

  it('posiciona em % da grade e ordena', () => {
    const faixas = faixasOcupadas(
      [
        ocupado(new Date(2026, 11, 7, 15, 0), new Date(2026, 11, 7, 16, 0), 'Médico'),
        ocupado(new Date(2026, 11, 7, 9, 0), new Date(2026, 11, 7, 10, 30)),
      ],
      DIA,
    );
    expect(faixas.map((f) => f.inicio)).toEqual([540, 900]);
    expect(faixas[0].topo).toBeCloseTo((9 / 24) * 100);
    expect(faixas[0].altura).toBeCloseTo((1.5 / 24) * 100);
    expect(faixas[0].titulo).toBeNull();
    expect(faixas[1].titulo).toBe('Médico');
  });

  it('recorta o que atravessa a meia-noite e ignora outros dias e horários inválidos', () => {
    const faixas = faixasOcupadas(
      [
        ocupado(new Date(2026, 11, 7, 22, 0), new Date(2026, 11, 8, 2, 0)),
        ocupado(new Date(2026, 11, 6, 22, 0), new Date(2026, 11, 7, 1, 0)),
        ocupado(new Date(2026, 11, 8, 9, 0), new Date(2026, 11, 8, 10, 0)),
        { usuarioId: 'u1', inicioEm: 'x', fimEm: 'y' },
        ocupado(new Date(2026, 11, 7, 12, 0), new Date(2026, 11, 7, 11, 0)),
      ],
      DIA,
    );
    expect(faixas.map((f) => [f.inicio, f.fim])).toEqual([
      [0, 60],
      [1320, 1440],
    ]);
  });
});
