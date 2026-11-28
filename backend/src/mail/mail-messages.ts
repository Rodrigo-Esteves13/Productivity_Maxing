// Texts of the deadline reminder email, per language. User does not store the
// app language; the only stored one is that of the push subscriptions (the app
// language on that device, see push-messages.ts). No subscription or unknown language
// -> English. The other emails (reset, verification, password link) are still
// English only: they are requested without a session and there is no trusted language.
import { PUSH_LANGUAGES, type PushLanguage } from '../push/push-messages';

export type MailLanguage = PushLanguage;

interface DeadlineEmailText {
  /** {title} */
  subjectOne: string;
  /** {count} */
  subjectMany: string;
  titleOne: string;
  titleMany: string;
  button: string;
  footer: string;
  /** {date} */
  dueOn: string;
  /** {hours} */
  dueInHours: string;
}

// Intl locale for the date "due Mon 3 Nov" in each language.
export const MAIL_DATE_LOCALE: Record<MailLanguage, string> = {
  en: 'en-GB',
  pt: 'pt-PT',
  es: 'es-ES',
  zh: 'zh-CN',
  ja: 'ja-JP',
  ko: 'ko-KR',
  fr: 'fr-FR',
  de: 'de-DE',
};

const DEADLINE_EMAIL: Record<MailLanguage, DeadlineEmailText> = {
  en: {
    subjectOne: 'Due soon: {title}',
    subjectMany: '{count} tasks due soon',
    titleOne: 'A task is due soon',
    titleMany: 'Tasks due soon',
    button: 'Open my tasks',
    footer:
      'You get this because deadline reminders are on. Turn them off any time in Profile > Preferences.',
    dueOn: 'due {date}',
    dueInHours: 'due in about {hours}h',
  },
  pt: {
    subjectOne: 'Prazo a chegar: {title}',
    subjectMany: '{count} tarefas com prazo a chegar',
    titleOne: 'Uma tarefa tem o prazo a chegar',
    titleMany: 'Tarefas com prazo a chegar',
    button: 'Abrir as minhas tarefas',
    footer:
      'Recebes isto porque os lembretes de prazos estão ligados. Desliga-os quando quiseres em Perfil > Preferências.',
    dueOn: 'prazo {date}',
    dueInHours: 'prazo daqui a cerca de {hours}h',
  },
  es: {
    subjectOne: 'Vence pronto: {title}',
    subjectMany: '{count} tareas vencen pronto',
    titleOne: 'Una tarea vence pronto',
    titleMany: 'Tareas que vencen pronto',
    button: 'Abrir mis tareas',
    footer:
      'Recibes esto porque los recordatorios de plazos están activados. Desactívalos cuando quieras en Perfil > Preferencias.',
    dueOn: 'vence {date}',
    dueInHours: 'vence en unas {hours} h',
  },
  fr: {
    subjectOne: 'Échéance proche : {title}',
    subjectMany: '{count} tâches arrivent à échéance',
    titleOne: 'Une tâche arrive à échéance',
    titleMany: 'Tâches qui arrivent à échéance',
    button: 'Ouvrir mes tâches',
    footer:
      'Tu reçois ceci parce que les rappels d’échéance sont activés. Désactive-les quand tu veux dans Profil > Préférences.',
    dueOn: 'échéance {date}',
    dueInHours: 'échéance dans environ {hours} h',
  },
  de: {
    subjectOne: 'Bald fällig: {title}',
    subjectMany: '{count} Aufgaben bald fällig',
    titleOne: 'Eine Aufgabe ist bald fällig',
    titleMany: 'Bald fällige Aufgaben',
    button: 'Meine Aufgaben öffnen',
    footer:
      'Du bekommst das, weil Fristerinnerungen aktiv sind. Du kannst sie jederzeit unter Profil > Einstellungen ausschalten.',
    dueOn: 'fällig {date}',
    dueInHours: 'fällig in etwa {hours} Std.',
  },
  ja: {
    subjectOne: 'まもなく期限: {title}',
    subjectMany: '{count} 件のタスクがまもなく期限です',
    titleOne: 'まもなく期限のタスクがあります',
    titleMany: 'まもなく期限のタスク',
    button: 'タスクを開く',
    footer:
      '期限リマインダーがオンのため、このメールが届いています。プロフィール > 設定からいつでもオフにできます。',
    dueOn: '期限 {date}',
    dueInHours: '約 {hours} 時間後に期限',
  },
  ko: {
    subjectOne: '곧 마감: {title}',
    subjectMany: '{count}개의 작업이 곧 마감됩니다',
    titleOne: '곧 마감되는 작업이 있습니다',
    titleMany: '곧 마감되는 작업',
    button: '내 작업 열기',
    footer:
      '마감 알림이 켜져 있어서 이 메일을 받았습니다. 프로필 > 환경설정에서 언제든지 끌 수 있습니다.',
    dueOn: '마감 {date}',
    dueInHours: '약 {hours}시간 후 마감',
  },
  zh: {
    subjectOne: '即将到期：{title}',
    subjectMany: '{count} 个任务即将到期',
    titleOne: '有一个任务即将到期',
    titleMany: '即将到期的任务',
    button: '打开我的任务',
    footer:
      '你收到这封邮件是因为开启了截止提醒。可随时在 个人资料 > 偏好设置 中关闭。',
    dueOn: '{date} 到期',
    dueInHours: '约 {hours} 小时后到期',
  },
};

