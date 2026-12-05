import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ErroApi } from '../../nucleo/api/erro-api';
import { AgendaGoogleApi } from './agenda-google.api';
import { ConexoesGoogle } from './conexoes-google';

const texto = (e: Element | null | undefined) => e?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

describe('ConexoesGoogle', () => {
  let fixture: ComponentFixture<ConexoesGoogle>;
  let conexoes: ReturnType<typeof vi.fn>;

  const esperar = async () => {
    for (let i = 0; i < 4; i++) {
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    }
  };
  async function criar(resultado: unknown) {
    conexoes = vi.fn(() =>
      resultado instanceof Error ? Promise.reject(resultado) : Promise.resolve(resultado),
    );
    TestBed.configureTestingModule({
      providers: [{ provide: AgendaGoogleApi, useValue: { conexoes } }],
    });
    fixture = TestBed.createComponent(ConexoesGoogle);
    fixture.detectChanges();
    await esperar();
  }
  afterEach(() => TestBed.resetTestingModule());

  it('lista vazia: diz que ninguém conectou', async () => {
    await criar([]);
    expect(fixture.nativeElement.querySelector('[data-teste="conexoes-vazio"]')).not.toBeNull();
  });

  it('erro: alerta e "Tentar de novo" consulta de novo', async () => {
    await criar(new ErroApi({ status: 500, codigo: 'erro_interno' }));
    expect(fixture.nativeElement.querySelector('[role="alert"]')).not.toBeNull();
    conexoes.mockResolvedValue([]);
    (Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[])
      .find((b) => texto(b) === 'Tentar de novo')!
      .click();
    await esperar();
    expect(conexoes).toHaveBeenCalledTimes(2);
    expect(fixture.nativeElement.querySelector('[data-teste="conexoes-vazio"]')).not.toBeNull();
  });
});
