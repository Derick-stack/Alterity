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
    ['qué tiempo hace', "what's the weather"], ['qué tiempo hará', "what's the weather"], ['qué tiempo va a hacer', "what's the weather"], ['cómo está el clima', "what's the weather"], ['cómo está el tiempo', "what's the weather"], ['cómo estará el clima', "what's the weather"], ['cómo estará el tiempo', "what's the weather"], ['va a llover', 'will it rain'], ['va a nevar', 'will it snow'], ['hace frío', 'is it cold outside'], ['hace calor', 'is it hot outside'], ['necesito paraguas', 'do I need an umbrella'],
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
    ['examen', 'exam'], ['prueba', 'test'], ['práctica', 'practice'], ['entrenamiento', 'practice'], ['tarea', 'homework'], ['deberes', 'homework'], ['estudiar', 'study'], ['iglesia', 'church'], ['misa', 'church'], ['dentista', 'dentist'], ['médico', 'doctor'], ['doctor', 'doctor'], ['partido', 'game'], ['cumpleaños', 'birthday'], ['reunión', 'meeting'], ['cita', 'appointment'], ['clase de', 'class:'],
    ['deshacer', 'undo'], ['deshaz', 'undo'], ['ayuda', 'help']
  ],
  fr: [
    ['quel temps fait-il', "what's the weather"], ['quel temps fait il', "what's the weather"], ['quel temps fera-t-il', "what's the weather"], ['il fait quel temps', "what's the weather"], ['la météo', 'the weather'], ['météo', 'weather'], ["est-ce qu'il va pleuvoir", 'will it rain'], ['va-t-il pleuvoir', 'will it rain'], ['il va pleuvoir', 'will it rain'], ["est-ce qu'il va neiger", 'will it snow'], ['il va neiger', 'will it snow'], ['fait-il froid', 'is it cold outside'], ['fait-il chaud', 'is it hot outside'],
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
    ['examen', 'exam'], ['contrôle', 'test'], ['interro', 'quiz'], ['entraînement', 'practice'], ['devoirs', 'homework'], ['réviser', 'study'], ['étudier', 'study'], ['église', 'church'], ['messe', 'church'], ['dentiste', 'dentist'], ['médecin', 'doctor'], ['rendez-vous', 'appointment'], ['rdv', 'appointment'], ['match', 'game'], ['anniversaire', 'birthday'], ['réunion', 'meeting'],
    ['annuler', 'undo'], ['aide', 'help']
  ],
  pt: [
    ['como está o tempo', "what's the weather"], ['como vai estar o tempo', "what's the weather"], ['como vai ficar o tempo', "what's the weather"], ['previsão do tempo', 'weather forecast'], ['vai chover', 'will it rain'], ['está chovendo', 'is it raining outside'], ['vai nevar', 'will it snow'], ['está frio', 'is it cold outside'], ['está quente', 'is it hot outside'],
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
    ['prova', 'test'], ['exame', 'exam'], ['treino', 'practice'], ['lição de casa', 'homework'], ['dever de casa', 'homework'], ['estudar', 'study'], ['igreja', 'church'], ['missa', 'church'], ['dentista', 'dentist'], ['médico', 'doctor'], ['consulta', 'appointment'], ['jogo', 'game'], ['aniversário', 'birthday'], ['reunião', 'meeting'],
    ['desfazer', 'undo'], ['ajuda', 'help']
  ]
};

