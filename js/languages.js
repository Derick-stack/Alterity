// Spanish, French and Portuguese commands, understood on this device: "Recuérdame llamar a mamá mañana a las 8",
// "Rappelle-moi d'appeler maman demain à 20h", "Me lembre de estudar amanhã às 4". The command words, days, months
// and times are put into English so Meridian's usual reader can do the rest; what's left (the name of the thing)
// stays as you wrote it. No AI, nothing sent. Anything it doesn't recognize goes to the AI as written.

// Accents are optional when matching ("manana" is "mañana"). No lookbehind: older iPhones can't read it.
const FOLD = { a: '[aáàâã]', e: '[eéèê]', i: '[iíî]', o: '[oóôõ]', u: '[uúü]', c: '[cç]', n: '[nñ]' };
const plain = text => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const pattern = phrase => {
  const body = plain(phrase).toLowerCase().split('').map(ch => FOLD[ch] || (ch === ' ' ? '\\s+' : ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('');
  // A phrase ending in "d'" or a space runs straight into the next word.
  return new RegExp(`(^|[^\\p{L}\\d])${body}${/['\s]$/.test(phrase) ? '' : '(?=$|[^\\p{L}\\d])'}`, 'giu');
};

const MONTHS = { es: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'], fr: ['janvier', 'fevrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'aout', 'septembre', 'octobre', 'novembre', 'decembre'], pt: ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'] };
const ENGLISH_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

// Longest phrases first within each list; order matters ("mañana por la mañana" before "mañana").
const WORDS = {
  es: [
    ['recuérdame que', 'remind me to'], ['recuérdame de', 'remind me to'], ['recuérdame', 'remind me to'], ['acuérdame de', 'remind me to'], ['acuérdame', 'remind me to'],
    ['ponme un recordatorio para', 'remind me to'], ['pon un recordatorio para', 'remind me to'], ['crea un recordatorio para', 'remind me to'], ['avísame para', 'remind me to'], ['avísame', 'remind me to'],
    ['agrega a mi calendario', 'add to my calendar'], ['añade a mi calendario', 'add to my calendar'], ['a mi calendario', 'to my calendar'], ['en mi calendario', 'to my calendar'], ['al calendario', 'to my calendar'],
    ['a mis metas', 'to my goals'], ['nueva meta', 'new goal'], ['nuevo hábito', 'new habit'],
    ['agrega', 'add'], ['añade', 'add'], ['agregar', 'add'], ['añadir', 'add'], ['ponme', 'add'], ['pon', 'add'], ['programa', 'schedule'], ['agenda', 'schedule'],
    ['mueve', 'move'], ['cambia', 'move'], ['pasa', 'move'], ['borra', 'delete'], ['elimina', 'delete'], ['cancela', 'cancel'],
    ['estoy libre después de las', "I'm free after"], ['estoy libre después de la', "I'm free after"], ['estoy libre desde las', "I'm free after"], ['estoy libre', "I'm free"],
    ['cuándo puedo estudiar', 'when can I study'], ['cuándo puedo hacer la tarea', 'when can I do homework'], ['cuándo puedo hacer ejercicio', 'when can I work out'], ['cuándo estoy libre', 'when am I free'],
    ['encuéntrame una hora para estudiar', 'find me an hour to study'], ['busca una hora para estudiar', 'find me an hour to study'],
    ['qué tengo', 'what do I have'], ['qué hay en mi calendario', "what's on my calendar"], ['tengo algo', 'do I have anything'],
    ['hazlo a las', 'make it'], ['mejor a las', 'make it'], ['mejor el', 'make it'], ['mejor', 'make it'],
    ['mañana por la mañana', 'tomorrow morning'], ['mañana por la tarde', 'tomorrow afternoon'], ['mañana por la noche', 'tomorrow night'], ['pasado mañana', 'the day after tomorrow'],
    ['de la mañana', 'am'], ['de la tarde', 'pm'], ['de la noche', 'pm'], ['por la mañana', 'in the morning'], ['por la tarde', 'in the afternoon'], ['por la noche', 'at night'],
    ['esta noche', 'tonight'], ['esta tarde', 'this afternoon'], ['mañana', 'tomorrow'], ['hoy', 'today'],
    ['la próxima semana', 'next week'], ['la semana que viene', 'next week'], ['este fin de semana', 'this weekend'], ['el fin de semana', 'this weekend'],
    ['todos los días', 'every day'], ['cada día', 'every day'], ['todos los', 'every'], ['todas las', 'every'], ['cada', 'every'],
    ['el próximo', 'next'], ['la próxima', 'next'], ['próximo', 'next'],
    ['en una hora', 'in an hour'], ['en media hora', 'in half an hour'], ['dentro de', 'in'], ['minutos', 'minutes'], ['minuto', 'minute'], ['horas', 'hours'], ['hora', 'hour'], ['días', 'days'], ['semanas', 'weeks'],
    ['a las', 'at'], ['a la', 'at'], ['y media', ':30'], ['y cuarto', ':15'], ['al mediodía', 'at noon'], ['a medianoche', 'at midnight'],
    ['lunes', 'Monday'], ['martes', 'Tuesday'], ['miércoles', 'Wednesday'], ['jueves', 'Thursday'], ['viernes', 'Friday'], ['sábados', 'Saturday'], ['sábado', 'Saturday'], ['domingos', 'Sunday'], ['domingo', 'Sunday'],
    ['examen', 'exam'], ['prueba', 'test'], ['práctica', 'practice'], ['entrenamiento', 'practice'], ['tarea', 'homework'], ['deberes', 'homework'], ['estudiar', 'study'], ['iglesia', 'church'], ['misa', 'church'], ['dentista', 'dentist'], ['médico', 'doctor'], ['doctor', 'doctor'], ['partido', 'game'], ['cumpleaños', 'birthday'], ['reunión', 'meeting'], ['clase de', 'class:'],
    ['deshacer', 'undo'], ['deshaz', 'undo'], ['ayuda', 'help']
  ],
  fr: [
    ["rappelle-moi d'", 'remind me to '], ['rappelle-moi de', 'remind me to'], ['rappelle-moi', 'remind me to'], ['rappelle moi de', 'remind me to'], ['rappelle moi', 'remind me to'], ['fais-moi penser à', 'remind me to'],
    ['ajoute à mon calendrier', 'add to my calendar'], ['à mon calendrier', 'to my calendar'], ['dans mon calendrier', 'to my calendar'], ['dans mon agenda', 'to my calendar'], ['à mes objectifs', 'to my goals'], ['nouvel objectif', 'new goal'], ['nouvelle habitude', 'new habit'],
    ['ajoute', 'add'], ['ajouter', 'add'], ['mets', 'add'], ['planifie', 'schedule'], ['déplace', 'move'], ['décale', 'move'], ['change', 'move'], ['supprime', 'delete'], ['efface', 'delete'], ['annule', 'cancel'],
    ['je suis libre après', "I'm free after"], ['je suis libre à partir de', "I'm free after"], ['je suis libre', "I'm free"],
    ['quand est-ce que je peux réviser', 'when can I study'], ['quand puis-je réviser', 'when can I study'], ['quand je peux réviser', 'when can I study'], ['quand puis-je étudier', 'when can I study'], ['quand est-ce que je peux étudier', 'when can I study'], ['quand puis-je faire mes devoirs', 'when can I do homework'], ['quand suis-je libre', 'when am I free'],
    ["qu'est-ce que j'ai", 'what do I have'], ["qu'ai-je", 'what do I have'], ['plutôt à', 'make it'], ['plutôt', 'make it'],
    ['demain matin', 'tomorrow morning'], ['demain soir', 'tomorrow night'], ['après-demain', 'the day after tomorrow'], ['du matin', 'am'], ["de l'après-midi", 'pm'], ['du soir', 'pm'],
    ['ce soir', 'tonight'], ['cet après-midi', 'this afternoon'], ['demain', 'tomorrow'], ["aujourd'hui", 'today'], ['la semaine prochaine', 'next week'], ['ce week-end', 'this weekend'],
    ['tous les jours', 'every day'], ['chaque jour', 'every day'], ['tous les', 'every'], ['chaque', 'every'], ['prochain', 'next'], ['prochaine', 'next'],
    ['dans une heure', 'in an hour'], ['dans une demi-heure', 'in half an hour'], ['dans', 'in'], ['minutes', 'minutes'], ['heures', 'hours'], ['heure', 'hour'], ['jours', 'days'],
    ['à midi', 'at noon'], ['à minuit', 'at midnight'], ['à', 'at'], ['et demie', ':30'], ['et quart', ':15'],
    ['lundis', 'Monday'], ['lundi', 'Monday'], ['mardis', 'Tuesday'], ['mardi', 'Tuesday'], ['mercredis', 'Wednesday'], ['mercredi', 'Wednesday'], ['jeudis', 'Thursday'], ['jeudi', 'Thursday'], ['vendredis', 'Friday'], ['vendredi', 'Friday'], ['samedis', 'Saturday'], ['samedi', 'Saturday'], ['dimanches', 'Sunday'], ['dimanche', 'Sunday'],
    ['examen', 'exam'], ['contrôle', 'test'], ['interro', 'quiz'], ['entraînement', 'practice'], ['devoirs', 'homework'], ['réviser', 'study'], ['étudier', 'study'], ['église', 'church'], ['messe', 'church'], ['dentiste', 'dentist'], ['médecin', 'doctor'], ['match', 'game'], ['anniversaire', 'birthday'], ['réunion', 'meeting'],
    ['annuler', 'undo'], ['aide', 'help']
  ],
  pt: [
    ['me lembre de', 'remind me to'], ['me lembra de', 'remind me to'], ['lembre-me de', 'remind me to'], ['me lembre', 'remind me to'], ['me lembra', 'remind me to'], ['lembrete para', 'remind me to'],
    ['adicione ao meu calendário', 'add to my calendar'], ['ao meu calendário', 'to my calendar'], ['no meu calendário', 'to my calendar'], ['na minha agenda', 'to my calendar'], ['às minhas metas', 'to my goals'], ['nova meta', 'new goal'], ['novo hábito', 'new habit'],
    ['adicione', 'add'], ['adiciona', 'add'], ['coloque', 'add'], ['coloca', 'add'], ['agende', 'schedule'], ['marque', 'schedule'], ['mude', 'move'], ['muda', 'move'], ['mova', 'move'], ['apague', 'delete'], ['exclua', 'delete'], ['cancele', 'cancel'], ['cancela', 'cancel'],
    ['estou livre depois das', "I'm free after"], ['estou livre a partir das', "I'm free after"], ['estou livre', "I'm free"],
    ['quando posso estudar', 'when can I study'], ['quando eu posso estudar', 'when can I study'], ['quando posso fazer a lição', 'when can I do homework'], ['quando estou livre', 'when am I free'],
    ['o que eu tenho', 'what do I have'], ['o que tenho', 'what do I have'], ['melhor às', 'make it'], ['melhor', 'make it'],
    ['amanhã de manhã', 'tomorrow morning'], ['amanhã à tarde', 'tomorrow afternoon'], ['amanhã à noite', 'tomorrow night'], ['depois de amanhã', 'the day after tomorrow'],
    ['da manhã', 'am'], ['da tarde', 'pm'], ['da noite', 'pm'], ['hoje à noite', 'tonight'], ['hoje de noite', 'tonight'], ['esta noite', 'tonight'], ['amanhã', 'tomorrow'], ['hoje', 'today'],
    ['semana que vem', 'next week'], ['próxima semana', 'next week'], ['este fim de semana', 'this weekend'],
    ['todos os dias', 'every day'], ['todo dia', 'every day'], ['todas as', 'every'], ['todos os', 'every'], ['toda', 'every'], ['cada', 'every'], ['próximo', 'next'], ['próxima', 'next'],
    ['daqui a uma hora', 'in an hour'], ['daqui a meia hora', 'in half an hour'], ['daqui a', 'in'], ['em uma hora', 'in an hour'], ['minutos', 'minutes'], ['horas', 'hours'], ['hora', 'hour'], ['dias', 'days'],
    ['ao meio-dia', 'at noon'], ['à meia-noite', 'at midnight'], ['às', 'at'], ['à', 'at'], ['e meia', ':30'],
    ['segunda-feira', 'Monday'], ['segunda', 'Monday'], ['terça-feira', 'Tuesday'], ['terça', 'Tuesday'], ['quarta-feira', 'Wednesday'], ['quarta', 'Wednesday'], ['quinta-feira', 'Thursday'], ['quinta', 'Thursday'], ['sexta-feira', 'Friday'], ['sexta', 'Friday'], ['sábado', 'Saturday'], ['domingo', 'Sunday'],
    ['prova', 'test'], ['exame', 'exam'], ['treino', 'practice'], ['lição de casa', 'homework'], ['dever de casa', 'homework'], ['estudar', 'study'], ['igreja', 'church'], ['missa', 'church'], ['dentista', 'dentist'], ['médico', 'doctor'], ['jogo', 'game'], ['aniversário', 'birthday'], ['reunião', 'meeting'],
    ['desfazer', 'undo'], ['ajuda', 'help']
  ]
};

// How to tell them apart: words used in one language and not in English.
const MARKERS = {
  es: /(^|[^\p{L}])(recu[eé]rdame|acu[eé]rdame|ma[nñ]ana|hoy|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|agrega|a[nñ]ade|a las|cu[aá]ndo|estoy|tengo|qu[eé]|ponme|av[ií]same|examen|tarea|estudiar|prueba|deshacer|ayuda|esta noche)(?=$|[^\p{L}])/iu,
  fr: /(^|[^\p{L}])(rappelle|demain|aujourd'hui|ce soir|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|ajoute|quand|je suis|r[eé]viser|devoirs|contr[oô]le|qu'est-ce|\d{1,2}h\d{0,2})(?=$|[^\p{L}])/iu,
  pt: /(^|[^\p{L}])(lembre|lembra|amanh[aã]|hoje|segunda|ter[cç]a|quarta|quinta|sexta|adicione|adiciona|quando|estou|prova|estudar|li[cç][aã]o|[aà]s)(?=$|[^\p{L}])/iu
};
const ENGLISH = /\b(?:the|remind|tomorrow|today|my|add|what|when|is|are|i'm|please|at \d)\b/i;

/** Which of Spanish, French or Portuguese this is, or '' for English and everything else. */
export function languageOf(text) {
  const said = String(text || '');
  if (ENGLISH.test(said) && said.match(/\b[a-z]+\b/gi)?.filter(word => /^(?:the|remind|me|to|my|at|on|and|tomorrow|today|add|what|when|is|i|a|for|please)$/i.test(word)).length >= 2) return '';
  const scores = Object.entries(MARKERS).map(([lang, marker]) => [lang, (said.match(new RegExp(marker.source, 'giu')) || []).length]);
  // "Sábado" and "domingo" are both Spanish and Portuguese: Portuguese only with its own words.
  const [best, count] = [...scores].sort((a, b) => b[1] - a[1])[0];
  if (!count) return '';
  const tied = scores.filter(([, score]) => score === count).map(([lang]) => lang);
  if (tied.includes('es') && tied.includes('pt')) return /(lembr|amanh|hoje|ter[cç]a|quarta|quinta|sexta|li[cç][aã]o|[aà]s\s|estou|o que eu|voc[eê])/iu.test(said) ? 'pt' : 'es';
  return best;
}

const NOUNS = new Set(['exam', 'test', 'quiz', 'practice', 'homework', 'study', 'church', 'dentist', 'doctor', 'game', 'birthday', 'meeting']);

/** The same command in English, as best this device can, or the text unchanged. */
export function toEnglish(text, lang = languageOf(text)) {
  return translate(text, lang).text;
}

/** { text, lang, swaps }: swaps are the [English, yours] names it changed, to put back in titles. */
export function translate(text, lang = languageOf(text)) {
  const swaps = [];
  if (!lang) return { text: String(text || ''), lang: '', swaps };
  let said = ` ${String(text).trim().replace(/[¿¡]/g, '').replace(/[\u2018\u2019]/g, "'")} `;
  // "8h30", "20h": times written the French way.
  said = said.replace(/(^|\s)(\d{1,2})h(\d{2})?(?=\s|$|[,.!?])/giu, (all, space, hour, minutes) => `${space}${hour}:${minutes || '00'}`);
  // "12 de enero", "12 janvier", "1er mai": dates.
  MONTHS[lang].forEach((month, index) => {
    said = said.replace(new RegExp(`(^|[^\\p{L}\\d])(?:el\\s+|le\\s+|o\\s+|dia\\s+)?(\\d{1,2})(?:er|º)?\\s+(?:de\\s+)?${month.split('').map(ch => FOLD[ch] || ch).join('')}(?=$|[^\\p{L}])`, 'giu'), (all, before, day) => `${before}${ENGLISH_MONTHS[index]} ${day}`);
  });
  said = said.replace(/(^|\s)(?:en|em|dans)\s+(?=\d|una?\s|uma?\s|une?\s|media|meia)/giu, '$1in ');
  for (const [from, to] of WORDS[lang]) said = said.replace(pattern(from), (all, before) => { if (NOUNS.has(to)) swaps.push([to, all.slice(before.length)]); return `${before}${to}`; });
  // Small words left between the English ones: "el", "la", "le", "de", "o", "a" before a day, a time or "next".
  said = said
    .replace(/(^|\s)(?:el|la|los|las|le|les|o|os|a)\s+(?=(?:next|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|January|February|March|April|May|June|July|August|September|October|November|December|tomorrow|today)\b)/giu, '$1')
    .replace(/\bon\s+(?=next\b)/gi, '')
    .replace(/(\d)\s+(:\d{2})/g, '$1$2')
    .replace(/\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s+next\b/g, 'next $1')
    .replace(/\s+/g, ' ')
    .replace(/\s+([?.!,])/g, '$1');
  return { text: said.trim(), lang, swaps };
}

/** "Exam de química" back to "Examen de química": the names you used, in the title. */
export function restoreTitle(title, swaps) {
  let out = String(title || '');
  for (const [english, yours] of swaps) out = out.replace(new RegExp(`\\b${english}\\b`, 'i'), found => (found[0] === found[0].toUpperCase() ? yours.charAt(0).toUpperCase() + yours.slice(1) : yours.toLowerCase()));
  return out;
}

/** The few words Meridian says around a card, in that language. The card itself is in English for now. */
export const SAID = {
  es: { intro: 'Esto es lo que haría (en inglés por ahora). Revísalo y confirma.', note: 'Entendí tu mensaje en español.' },
  fr: { intro: 'Voici ce que je ferais (en anglais pour l’instant). Vérifie, puis confirme.', note: 'J’ai compris ton message en français.' },
  pt: { intro: 'Veja o que eu faria (em inglês por enquanto). Confira e confirme.', note: 'Entendi sua mensagem em português.' }
};