export function resolveMailLanguage(
  lang: string | null | undefined,
): MailLanguage {
  return (PUSH_LANGUAGES as readonly string[]).includes(lang ?? '')
    ? (lang as MailLanguage)
    : 'en';
}

export function deadlineEmailText(
  lang: string | null | undefined,
): DeadlineEmailText {
  return DEADLINE_EMAIL[resolveMailLanguage(lang)];
}

// New device alert email (see NewDeviceAlertService).
interface NewDeviceEmailText {
  subject: string;
  title: string;
  intro: string;
  /** {browser} {os} */
  deviceLine: string;
  deviceLabel: string;
  networkLabel: string;
  timeLabel: string;
  /** Shown when the browser, the system or the IP were not recognized. */
  unknown: string;
  button: string;
  footer: string;
}

const NEW_DEVICE_EMAIL: Record<MailLanguage, NewDeviceEmailText> = {
  en: {
    subject: 'New sign-in to your account',
    title: 'New sign-in to your account',
    intro: 'We noticed a sign-in from a device we have not seen before.',
    deviceLine: '{browser} on {os}',
    deviceLabel: 'Device',
    networkLabel: 'Network',
    timeLabel: 'Time',
    unknown: 'unknown',
    button: 'Review my devices',
    footer:
      'If this was you, no action is needed. If not, open Devices and sign that device out, then change your password.',
  },
  pt: {
    subject: 'Novo início de sessão na tua conta',
    title: 'Novo início de sessão na tua conta',
    intro:
      'Detetámos um início de sessão a partir de um dispositivo que ainda não conhecíamos.',
    deviceLine: '{browser} em {os}',
    deviceLabel: 'Dispositivo',
    networkLabel: 'Rede',
    timeLabel: 'Hora',
    unknown: 'desconhecida',
    button: 'Ver os meus dispositivos',
    footer:
      'Se foste tu, não precisas de fazer nada. Se não, abre Dispositivos e termina essa sessão, e depois muda a password.',
  },
  es: {
    subject: 'Nuevo inicio de sesión en tu cuenta',
    title: 'Nuevo inicio de sesión en tu cuenta',
    intro:
      'Detectamos un inicio de sesión desde un dispositivo que no conocíamos.',
    deviceLine: '{browser} en {os}',
    deviceLabel: 'Dispositivo',
    networkLabel: 'Red',
    timeLabel: 'Hora',
    unknown: 'desconocida',
    button: 'Ver mis dispositivos',
    footer:
      'Si fuiste tú, no tienes que hacer nada. Si no, abre Dispositivos y cierra esa sesión, y después cambia tu contraseña.',
  },
  fr: {
    subject: 'Nouvelle connexion à ton compte',
    title: 'Nouvelle connexion à ton compte',
    intro:
      'Nous avons détecté une connexion depuis un appareil que nous ne connaissions pas.',
    deviceLine: '{browser} sur {os}',
    deviceLabel: 'Appareil',
    networkLabel: 'Réseau',
    timeLabel: 'Heure',
    unknown: 'inconnu',
    button: 'Voir mes appareils',
    footer:
      'Si c’était toi, rien à faire. Sinon, ouvre Appareils et déconnecte cet appareil, puis change ton mot de passe.',
  },
  de: {
    subject: 'Neue Anmeldung bei deinem Konto',
    title: 'Neue Anmeldung bei deinem Konto',
    intro:
      'Wir haben eine Anmeldung von einem bisher unbekannten Gerät bemerkt.',
    deviceLine: '{browser} auf {os}',
    deviceLabel: 'Gerät',
    networkLabel: 'Netzwerk',
    timeLabel: 'Zeit',
    unknown: 'unbekannt',
    button: 'Meine Geräte ansehen',
    footer:
      'Wenn du das warst, musst du nichts tun. Falls nicht, öffne Geräte, melde dieses Gerät ab und ändere dann dein Passwort.',
  },
  ja: {
    subject: 'アカウントへの新しいログイン',
    title: 'アカウントへの新しいログイン',
    intro: '見覚えのないデバイスからのログインを検出しました。',
    deviceLine: '{os} の {browser}',
    deviceLabel: 'デバイス',
    networkLabel: 'ネットワーク',
    timeLabel: '日時',
    unknown: '不明',
    button: 'デバイスを確認する',
    footer:
      'ご本人の場合は何もする必要はありません。違う場合は、デバイス画面でそのデバイスをログアウトし、パスワードを変更してください。',
  },
  ko: {
    subject: '계정에 새 로그인',
    title: '계정에 새 로그인',
    intro: '처음 보는 기기에서 로그인한 것을 감지했습니다.',
    deviceLine: '{os}의 {browser}',
    deviceLabel: '기기',
    networkLabel: '네트워크',
    timeLabel: '시간',
    unknown: '알 수 없음',
    button: '내 기기 확인하기',
    footer:
      '본인이라면 아무것도 하지 않아도 됩니다. 아니라면 기기 메뉴에서 해당 기기를 로그아웃하고 비밀번호를 변경하세요.',
  },
  zh: {
    subject: '你的账户有新的登录',
    title: '你的账户有新的登录',
    intro: '我们发现有一台未曾见过的设备登录了你的账户。',
    deviceLine: '{os} 上的 {browser}',
    deviceLabel: '设备',
    networkLabel: '网络',
    timeLabel: '时间',
    unknown: '未知',
    button: '查看我的设备',
    footer:
      '如果是你本人，无需操作。如果不是，请在“设备”中退出该设备，然后修改密码。',
  },
};

