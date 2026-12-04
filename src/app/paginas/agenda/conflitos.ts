import { formatarHora } from '../../nucleo/formatos';
import type { ConflitoDeReuniao } from '../atividades/atividades.api';

/** "Reunião com a Ana (10:00 às 11:00)" de cada conflito, para o aviso e a confirmação. */
export function linhasDeConflito(conflitos: readonly ConflitoDeReuniao[]): readonly string[] {
  return conflitos.map(
    (c) => `${c.titulo} (${formatarHora(c.inicioEm)} às ${formatarHora(c.fimEm)})`,
  );
}

/** Frase do aviso depois de salvar uma reunião que se sobrepõe a outras. */
export function avisoDeConflitos(conflitos: readonly ConflitoDeReuniao[]): string {
  const linhas = linhasDeConflito(conflitos);
  return conflitos.length === 1
    ? `Atenção: essa reunião se sobrepõe a ${linhas[0]}.`
    : `Atenção: essa reunião se sobrepõe a ${conflitos.length} reuniões: ${linhas.join('; ')}.`;
}
