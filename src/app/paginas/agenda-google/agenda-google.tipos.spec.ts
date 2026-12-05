import { describe, expect, it } from 'vitest';

import { linkDoEventoValido, linkDoMeetValido, temDadosDoGoogle } from './agenda-google.tipos';

describe('agenda-google.tipos', () => {
  it('só aceita link do Meet em https no domínio do Meet', () => {
    expect(linkDoMeetValido('https://meet.google.com/abc-defg-hij')).toBe(
      'https://meet.google.com/abc-defg-hij',
    );
    expect(linkDoMeetValido('http://meet.google.com/abc-defg-hij')).toBeNull();
    expect(linkDoMeetValido('https://meet.google.com.mau.example/x')).toBeNull();
    expect(linkDoMeetValido('javascript:alert(1)')).toBeNull();
    expect(linkDoMeetValido('não é um endereço')).toBeNull();
    expect(linkDoMeetValido(null)).toBeNull();
  });

  it('só aceita link do evento em https no domínio do Google', () => {
    expect(linkDoEventoValido('https://www.google.com/calendar/event?eid=abc')).not.toBeNull();
    expect(linkDoEventoValido('https://calendar.google.com/calendar/event?eid=abc')).not.toBeNull();
    expect(linkDoEventoValido('https://google.com.mau.example/x')).toBeNull();
    expect(linkDoEventoValido('ftp://calendar.google.com/x')).toBeNull();
  });

  it('diz se há algo do Google para mostrar', () => {
    expect(temDadosDoGoogle(null)).toBe(false);
    expect(temDadosDoGoogle({ gerarMeet: true })).toBe(false);
    expect(temDadosDoGoogle({ sincronizacao: { estado: 'OK', erro: null, em: null } })).toBe(true);
    expect(temDadosDoGoogle({ meetLink: 'https://meet.google.com/a-b-c' })).toBe(true);
  });
});