// How to tell them apart: the everyday words of each language (without accents). A message is Spanish, French or
// Portuguese only when it has more of that language's words than English ones, so "mark reading as done" ("as" is
// also Portuguese), "slept 8h" and "lunch at La Quinta Friday" stay English.
const EVERYDAY = Object.fromEntries(Object.entries({
  en: `a an the and or but if so to of in on at for from with by as is are was were be been am do does did done have has had i im ive ill id me my mine myself you your u ur we our us he him his she her they them their it its this that these those there here
    what whats when where who whos why how which can cant could should would will wont dont didnt not no yes yeah all some any every each other same such more most less few much many make made add put move change delete remove cancel remind reminder set get got go going gone come came call text send take took give gave need want wanna gonna gotta like love hate feel feeling felt know think tell say said see saw look find show help buy pay pick drop meet
    work worked working job study studied studying test quiz exam homework class school college workout worked gym practice game match meeting church party lunch dinner breakfast brunch trip flight birthday appointment appt dentist doctor band solo concert movie date
    night morning afternoon evening noon midnight today tonight tomorrow yesterday week weekend month year day days hour hours min mins minute minutes next last first second third new about after before until till just also too then than now later soon back up down out off over under again still already really very good bad great okay ok hi hey hello thanks thank please sorry lol bro um os com
    monday tuesday wednesday thursday friday saturday sunday mon tue tues wed thu thurs fri sat sun january february march april may june july august september october november december
    read reading run ran running walk walked pray prayed prayer sleep slept eat ate drink drank finish finished start started stop check mark goal goals habit habits note notes list task plan schedule agenda book books essay project paper lab math chem chemistry bio biology history english science physics spanish french mile miles sets reps push pull leg legs arm arms chest abs core bench squat fitness faith bible focus water timer weight as
    one two three four five six seven eight nine ten mayo solo son mars temps comment pour plus par aide ton tons ma non hay meta papas mama papa sale content general doctor hotel plan`,
  es: `a el la los las un una unos unas de del al y que con para por en es soy eres somos son estoy estas esta este esto esa ese estar ser hay mi mis tu tus su sus me te se lo le les nos si pero como donde cuando cual quien porque muy mas menos hoy manana ayer noche tarde dia dias semana mes ano anos hora horas minutos lunes martes miercoles jueves viernes sabado sabados domingo domingos enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre
    tengo tiene tienes tenemos quiero quieres puedo puedes necesito hacer hago hace haz hazlo va ir voy vamos llamar estudiar leer correr comer dormir recuerdame acuerdame avisame agrega anade agregar ponme pon programa mueve cambia pasa borra elimina cancela quita busca encuentrame muestrame dime ayudame ayuda gracias muchas hola buenos buenas adios triste solo sola cansado cansada feliz nervioso nerviosa estresado estresada
    examen prueba tarea deberes clase clases practica entrenamiento partido iglesia misa dentista medico reunion cumpleanos cita trabajo escuela colegio casa mama papa abuela abuelo hermano hermana amigo amiga meta metas habito habitos calendario recordatorio nueva nuevo todos todas cada proximo proxima siguiente libre llover nevar tiempo clima frio calor nada algo bien mal otra otro deshacer siento gusta gustaria aprender quimica matematicas historia ingles musica guitarra vida nadie no padre madre padres tio tia primo prima novio novia esposo maestro maestra pega pegan pastillas respirar`,
  fr: `a le la les un une des du de au aux et ou que qui quoi avec pour dans sur par en ce cet cette ces est sont suis es sommes etes je j tu il elle nous vous ils elles mon ma mes ton ta tes son sa ses notre votre leur me te se ne pas plus moins tres bien mal oui non aujourd hui demain hier soir matin midi minuit nuit jour jours semaine mois annee heure heures minutes
    lundi lundis mardi mardis mercredi mercredis jeudi jeudis vendredi vendredis samedi samedis dimanche dimanches janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre ai as avons avez ont avoir etre faire fais fait aller vais allons veux peux puis peut besoin appeler reviser etudier lire courir manger dormir rappelle rappeler ajoute ajouter mets planifie deplace decale supprime efface annule montre aide merci beaucoup bonjour bonsoir salut coucou triste seul seule fatigue fatiguee stresse stressee heureux
    examen controle interro devoirs cours entrainement match eglise messe dentiste medecin reunion anniversaire rendez travail ecole maison maman papa ami amie objectif objectifs habitude calendrier agenda rappel tous toutes chaque prochain prochaine libre temps meteo pleuvoir pleut froid chaud quand comment pourquoi quel quelle quels quelles combien apprendre plutot apres t vie personne pere mere frere soeur oncle tante copain copine mari frappe peur medicaments respirer`,
  pt: `a o os as um uma uns umas de do da dos das que com para pra por em no na nos nas ao aos ou se sou esta estou estamos estar ser meu minha meus minhas seu sua voce eu ele ela me te lhe sim nao mas mais menos muito bem mal hoje amanha ontem manha tarde noite dia dias semana mes ano hora horas minutos segunda terca quarta quinta sexta sabado domingo feira janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro
    tenho tem temos quero posso pode preciso fazer faco vai ir vou vamos ligar estudar ler correr comer dormir lembre lembra lembrar lembrete adicione adiciona coloque coloca agende marque mude muda mova apague exclua cancele cancela mostre ajuda ajude obrigado obrigada oi ola tchau triste sozinho sozinha cansado cansada feliz nervoso nervosa estressado estressada
    prova exame licao aula aulas treino jogo igreja missa dentista medico reuniao aniversario consulta trabalho escola casa mae pai avo irmao irma amigo amiga meta metas habito habitos calendario agenda toda todo todos todas cada proximo proxima livre tempo chover chuva previsao frio calor quando onde como qual quem porque nova novo desfazer sinto gosto aprender quimica matematica historia ingles violao depois vida ninguem tio tia primo prima namorado namorada marido professor professora bate remedios comprimidos respirar medo`
}).map(([lang, list]) => [lang, new Set(list.split(/\s+/))]));
const tokens = text => [...new Set(plain(String(text || '')).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean))];

