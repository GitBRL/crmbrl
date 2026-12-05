/**
 * Tipos dos apps de login (`/configuracoes/apps-de-login`; REGRAS-DE-NEGOCIO R32.22): o app da
 * Meta, do Typeform e do RD Station, cadastrado uma vez e usado por todos os assistentes.
 */

export type AplicativoDeLogin = 'META' | 'TYPEFORM' | 'RD_STATION' | 'GOOGLE';

export interface UsoDoApp {
  readonly conexoes: number;
  readonly canais: number;
  readonly integracoes: number;
}

export interface WebhookDoAppMeta {
  readonly url: string;
  readonly tokenVerificacao: string;
  readonly campos: readonly string[];
}

export interface AppDeLogin {
  readonly aplicativo: AplicativoDeLogin;
  readonly nome: string;
  readonly configurado: boolean;
  readonly clientId: string | null;
  /** O segredo nunca sai da API: só uma máscara. */
  readonly segredoMascarado: string | null;
  readonly enderecoDeRetorno: string;
  readonly emUso: UsoDoApp;
  readonly escopos: readonly string[];
  /** Só o app da Meta, depois de configurado. */
  readonly webhook: WebhookDoAppMeta | null;
  readonly atualizadoEm: string | null;
  readonly atualizadoPor: { readonly id: string; readonly nome: string } | null;
}

export interface DadosDoApp {
  readonly clientId: string;
  readonly segredo?: string;
  readonly confirmarTroca?: boolean;
}

export const ORDEM_DOS_APPS: readonly AplicativoDeLogin[] = [
  'META',
  'TYPEFORM',
  'RD_STATION',
  'GOOGLE',
];

/** O Client ID de um app do Google termina assim (G11). */
export const SUFIXO_CLIENT_ID_GOOGLE = '.apps.googleusercontent.com';

/** Arquivo do logotipo dos apps que não estão no catálogo de aplicativos de integração. */
export const ARQUIVO_DO_LOGOTIPO: Partial<Readonly<Record<AplicativoDeLogin, string>>> = {
  GOOGLE: '/assets/integracoes/google.svg',
};

/** Qual logotipo do catálogo de aplicativos representa cada app de login. */
export const LOGOTIPO_DO_APP = {
  META: 'FACEBOOK_LEAD_ADS',
  TYPEFORM: 'TYPEFORM',
  RD_STATION: 'RD_STATION',
  GOOGLE: null,
} as const;

export interface TextosDoApp {
  readonly rotuloDoId: string;
  readonly rotuloDoSegredo: string;
  readonly ondeFica: string;
  readonly ondeCadastrarRetorno: string;
  readonly passos: readonly string[];
}

