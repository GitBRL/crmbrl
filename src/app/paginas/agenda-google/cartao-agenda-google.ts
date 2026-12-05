import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { erroDaApi } from '../../nucleo/api/erro-api';
import { AvisosService } from '../../nucleo/avisos.service';
import { ConfirmacaoService } from '../../nucleo/confirmacao.service';
import { formatarDataHora } from '../../nucleo/formatos';
import { SessaoService } from '../../nucleo/sessao/sessao.service';
import { Botao } from '../../ui/botao/botao';
import { Cartao } from '../../ui/cartao/cartao';
import { Esqueleto } from '../../ui/esqueleto/esqueleto';
import { EstadoVazio } from '../../ui/estado-vazio/estado-vazio';
import { Selo } from '../../ui/selo/selo';
import { EsperaDoLogin } from '../integracoes/login/espera-do-login';
import { LoginJanela } from '../integracoes/login/login-janela';
import { motivoDoLogin } from '../integracoes/login/login.tipos';
import { AgendaGoogleApi } from './agenda-google.api';
import { AgendaGoogleService } from './agenda-google.service';

/**
 * "Agenda do Google" do Meu perfil (G11): cada pessoa conecta a própria agenda por uma janela do
 * Google. Conectada, as reuniões em que ela é responsável vão para a agenda dela (com o link do
 * Meet) e os horários ocupados dela aparecem, sem título, na agenda dos times.
 */