/** Which of Spanish, French or Portuguese this is, or '' for English and everything else. */
export function languageOf(text) {
  const said = tokens(text);
  // One letter alone never decides: "y = 2x + 3" is math, "t = 5" too. With a longer word ("y mañana") it counts.
  const count = lang => { const known = said.filter(word => EVERYDAY[lang].has(word)); return known.some(word => word.length > 1) ? known.length : 0; };
  const english = count('en');
  const scores = ['es', 'fr', 'pt'].map(lang => [lang, count(lang)]).sort((x, y) => y[1] - x[1]);
  const best = scores[0][1];
  if (!best || best <= english) return '';
  const tied = scores.filter(([, score]) => score === best).map(([lang]) => lang);
  // "Sábado" and "domingo" are both Spanish and Portuguese: Portuguese only with its own spelling.
  if (tied.includes('es') && tied.includes('pt')) return /ã|õ|ç|lh|nh/i.test(String(text)) ? 'pt' : 'es';
  return tied[0];
}

const NOUNS = new Set(['exam', 'test', 'quiz', 'practice', 'homework', 'study', 'church', 'dentist', 'doctor', 'game', 'birthday', 'meeting', 'appointment']);

/** The same command in English, as best this device can, or the text unchanged. */
export function toEnglish(text, lang = languageOf(text)) {
  return translate(text, lang).text;
}

