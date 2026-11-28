// Caminhos da app num so sitio (o backend tem o mesmo em
// common/app-links.util.ts para os avisos push).

export type SocialTab = 'requests' | 'friends' | 'shared' | 'mine';

export const socialTabPath = (tab: SocialTab): string => `/social?tab=${tab}`;

export const friendPath = (userId: string): string => `/social/friends/${encodeURIComponent(userId)}`;

export const friendNotesPath = (userId: string): string => `/social/notes/${encodeURIComponent(userId)}`;

export const sharedNotePath = (token: string): string => `/shared/${encodeURIComponent(token)}`;

export const quizPath = (quizId: string): string => `/quizzes/${encodeURIComponent(quizId)}`;

/** Quiz partilhado: so abre com sessao iniciada e da uma copia na conta. */
export const sharedQuizPath = (token: string): string => `/quizzes/shared/${encodeURIComponent(token)}`;

/** Abre a nota no teu caderno; com share, abre tambem o painel de partilha. */
export const notebookEntryPath = (entryId: string, { share = false } = {}): string =>
  `/notebook?entry=${encodeURIComponent(entryId)}${share ? '&share=1' : ''}`;

/** Admin: perfil de uma conta (codigo de amigo e ligacoes). */
export const adminUserPath = (userId: string): string => `/users/${encodeURIComponent(userId)}`;

export const PADS_PATH = '/pad';
export const PADS_ADMIN_PATH = '/pads-admin';
export const padPath = (slug: string): string => `${PADS_PATH}/${encodeURIComponent(slug)}`;

export const CLASS_GROUPS_PATH = '/classes';
export const classGroupPath = (classGroupId: string): string => `${CLASS_GROUPS_PATH}/${encodeURIComponent(classGroupId)}`;
export const classGroupNotePath = (classGroupId: string, noteId: string): string =>
  `${classGroupPath(classGroupId)}/notes/${encodeURIComponent(noteId)}`;
export const classGroupLinkedEntryPath = (classGroupId: string, linkId: string, entryId: string): string =>
  `${classGroupPath(classGroupId)}/subjects/${encodeURIComponent(linkId)}/${encodeURIComponent(entryId)}`;

/** Login que volta para `returnTo` depois de entrar (ver Login.tsx). */
export const loginPathReturningTo = (returnTo: string): string => `/login?redirect=${encodeURIComponent(returnTo)}`;

/** Caminhos de autenticacao: nunca servem de destino depois do login. */
const AUTH_PATH_PREFIXES = ['/login', '/register', '/forgot-password', '/reset-password', '/verify-email', '/set-password', '/auth'];

/**
 * Login para onde mandar uma sessao que terminou a meio: guarda a pagina atual
 * (caminho + query) para o Login voltar a ela. Sem destino util (raiz ou
 * paginas de autenticacao) fica o /login simples.
 */
export const loginPathAfterSessionEnded = (pathname: string, search = ''): string => {
  const isAuthPath = AUTH_PATH_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  if (pathname === '/' || isAuthPath) return '/login';
  return loginPathReturningTo(pathname + search);
};