@Component({
  selector: 'app-cartao-agenda-google',
  imports: [Botao, Cartao, Esqueleto, EsperaDoLogin, EstadoVazio, RouterLink, Selo],
  template: `
    <app-cartao
      class="google"
      regiao
      [nivel]="3"
      titulo="Agenda do Google"
      dica="Suas reuniões do CRM vão para a sua agenda do Google, com link do Meet. Os horários em que você já está ocupado no Google aparecem na agenda dos times, sem título."
    >
      <div class="google__corpo" data-teste="agenda-google">
        @if (carregando() && !conexao()) {
          <div aria-busy="true">
            <p class="visualmente-oculto" role="status">Carregando a sua agenda do Google…</p>
            <app-esqueleto forma="bloco" altura="6rem" />
          </div>
        } @else if (erro(); as falha) {
          @if (falha.ehSemPermissao) {
            <p class="google__nota" role="status" data-teste="sem-acesso">
              Você não tem acesso à agenda do Google. Fale com o Admin.
            </p>
          } @else {
            <app-estado-vazio
              compacto
              variante="erro"
              titulo="Não conseguimos consultar a agenda do Google"
              [falha]="falha"
              [texto]="falha.resumo"
              [codigo]="falha.ehFalhaDoServidor ? falha.requisicaoId : null"
            >
              <button appBotao type="button" variante="invertido" (click)="agenda.recarregar()">
                Tentar de novo
              </button>
            </app-estado-vazio>
          }
        } @else if (conexao(); as c) {
          @if (!c.appConfigurado) {
            <div data-teste="app-nao-configurado">
              <app-selo variante="neutro" ponto>Indisponível</app-selo>
              <p class="google__nota">
                O app do Google ainda não foi cadastrado.
                @if (ehAdmin()) {
                  Cadastre em
                  <a routerLink="/configuracoes/apps-de-login">Configurações &gt; Apps de login</a>.
                } @else {
                  Peça ao Admin para cadastrá-lo em Configurações &gt; Apps de login.
                }
              </p>
            </div>
          } @else if (c.conectada) {
            <div class="google__status">
              @if (c.estado === 'RECONECTAR') {
                <app-selo variante="coral" ponto>Reconectar</app-selo>
              } @else {
                <app-selo variante="menta" ponto>Conectada</app-selo>
              }
              @if (c.email) {
                <span class="google__quem" data-teste="email">{{ c.email }}</span>
              }
            </div>
            @if (c.estado === 'RECONECTAR') {
              <p class="google__alerta" role="alert" data-teste="reconectar">
                O Google pediu para você entrar de novo. Enquanto isso, as reuniões novas não vão
                para a sua agenda.
                @if (c.ultimoErro) {
                  <span class="google__detalhe">{{ c.ultimoErro }}</span>
                }
              </p>
            } @else if (c.conectadaEm) {
              <p class="google__nota">Conectada em {{ dataHora(c.conectadaEm) }}.</p>
            }
          } @else {
            <p class="google__nota" data-teste="nao-conectada">
              Conecte a sua agenda para gerar links do Meet e ver os seus horários ocupados.
            </p>
          }

          @if (erroDaAcao(); as mensagem) {
            <p class="google__alerta" role="alert" data-teste="erro-da-acao">{{ mensagem }}</p>
          }
          <app-espera-do-login app="google" />

          @if (c.appConfigurado) {
            <div class="google__acoes">
              <button
                appBotao
                type="button"
                [variante]="c.conectada && c.estado !== 'RECONECTAR' ? 'contorno' : 'invertido'"
                [carregando]="conectando()"
                (click)="conectar()"
              >
                {{
                  !c.conectada
                    ? 'Conectar com o Google'
                    : c.estado === 'RECONECTAR'
                      ? 'Reconectar'
                      : 'Trocar de conta'
                }}
              </button>
              @if (c.conectada) {
                <button
                  appBotao
                  type="button"
                  variante="neutro"
                  [carregando]="desconectando()"
                  (click)="desconectar()"
                >
                  Desconectar
                </button>
              }
            </div>
          }
        }
      </div>
    </app-cartao>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }

    .google__corpo {
      display: grid;
      gap: var(--esp-4);
      min-width: 0;
    }

    .google__status {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--esp-2);
      min-width: 0;
    }

    .google__quem {
      font-weight: 600;
      overflow-wrap: anywhere;
    }

    .google__nota {
      margin: 0;
      color: var(--cor-texto-suave);
      font: var(--fonte-corpo-sm);
    }

    .google__alerta {
      display: grid;
      gap: var(--esp-1);
      margin: 0;
      color: var(--cor-erro);
      font: var(--fonte-corpo-sm);
      font-weight: 500;
    }

    .google__detalhe {
      color: var(--cor-texto-suave);
      font-weight: 400;
      overflow-wrap: anywhere;
    }

    .google__acoes {
      display: flex;
      flex-wrap: wrap;
      gap: var(--esp-2);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CartaoAgendaGoogle {
  protected readonly agenda = inject(AgendaGoogleService);
  private readonly api = inject(AgendaGoogleApi);
  private readonly janela = inject(LoginJanela);
  private readonly avisos = inject(AvisosService);
  private readonly confirmacao = inject(ConfirmacaoService);
  private readonly sessao = inject(SessaoService);

  protected readonly conexao = this.agenda.conexao;
  protected readonly carregando = this.agenda.carregando;
  protected readonly erro = this.agenda.erro;
  protected readonly ehAdmin = this.sessao.ehAdmin;
  protected readonly dataHora = formatarDataHora;
  protected readonly conectando = signal(false);
  protected readonly desconectando = signal(false);
  protected readonly erroDaAcao = signal<string | null>(null);

  constructor() {
    void this.agenda.recarregar();
  }

  /** Chamado direto do clique: a janela do Google só abre sem ser barrada dentro do gesto. */
  protected async conectar(): Promise<void> {
    if (this.conectando()) {
      return;
    }
    this.erroDaAcao.set(null);
    this.conectando.set(true);
    const antes = this.conexao();
    try {
      const resultado = await this.janela.entrar({
        app: 'google',
        iniciar: () => this.api.iniciar(),
        situacao: async () => {
          const atual = await this.api.conexao();
          return {
            conectada: atual.conectada,
            precisaAtencao: atual.estado === 'RECONECTAR',
            conectadaEm: atual.conectadaEm,
          };
        },
        antes: antes?.conectada
          ? { conectadaEm: antes.conectadaEm, precisaAtencao: antes.estado === 'RECONECTAR' }
          : null,
        contexto: { integracaoId: null, nome: 'agenda-google' },
      });
      switch (resultado.tipo) {
        case 'concluido': {
          const { retorno } = resultado;
          if (retorno.resultado === 'conectado') {
            await this.agenda.recarregar();
            this.avisos.sucesso('Agenda do Google conectada.');
          } else if (retorno.resultado === 'cancelado') {
            this.avisos.info('Você não autorizou o acesso. Nada foi conectado.');
          } else {
            this.erroDaAcao.set(retorno.mensagem ?? motivoDoLogin(retorno.motivo, 'google'));
          }
          break;
        }
        case 'expirou':
          this.erroDaAcao.set('O login demorou mais de 10 minutos e venceu. Tente de novo.');
          break;
        default:
          break;
      }
    } catch (falha) {
      this.erroDaAcao.set(erroDaApi(falha).mensagem);
    } finally {
      this.conectando.set(false);
    }
  }

  protected async desconectar(): Promise<void> {
    this.erroDaAcao.set(null);
    this.desconectando.set(true);
    try {
      const ok = await this.confirmacao.confirmar({
        titulo: 'Desconectar a agenda do Google?',
        mensagem:
          'As próximas reuniões deixam de ir para a sua agenda e os seus horários do Google não aparecem mais na agenda dos times. Os eventos que já estão no Google ficam como estão.',
        confirmar: 'Desconectar',
        perigo: true,
        executar: () => this.api.desconectar(),
      });
      if (ok) {
        await this.agenda.recarregar();
        this.avisos.sucesso('Agenda do Google desconectada.');
      }
    } catch (falha) {
      this.erroDaAcao.set(erroDaApi(falha).resumo);
    } finally {
      this.desconectando.set(false);
    }
  }
}
