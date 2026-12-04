import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { HorarioDeTrabalho } from './horario-de-trabalho';

const esperar = () => new Promise<void>((resolver) => setTimeout(resolver, 0));

const HORARIO = {
  fusoHorario: 'America/Sao_Paulo',
  dias: { '1': [{ inicio: '08:00', fim: '18:00' }] },
};

describe('HorarioDeTrabalho', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => TestBed.resetTestingModule());

  async function abrir(definido = false) {
    const fixture = TestBed.createComponent(HorarioDeTrabalho);
    fixture.componentRef.setInput('usuarioId', 'u1');
    fixture.detectChanges();
    http
      .expectOne('/api/v1/usuarios/u1')
      .flush({ id: 'u1', horarioDeTrabalho: HORARIO, horarioDeTrabalhoDefinido: definido });
    await esperar();
    fixture.detectChanges();
    return fixture;
  }

  it('carrega o horário em vigor e deixa salvar só depois de mudar', async () => {
    const fixture = await abrir();
    const raiz = fixture.nativeElement as HTMLElement;
    expect(raiz.querySelectorAll('app-editor-horario')).toHaveLength(1);
    const [salvar, padrao] = Array.from(
      raiz.querySelectorAll<HTMLButtonElement>('.horario__acoes button'),
    );
    expect(salvar.disabled).toBe(true);
    expect(padrao.disabled).toBe(true);
  });

  it('"Voltar ao padrão" envia null para a rota do horário', async () => {
    const fixture = await abrir(true);
    const raiz = fixture.nativeElement as HTMLElement;
    const padrao = raiz.querySelectorAll<HTMLButtonElement>('.horario__acoes button')[1];
    expect(padrao.disabled).toBe(false);
    padrao.click();
    await esperar();
    const patch = http.expectOne('/api/v1/usuarios/u1/horario-de-trabalho');
    expect(patch.request.method).toBe('PATCH');
    expect(patch.request.body).toEqual({ horarioDeTrabalho: null });
    patch.flush({ id: 'u1', horarioDeTrabalho: HORARIO, horarioDeTrabalhoDefinido: false });
    await esperar();
    fixture.detectChanges();
    expect(padrao.disabled).toBe(true);
  });
});

describe('HorarioDeTrabalho com o horário já conhecido', () => {
  it('não busca nada quando recebe o horário inicial', async () => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(HorarioDeTrabalho);
    fixture.componentRef.setInput('usuarioId', 'u1');
    fixture.componentRef.setInput('inicial', {
      horarioDeTrabalho: HORARIO,
      horarioDeTrabalhoDefinido: true,
    });
    fixture.detectChanges();
    http.expectNone('/api/v1/usuarios/u1');
    expect(
      (fixture.nativeElement as HTMLElement).querySelectorAll('app-editor-horario'),
    ).toHaveLength(1);
    TestBed.resetTestingModule();
  });
});
