import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ErroApi } from '../../../nucleo/api/erro-api';
import { entrarComo } from '../../../nucleo/sessao/sessao-de-teste';
import { ImportarPacoteSdr, lerPacote } from './importar-pacote-sdr';
import { SdrConfigApi } from './sdr.api';
import type { ResumoPacoteSdr } from './sdr.tipos';

const texto = (e: Element | null | undefined) => e?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

const RESUMO: ResumoPacoteSdr = {
  configuracao: {
    alteracoes: [{ campo: 'nomeAssistente', antes: 'Bia', depois: 'Bee' }],
  },
  artigos: {
    novos: ['Prazos'],
    atualizados: ['Preços'],
    inativados: ['Rascunho velho'],
    mantidos: 3,
  },
  criterios: { novos: ['curso'], atualizados: [], inativados: ['cidade'], mantidos: 2 },
  avisos: ['configuracao.inventado não é um campo da configuração do SDR e foi ignorado.'],
};

describe('lerPacote', () => {
  it('aceita um objeto JSON e explica o que está errado', () => {
    expect(lerPacote('{"artigos": []}')).toEqual({ pacote: { artigos: [] } });
    expect(lerPacote('  ').erro).toContain('Escolha um arquivo');
    expect(lerPacote('{ vazio').erro).toContain('não é um JSON válido');
    expect(lerPacote('[1]').erro).toContain('objeto JSON');
    expect(lerPacote(`{"a":"${'x'.repeat(1_000_001)}"}`).erro).toContain('1 MB');
  });
});

describe('Importar pacote do SDR (R31.28)', () => {
  let api: Record<string, ReturnType<typeof vi.fn>>;
  let fixture: ComponentFixture<ImportarPacoteSdr>;
  let raiz: HTMLElement;
  const esperar = async () => {
    for (let i = 0; i < 5; i++) {
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    }
    await fixture.whenStable();
  };
  const botao = (rotulo: string) =>
    Array.from(raiz.querySelectorAll('button')).find((b) => texto(b) === rotulo) as
      HTMLButtonElement | undefined;
  const colar = async (conteudo: string) => {
    const area = raiz.querySelector('textarea') as HTMLTextAreaElement;
    area.value = conteudo;
    area.dispatchEvent(new Event('input', { bubbles: true }));
    await esperar();
  };

  function montar(papel: 'ADMIN' | 'COMERCIAL' = 'ADMIN') {
    api = {
      previaDoPacote: vi.fn(() => Promise.resolve(RESUMO)),
      aplicarPacote: vi.fn(() => Promise.resolve(RESUMO)),
    };
    TestBed.configureTestingModule({ providers: [{ provide: SdrConfigApi, useValue: api }] });
    entrarComo(papel);
    fixture = TestBed.createComponent(ImportarPacoteSdr);
    raiz = fixture.nativeElement;
    fixture.detectChanges();
  }
  afterEach(() => TestBed.resetTestingModule());

  describe('Admin', () => {
    beforeEach(async () => {
      montar();
      await esperar();
      botao('Importar pacote')!.click();
      await esperar();
    });

    it('mostra o resumo da prévia sem aplicar', async () => {
      await colar('{"configuracao":{"nomeAssistente":"Bee"}}');
      expect(botao('Aplicar')!.disabled).toBe(true);
      botao('Conferir')!.click();
      await esperar();
      expect(api['previaDoPacote']).toHaveBeenCalledWith({
        configuracao: { nomeAssistente: 'Bee' },
      });
      expect(api['aplicarPacote']).not.toHaveBeenCalled();
      const t = texto(raiz);
      expect(t).toContain('nomeAssistente: Bia → Bee');
      expect(t).toContain('1 novo(s), 1 atualizado(s), 1 inativado(s), 3 sem mudança');
      expect(t).toContain('Novos: Prazos');
      expect(t).toContain('Inativados: cidade');
      expect(t).toContain('foi ignorado');
      expect(botao('Aplicar')!.disabled).toBe(false);
    });

    it('aplica, avisa o pai e fecha', async () => {
      const aplicou = vi.fn();
      fixture.componentInstance.aplicado.subscribe(aplicou);
      await colar('{"artigos":[]}');
      botao('Conferir')!.click();
      await esperar();
      botao('Aplicar')!.click();
      await esperar();
      expect(api['aplicarPacote']).toHaveBeenCalledWith({ artigos: [] });
      expect(aplicou).toHaveBeenCalledTimes(1);
    });

    it('mudar o texto depois de conferir exige conferir de novo', async () => {
      await colar('{"artigos":[]}');
      botao('Conferir')!.click();
      await esperar();
      await colar('{"criterios":[]}');
      expect(botao('Aplicar')!.disabled).toBe(true);
      expect(texto(raiz)).not.toContain('O que muda');
    });

    it('mostra o erro de JSON sem chamar a API', async () => {
      await colar('{ quebrado');
      botao('Conferir')!.click();
      await esperar();
      expect(api['previaDoPacote']).not.toHaveBeenCalled();
      expect(texto(raiz)).toContain('não é um JSON válido');
    });

    it('mostra o erro da API dizendo onde está e não aplica', async () => {
      api['previaDoPacote'].mockRejectedValue(
        new ErroApi({
          status: 400,
          codigo: 'dados_invalidos',
          mensagemDaApi: 'Dados inválidos — criterios[3].peso: deve ser no mínimo 1.',
          detalhes: {
            campos: [{ campo: 'criterios[3].peso', mensagens: ['deve ser no mínimo 1'] }],
          },
        }),
      );
      await colar('{"criterios":[]}');
      botao('Conferir')!.click();
      await esperar();
      expect(texto(raiz)).toContain('criterios[3].peso');
      expect(botao('Aplicar')!.disabled).toBe(true);
    });
  });

  it('quem não é Admin não vê o botão', async () => {
    montar('COMERCIAL');
    await esperar();
    expect(botao('Importar pacote')).toBeUndefined();
  });
});
