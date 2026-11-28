import { QUIZ_MAX_FILE_BYTES } from './quiz-format';
import { MS_PER_DAY } from '../common/time.constants';

export const MAX_QUIZZES_PER_USER = 50;
export const QUIZ_WRITES_PER_MINUTE = 30;
export const QUIZ_IMPORTS_PER_MINUTE = 10;
// Partilha: abrir um link (preview) e criar a copia no proprio perfil.
export const QUIZ_SHARE_PREVIEWS_PER_MINUTE = 30;
export const QUIZ_SHARE_ADDS_PER_MINUTE = 10;
export const QUIZ_SHARE_LISTS_PER_MINUTE = 30;
// Linhas devolvidas nas listas de partilhas e destinatarios.
export const QUIZ_SHARE_LIST_MAX = 100;
// Tentativas guardadas por quiz (as mais antigas saem).
export const QUIZ_ATTEMPTS_KEPT = 100;
// Registo de respostas por tentativa dentro de Quiz.stats (quiz-attempt-log.ts).
// O limite e no total de respostas por quiz (cerca de 150 KB no pior caso).
export const QUIZ_ATTEMPT_LOG_KEY = '@attempts';
export const QUIZ_LOG_MAX_ANSWERS = 2000;
export const QUIZ_ATTEMPT_MAX_DURATION_MS = MS_PER_DAY;
// Tempo maximo contado numa unica resposta (o resto e pausa esquecida).
export const QUIZ_QUESTION_MAX_TIME_MS = 30 * 60 * 1000;
// Id de pergunta: letras, digitos, _ e -, ate 48 caracteres.
export const QUIZ_QUESTION_ID = /^[\w-]{1,48}$/;
// POST /quizzes/import: o corpo e { quizJson: texto canonico }, com o texto ate
// QUIZ_MAX_FILE_BYTES. Dentro de uma string JSON cada byte do texto ocupa no
// maximo 2 (\" e \\ sao os piores casos; o texto canonico nao tem caracteres de
// controlo crus), mais as chaves e aspas do objeto. Assim um quiz que passa a
// verificacao de tamanho do cliente cabe sempre no limite do corpo.
export const QUIZ_IMPORT_PATH = '/quizzes/import';
export const QUIZ_JSON_ESCAPE_FACTOR = 2;
export const QUIZ_IMPORT_BODY_OVERHEAD_BYTES = 1024;
export const QUIZ_IMPORT_BODY_LIMIT =
  QUIZ_MAX_FILE_BYTES * QUIZ_JSON_ESCAPE_FACTOR +
  QUIZ_IMPORT_BODY_OVERHEAD_BYTES;