// "…y recuérdame una hora antes", "…et rappelle-moi la veille", "…e me avise 15 minutos antes": an early reminder.
const EARLY = {
  es: /(?:\s*,)?\s+(?:y\s+)?(?:recu[eé]rdame(?:lo)?|av[ií]same|recordarme)\s+(?:(una?|media|dos|tres|cinco|diez|quince|treinta|\d+)\s+(horas?|min(?:utos?)?|d[ií]as?|semanas?)\s+antes|la\s+(noche)\s+(?:antes|anterior)|el\s+(d[ií]a)\s+(?:antes|anterior))/iu,
  fr: /(?:\s*,)?\s+(?:et\s+)?(?:rappelle|rappelez|préviens)[- ]?(?:le[- ])?moi\s+(?:(une demi|une?|deux|trois|cinq|dix|quinze|trente|\d+)[- ]\s*(heures?|min(?:utes?)?|jours?|semaines?)\s+avant|(la veille)(?:\s+au\s+soir)?|le\s+(jour)\s+(?:d')?avant)/iu,
  pt: /(?:\s*,)?\s+(?:e\s+)?(?:me\s+(?:lembr[ae]|avis[ae])|(?:lembr[ae]|avis[ae])-me)\s+(?:(uma?|meia|duas|dois|tr[eê]s|cinco|dez|quinze|trinta|\d+)\s+(horas?|min(?:utos?)?|dias?|semanas?)\s+antes|na\s+(v[eé]spera|noite)(?:\s+anterior)?|no\s+(dia)\s+anterior)/iu
};
const HOW_MANY = { media: 'half an', meia: 'half an', 'une demi': 'half an', dos: 2, deux: 2, dois: 2, duas: 2, tres: 3, 'três': 3, trois: 3, cinco: 5, cinq: 5, diez: 10, dix: 10, dez: 10, quince: 15, quinze: 15, treinta: 30, trente: 30, trinta: 30 };
const earlier = (all, count, unit, night) => ` and remind me ${count ? `${Number(count) || HOW_MANY[count.toLowerCase()] || 1} ${/^h/i.test(unit) ? 'hour' : /^m/i.test(unit) ? 'minutes' : /^s/i.test(unit) ? 'week' : 'day'}` : night ? 'the night' : 'the day'} before`;

/** { text, lang, swaps }: swaps are the [English, yours] names it changed, to put back in titles. */
export function translate(text, lang = languageOf(text)) {
  const swaps = [];
  if (!lang) return { text: String(text || ''), lang: '', swaps };
  let said = ` ${String(text).trim().replace(/[¿¡]/g, '').replace(/[\u2018\u2019]/g, "'")} `;
  // "8h30", "20h": times written the French way.
  said = said.replace(/(^|\s)(\d{1,2})h(\d{2})?(?=\s|$|[,.!?])/giu, (all, space, hour, minutes) => `${space}${hour}:${minutes || '00'}`);
  said = said.replace(EARLY[lang], earlier);
  // "12 de enero", "12 janvier", "1er mai": dates.
  MONTHS[lang].forEach((month, index) => {
    said = said.replace(new RegExp(`(^|[^\\p{L}\\d])(?:el\\s+|le\\s+|o\\s+|dia\\s+)?(\\d{1,2})(?:er|º)?\\s+(?:de\\s+)?${month.split('').map(ch => FOLD[ch] || ch).join('')}(?=$|[^\\p{L}])`, 'giu'), (all, before, day) => `${before}${ENGLISH_MONTHS[index]} ${day}`);
  });
  said = said.replace(/(^|\s)(?:en|em|dans)\s+(?=\d|una?\s|uma?\s|une?\s|media|meia)/giu, '$1in ');
  for (const [from, to] of WORDS[lang]) said = said.replace(pattern(from), (all, before) => { if (NOUNS.has(to)) swaps.push([to, all.slice(before.length)]); return `${before}${to}`; });
  const DAY = '(?:next |this )?(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)|tomorrow|today|next week';
  // "Tengo (un) examen", "j'ai un contrôle", "tenho prova": "I have a test". Only before a plan: "tengo hambre hoy" isn't one.
  said = said.replace(/^\s*(?:tengo|(?:eu\s+)?tenho|j'ai)\s+(?:una?|uma?|une|des)?\s*(?=(?:exam|test|quiz|practice|homework|church|dentist|doctor|game|birthday|meeting|appointment)\b)/i, ' I have a ');
  // "Mueve dentista al jueves", "déplace … à jeudi", "mude … para quinta", "mueve práctica a las 6": to that day or time.
  if (/^\s*move\s/i.test(said)) said = said.replace(new RegExp(`\\s(?:al|para|pra|pour|à|at|a|na|no)\\s+(?:el\\s+|la\\s+|le\\s+|o\\s+|a\\s+)?(?=${DAY}|\\d)`, 'gi'), ' to ');
  // "Cancela la práctica de hoy": the practice, today.
  said = said.replace(/^(\s*(?:move|delete|cancel|add|schedule)\s+)(?:el|la|los|las|le|les|mi|mis|mon|ma|mes|o|os|as|meu|minha)\s+/i, '$1').replace(new RegExp(`\\s(?:de|du|da|do)\\s+(?=${DAY})`, 'g'), ' ');
  // "Qué tiempo hace en Madrid": in Madrid.
  if (/\b(?:weather|rain|raining|snow|outside)\b/.test(said)) said = said.replace(/\s(?:en|em|à|a|no|na)\s+(?=\p{L}{3,})/giu, ' in ').replace(/\s(?:para|pra|pour)\s+(?=today|tomorrow|this|next|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)/gi, ' ');
  // Small words left between the English ones: "el", "la", "le", "de", "o", "a" before a day, a time or "next".
  said = said
    .replace(/(^|\s)(?:el|la|los|las|al|le|les|o|os|a|na|no|em|nas|nos)\s+(?=(?:next|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|January|February|March|April|May|June|July|August|September|October|November|December|tomorrow|today)\b)/giu, '$1')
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
  es: { lead: button => `Esto es lo que haría (en inglés por ahora). Revísalo y toca “${button}” o di “sí”.`, note: 'Entendí tu mensaje en español.' },
  fr: { lead: button => `Voici ce que je ferais (en anglais pour l’instant). Vérifie, puis appuie sur « ${button} » ou dis « oui ».`, note: 'J’ai compris ton message en français.' },
  pt: { lead: button => `Veja o que eu faria (em inglês por enquanto). Confira e toque em “${button}” ou diga “sim”.`, note: 'Entendi sua mensagem em português.' }
};

// Without the AI: a hello, a thank you and a hard day still get an answer in your language. Anyone sad or alone is
// pointed to a person, and to a line that speaks their language (988 in the US: press 2, or text AYUDA, for Spanish;
// 188 is Brazil's CVV; 3114 is France's; 988 is also Canada's, in English and French).
const TALK = {
  es: {
    hello: [/^(?:hola|buenas|buenos dias|buenas tardes|buenas noches|que tal|que onda|como estas|hola como estas|hola que tal)$/, '¡Hola! Puedo agregar eventos y recordatorios, decirte qué tienes hoy y ayudarte a encontrar tiempo para estudiar. Prueba: “recuérdame estudiar mañana a las 4”.'],
    thanks: [/^(?:muchas |mil )?gracias(?: meridian)?$/, '¡De nada! ¿Algo más?'],
    alone: [/\b(?:me siento|estoy|soy)\b.*\b(?:sol[oa]|triste|deprimid[oa]|vaci[oa]|fatal|horrible)\b|\bnadie me (?:quiere|entiende|habla)\b|\bme siento (?:muy )?mal\b/, 'Lo siento mucho, y qué bueno que lo dijiste. No tienes que cargar con esto a solas: ¿hay alguien a quien puedas escribirle ahora, aunque sea un “hola”? Un familiar, un amigo, un maestro o alguien de tu iglesia.\n\nSi se vuelve demasiado, llama al 988 y oprime 2, o envía AYUDA al 988, a cualquier hora (EE. UU.).'],
    stress: [/\b(?:estres\w*|nervios[oa]|ansios[oa]|ansiedad|agobiad[oa]|preocupad[oa])\b/, 'Eso suena difícil, y lo siento. Haz una pausa de un minuto: inhala 4 segundos, mantén 4, exhala 6. Luego elige una sola cosa pequeña que puedas hacer ahora. Si sigue así, habla con alguien de confianza.'],
    tired: [/\b(?:cansad[oa]|agotad[oa]|sin energia|tengo sueno)\b/, 'Descansar también cuenta. Hoy: una caminata corta, agua, y a dormir 30 minutos antes. Si te sientes mal o sin fuerzas por varios días, habla con un médico.'],
    noAi: 'No puedo responder eso sin la IA. Inicia sesión (es gratis) y pregúntame lo que quieras, también en español.\n\nSin ella todavía puedo agregar eventos, recordatorios, metas y hábitos, y decirte qué tienes en tu calendario.', signIn: 'Iniciar sesión gratis'
  },
  fr: {
    hello: [/^(?:bonjour|bonsoir|salut|coucou|ca va|salut ca va|comment ca va|bonjour comment ca va)$/, 'Bonjour ! Je peux ajouter des événements et des rappels, te dire ce que tu as aujourd’hui et t’aider à trouver du temps pour réviser. Essaie : « rappelle-moi de réviser demain à 16h ».'],
    thanks: [/^merci(?: beaucoup| bien)?(?: meridian)?$/, 'De rien ! Autre chose ?'],
    alone: [/\b(?:je me sens|je suis|j ai l impression d etre)\b.*\b(?:seule?|triste|deprimee?|vide|nulle?|horrible|mal)\b|\bpersonne ne m\b|\bje (?:ne )?vais (?:pas bien|mal)\b/, 'Je suis vraiment désolé, et c’est bien que tu l’aies dit. Tu n’as pas à porter ça tout seul : y a-t-il quelqu’un à qui tu peux écrire maintenant, même juste « salut » ? Un parent, un ami, un prof ou quelqu’un de ton église.\n\nSi ça devient trop lourd, appelle le 3114 en France, ou le 988 au Canada et aux États-Unis, à toute heure.'],
    stress: [/\b(?:stress\w*|angoiss\w*|anxieu\w*|nerveu\w*|debordee?|inquiete?)\b/, 'Ça a l’air dur, et je suis désolé. Fais une pause d’une minute : inspire 4 secondes, bloque 4, expire 6. Puis choisis une seule petite chose à faire maintenant. Si ça continue, parle à quelqu’un de confiance.'],
    tired: [/\b(?:fatiguee?|epuisee?|creve[e]?|pas d energie)\b/, 'Se reposer, ça compte aussi. Aujourd’hui : une petite marche, de l’eau, et au lit 30 minutes plus tôt. Si tu te sens mal ou épuisé pendant plusieurs jours, vois un médecin.'],
    noAi: 'Je ne peux pas répondre à ça sans l’IA. Connecte-toi (c’est gratuit) et demande-moi ce que tu veux, en français aussi.\n\nSans elle, je peux quand même ajouter des événements, des rappels, des objectifs et des habitudes, et te dire ce que tu as au calendrier.', signIn: 'Connexion gratuite'
  },
  pt: {
    hello: [/^(?:oi|ola|e ai|bom dia|boa tarde|boa noite|tudo bem|oi tudo bem|como vai|como voce esta)$/, 'Oi! Posso adicionar eventos e lembretes, dizer o que você tem hoje e ajudar a achar tempo para estudar. Tente: “me lembre de estudar amanhã às 4”.'],
    thanks: [/^(?:muito )?obrigad[oa](?: meridian)?$|^valeu$/, 'De nada! Mais alguma coisa?'],
    alone: [/\b(?:me sinto|estou|sou)\b.*\b(?:sozinh[oa]|triste|deprimid[oa]|vazi[oa]|pessim[oa]|horrivel|mal)\b|\bninguem me (?:ama|entende|quer)\b/, 'Sinto muito, e que bom que você falou. Você não precisa carregar isso sem ninguém: tem alguém para quem você possa mandar uma mensagem agora, nem que seja um “oi”? Alguém da família, um amigo, um professor ou alguém da sua igreja.\n\nSe ficar pesado demais, ligue 188 (CVV, no Brasil) ou 988 (nos EUA), a qualquer hora.'],
    stress: [/\b(?:estress\w*|nervos[oa]|ansios[oa]|ansiedade|sobrecarregad[oa]|preocupad[oa])\b/, 'Isso parece difícil, e sinto muito. Faça uma pausa de um minuto: inspire por 4 segundos, segure 4, solte em 6. Depois escolha uma só coisa pequena para fazer agora. Se continuar assim, fale com alguém de confiança.'],
    tired: [/\b(?:cansad[oa]|exaust[oa]|sem energia|com sono)\b/, 'Descansar também conta. Hoje: uma caminhada curta, água e cama 30 minutos mais cedo. Se você se sentir mal ou sem forças por vários dias, fale com um médico.'],
    noAi: 'Não consigo responder isso sem a IA. Entre na sua conta (é grátis) e me pergunte o que quiser, em português também.\n\nSem ela, ainda posso adicionar eventos, lembretes, metas e hábitos, e dizer o que você tem no calendário.', signIn: 'Entrar grátis'
  }
};

/** A short answer in Spanish, French or Portuguese to small talk or a hard day: { id, text }, or null. For when the AI is off. */
export function smallTalk(text, lang = languageOf(text)) {
  if (!TALK[lang]) return null;
  const said = tokensInOrder(text);
  const id = ['thanks', 'hello', 'alone', 'stress', 'tired'].find(kind => TALK[lang][kind][0].test(said));
  return id ? { id, text: TALK[lang][id][1] } : null;
}
const tokensInOrder = text => plain(String(text || '')).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** "I can't answer that without the AI", in that language: { text, signIn }, or null for English. */
export const withoutAi = lang => (TALK[lang] ? { text: TALK[lang].noAi, signIn: TALK[lang].signIn } : null);