export function newDeviceEmailText(
  lang: string | null | undefined,
): NewDeviceEmailText {
  return NEW_DEVICE_EMAIL[resolveMailLanguage(lang)];
}

// Monthly email digest (see MonthlyDigestService). Uses the same
// preference as the email deadline reminders (deadlineEmailReminders).
interface MonthlyDigestEmailText {
  /** {month} */
  subject: string;
  /** {month} */
  title: string;
  /** {month} */
  intro: string;
  completedLabel: string;
  studyLabel: string;
  /** {hours} {minutes} */
  studyValue: string;
  gradeLabel: string;
  overdueLabel: string;
  topAreaLabel: string;
  button: string;
  footer: string;
}

const MONTHLY_DIGEST_EMAIL: Record<MailLanguage, MonthlyDigestEmailText> = {
  en: {
    subject: 'Your {month} in review',
    title: 'Your month in review: {month}',
    intro: 'Here is how {month} went.',
    completedLabel: 'Tasks completed',
    studyLabel: 'Study time',
    studyValue: '{hours}h {minutes}m',
    gradeLabel: 'Average grade',
    overdueLabel: 'Overdue at month end',
    topAreaLabel: 'Most studied area',
    button: 'Open my review',
    footer:
      'You get this because deadline email reminders are on. Turn them off any time in Profile > Preferences.',
  },
  pt: {
    subject: 'O teu mês de {month} em resumo',
    title: 'Resumo do mês: {month}',
    intro: 'Eis como correu {month}.',
    completedLabel: 'Tarefas concluídas',
    studyLabel: 'Tempo de estudo',
    studyValue: '{hours}h {minutes}min',
    gradeLabel: 'Nota média',
    overdueLabel: 'Em atraso no fim do mês',
    topAreaLabel: 'Área mais estudada',
    button: 'Abrir a minha revisão',
    footer:
      'Recebes isto porque os lembretes de prazos por email estão ligados. Desliga-os quando quiseres em Perfil > Preferências.',
  },
  es: {
    subject: 'Tu resumen de {month}',
    title: 'Resumen del mes: {month}',
    intro: 'Así fue {month}.',
    completedLabel: 'Tareas completadas',
    studyLabel: 'Tiempo de estudio',
    studyValue: '{hours} h {minutes} min',
    gradeLabel: 'Nota media',
    overdueLabel: 'Atrasadas al final del mes',
    topAreaLabel: 'Área más estudiada',
    button: 'Abrir mi revisión',
    footer:
      'Recibes esto porque los recordatorios de plazos por email están activados. Desactívalos cuando quieras en Perfil > Preferencias.',
  },
  fr: {
    subject: 'Ton bilan de {month}',
    title: 'Bilan du mois : {month}',
    intro: 'Voici comment s’est passé {month}.',
    completedLabel: 'Tâches terminées',
    studyLabel: 'Temps d’étude',
    studyValue: '{hours} h {minutes} min',
    gradeLabel: 'Note moyenne',
    overdueLabel: 'En retard en fin de mois',
    topAreaLabel: 'Domaine le plus étudié',
    button: 'Ouvrir mon bilan',
    footer:
      'Tu reçois ceci parce que les rappels d’échéance par email sont activés. Désactive-les quand tu veux dans Profil > Préférences.',
  },
  de: {
    subject: 'Dein Rückblick auf {month}',
    title: 'Monatsrückblick: {month}',
    intro: 'So lief dein {month}.',
    completedLabel: 'Erledigte Aufgaben',
    studyLabel: 'Lernzeit',
    studyValue: '{hours} Std. {minutes} Min.',
    gradeLabel: 'Durchschnittsnote',
    overdueLabel: 'Überfällig zum Monatsende',
    topAreaLabel: 'Meistgelernter Bereich',
    button: 'Meinen Rückblick öffnen',
    footer:
      'Du bekommst das, weil Fristerinnerungen per E-Mail aktiv sind. Du kannst sie jederzeit unter Profil > Einstellungen ausschalten.',
  },
  ja: {
    subject: '{month} の振り返り',
    title: '今月の振り返り: {month}',
    intro: '{month} のまとめです。',
    completedLabel: '完了したタスク',
    studyLabel: '学習時間',
    studyValue: '{hours} 時間 {minutes} 分',
    gradeLabel: '平均成績',
    overdueLabel: '月末時点の期限切れ',
    topAreaLabel: '最も学習した分野',
    button: '振り返りを開く',
    footer:
      'メールでの期限リマインダーがオンのため、このメールが届いています。プロフィール > 設定からいつでもオフにできます。',
  },
  ko: {
    subject: '{month} 돌아보기',
    title: '이번 달 돌아보기: {month}',
    intro: '{month} 요약입니다.',
    completedLabel: '완료한 작업',
    studyLabel: '공부 시간',
    studyValue: '{hours}시간 {minutes}분',
    gradeLabel: '평균 성적',
    overdueLabel: '월말 기준 기한 초과',
    topAreaLabel: '가장 많이 공부한 분야',
    button: '돌아보기 열기',
    footer:
      '이메일 마감 알림이 켜져 있어서 이 메일을 받았습니다. 프로필 > 환경설정에서 언제든지 끌 수 있습니다.',
  },
  zh: {
    subject: '{month} 月度回顾',
    title: '本月回顾：{month}',
    intro: '这是你 {month} 的总结。',
    completedLabel: '已完成任务',
    studyLabel: '学习时长',
    studyValue: '{hours} 小时 {minutes} 分钟',
    gradeLabel: '平均成绩',
    overdueLabel: '月末逾期',
    topAreaLabel: '学习最多的领域',
    button: '打开我的回顾',
    footer:
      '你收到这封邮件是因为开启了邮件截止提醒。可随时在 个人资料 > 偏好设置 中关闭。',
  },
};

export function monthlyDigestEmailText(
  lang: string | null | undefined,
): MonthlyDigestEmailText {
  return MONTHLY_DIGEST_EMAIL[resolveMailLanguage(lang)];
}

// Replaces {name} with the given values (plain text; the HTML is escaped
// by whoever builds the email).
export function fillMailTemplate(
  template: string,
  vars: Record<string, string | number>,
): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    key in vars ? String(vars[key]) : match,
  );
}