export const TEXTOS_DOS_APPS: Readonly<Record<AplicativoDeLogin, TextosDoApp>> = {
  META: {
    rotuloDoId: 'ID do app',
    rotuloDoSegredo: 'Segredo do app',
    ondeFica: 'Configurações do app > Básico, no painel de desenvolvedores da Meta.',
    ondeCadastrarRetorno:
      'URIs de redirecionamento OAuth válidos, nas configurações do Login do Facebook do app.',
    passos: [
      'Em developers.facebook.com, crie um app do tipo Empresa.',
      'Em Configurações > Básico, cole o domínio mostrado aqui em Domínios do app, cole a URL do site em Site (use + Adicionar plataforma se o bloco Site não existir) e salve.',
      'Adicione o produto Login do Facebook, abra as configurações dele e cole o endereço de retorno acima em URIs de redirecionamento OAuth válidos.',
      'Adicione o produto Webhooks, escolha Page e cole o endereço e o token de verificação mostrados aqui; assine o campo leadgen.',
      'Ainda em Configurações > Básico, copie o ID e o segredo do app para os campos acima.',
      'Peça a permissão leads_retrieval na Análise de apps e libere o CRM em Leads Access.',
    ],
  },
  TYPEFORM: {
    rotuloDoId: 'Client ID',
    rotuloDoSegredo: 'Client secret',
    ondeFica: 'Typeform, em Account > Developer apps, ao registrar o aplicativo.',
    ondeCadastrarRetorno: 'Redirect URI(s), no formulário de registro do aplicativo.',
    passos: [
      'No Typeform, abra Account > Developer apps e escolha Register a new app.',
      'Dê um nome e o endereço do CRM, e cole o endereço de retorno acima em Redirect URI(s).',
      'Copie o Client ID e o Client secret que o Typeform mostra uma vez só.',
      'Cole os dois nos campos acima e salve.',
    ],
  },
  RD_STATION: {
    rotuloDoId: 'Client ID',
    rotuloDoSegredo: 'Client secret',
    ondeFica: 'App Store do RD Station, ao criar o aplicativo.',
    ondeCadastrarRetorno: 'URL de callback, no cadastro do aplicativo.',
    passos: [
      'No RD Station, abra a App Store > Criar aplicativo (conta de desenvolvedor).',
      'Cole o endereço de retorno acima como URL de callback.',
      'Copie o Client ID e o Client secret do aplicativo.',
      'Cole os dois nos campos acima e salve.',
    ],
  },
  GOOGLE: {
    rotuloDoId: 'Client ID',
    rotuloDoSegredo: 'Client secret',
    ondeFica:
      'Google Cloud, em APIs e serviços > Credenciais, na credencial do tipo Aplicativo da Web.',
    ondeCadastrarRetorno: 'URIs de redirecionamento autorizados, na credencial do Google Cloud.',
    passos: [
      'No console.cloud.google.com, crie um projeto (ou use um existente) e ative a Google Calendar API em APIs e serviços > Biblioteca.',
      'Em Tela de consentimento OAuth, escolha Interna se a sua empresa usa o Google Workspace (não exige verificação) ou Externa e adicione as pessoas em Usuários de teste.',
      'Adicione o escopo .../auth/calendar.events (ver e editar eventos).',
      'Em Credenciais, crie um ID do cliente OAuth do tipo Aplicativo da Web e cole o endereço de retorno acima em URIs de redirecionamento autorizados.',
      'Copie o Client ID (termina em .apps.googleusercontent.com) e o Client secret para os campos acima e salve.',
      'Cada pessoa conecta a própria agenda em Configurações > Meu perfil.',
    ],
  },
};

export function resumoDoUso(uso: UsoDoApp): string {
  const partes: string[] = [];
  const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;
  if (uso.conexoes) {
    partes.push(plural(uso.conexoes, 'conexão', 'conexões'));
  }
  if (uso.canais) {
    partes.push(plural(uso.canais, 'canal', 'canais'));
  }
  if (uso.integracoes) {
    partes.push(plural(uso.integracoes, 'integração', 'integrações'));
  }
  return partes.length ? partes.join(', ') : 'Nada usa este app ainda';
}

export function haUso(uso: UsoDoApp): boolean {
  return uso.conexoes + uso.canais + uso.integracoes > 0;
}

export interface ValoresDoPainelDaMeta {
  readonly dominio: string;
  readonly site: string;
  readonly local: boolean;
  readonly semHttps: boolean;
}

const HOSTS_LOCAIS = /^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$/i;

export function valoresDoPainelDaMeta(enderecoDeRetorno: string): ValoresDoPainelDaMeta | null {
  let url: URL;
  try {
    url = new URL(enderecoDeRetorno);
  } catch {
    return null;
  }
  return {
    dominio: url.hostname,
    site: url.origin,
    local: HOSTS_LOCAIS.test(url.hostname),
    semHttps: url.protocol !== 'https:',
  };
}

export function avisoDoPainelDaMeta(valores: ValoresDoPainelDaMeta): string | null {
  if (valores.local) {
    return 'A Meta não aceita endereços locais em Domínios do app. Para testar, mantenha o app em modo de desenvolvimento e cadastre só o endereço de retorno nos URIs de redirecionamento, ou publique o CRM num endereço https.';
  }
  if (valores.semHttps) {
    return 'A Meta só carrega o login em endereços https. Publique o CRM com https e ajuste o endereço público do CRM.';
  }
  return null;
}
