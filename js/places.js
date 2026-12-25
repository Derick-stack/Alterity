// Every place in the app and the words people use for it, for search. [name, link, other words, page it's on]
const page = (label, url, keywords) => ({ label, url, keywords, kind: 'Page' });
const place = (label, url, keywords, kind) => ({ label, url, keywords, kind });

export const PLACES = [
  page('Today', 'index.html', 'home dashboard start daily three main'),
  page('Focus', 'focus.html', 'timer study notes school concentrate'),
  page('Workouts', 'workouts.html', 'gym exercise training fitness lift sport'),
  page('Habits', 'habits.html', 'routine daily track check off'),
  page('Faith', 'faith.html', 'bible scripture verse god jesus church devotional pray religion christian'),
  page('Calendar', 'calendar.html', 'events schedule agenda appointments planner month week day'),
  page('Journal', 'journal.html', 'diary write reflection thoughts gratitude thankful entries feelings'),
  page('Progress', 'progress.html', 'stats statistics charts trends streak history badges how am i doing'),
  page('Goals', 'future.html', 'goal target milestone future plan dream deadline'),
  page('Start here', 'start.html', 'first week help guide tutorial how to begin'),
  page('Settings', 'settings.html', 'preferences options customize change'),

  place('Ask Meridian', 'index.html#nadir', 'ai chat coach bot assistant question talk help', 'Today'),
  place('Partners', 'index.html#partners', 'friend accountability invite share buddy', 'Today'),

  place('Focus timer', 'focus.html#timer', 'pomodoro session concentrate deep work clock break sounds music rain sound ocean forest brown pink white noise tasks to-do list', 'Focus'),
  place('Notes', 'focus.html#notes', 'notebook class lecture write upload pdf photo paste', 'Focus'),
  place('Study: flashcards, quizzes and tests', 'focus.html#study', 'flash cards quiz practice test exam homework review memorize learn school class subject', 'Focus'),
  place('Tutor', 'focus.html#tutor', 'teach explain lesson homework help math problem check my work', 'Focus'),
  place('Study tools: grade calculator and more', 'focus.html#study-tools', 'grades gpa score marks final units cheat sheet weak topics speaking language shared quizzes study plan', 'Focus'),
  place('My glossary', 'focus.html#glossary', 'words vocabulary definitions terms dictionary', 'Focus'),

  place('Your workout week', 'workouts.html#plan', 'plan schedule start today’s workout split days', 'Workouts'),
  place('Workout coach', 'workouts.html#coach', 'ask paste plan swap equipment ai', 'Workouts'),
  place('Workout programs', 'workouts.html#programs', 'ready made plan push pull legs full body upper lower home', 'Workouts'),
  place('Routine builder', 'workouts.html#routine-builder', 'create custom edit routine sets reps', 'Workouts'),
  place('Exercise library', 'workouts.html#exercise-library-section', 'exercises moves muscles how to form chest back legs arms abs', 'Workouts'),
  place('Cardio log', 'workouts.html#cardio', 'running run jog walk bike cycling swim miles pace distance', 'Workouts'),
  place('One-rep max calculator', 'workouts.html#strength-tools', '1rm max strength estimate', 'Workouts'),
  place('Training history', 'workouts.html#history', 'past workouts sessions personal record pr best volume', 'Workouts'),

  place('Add a habit', 'habits.html#habit-form-heading', 'new create habit', 'Habits'),
  place('Habit trend', 'habits.html#habit-momentum', '12 weeks chart heatmap average', 'Habits'),

  place('Bible reading plan', 'faith.html#bible-plan', 'read bible year gospels psalms chapters', 'Faith'),
  place('Prayer requests', 'faith.html#prayer-request-form', 'pray for people answered list', 'Faith'),
  place('Scripture memory cards', 'faith.html#scripture-card-form', 'memorize verses flashcards bible', 'Faith'),
  place('Traditional prayers', 'faith.html#traditional-prayers', 'our father lord’s prayer hail mary creed rosary mass catholic', 'Faith'),
  place('Worship music', 'faith.html#faith-music', 'songs playlist hymns', 'Faith'),

  place('Add an event', 'calendar.html#quick-add', 'new event appointment reminder schedule quick add', 'Calendar'),

  place('Write a prayer', 'journal.html#prayer', 'prayer journal pray', 'Journal'),
  place('Write what you’re grateful for', 'journal.html#gratitude', 'gratitude thankful thanks', 'Journal'),
  place('Write about a workout', 'journal.html#workout', 'workout note photo training diary mood energy', 'Journal'),

  place('Water', 'progress.html#water', 'drink glasses hydration', 'Progress'),
  place('Year in review', 'progress.html#year-review', 'summary recap look back', 'Progress'),
  place('Levels and skill trees', 'progress.html#levels', 'xp points level badges skills', 'Progress'),

  place('Year plan', 'future.html#year-plan', 'quarters goals plan', 'Goals'),
  place('Vision board', 'future.html#vision', 'dreams pictures ideas', 'Goals'),
  place('Letter to future you', 'future.html#future-letter', 'time capsule write letter', 'Goals'),

  place('How to use Alterity', 'start.html#guide', 'help guide tutorial instructions how does this work', 'Guide'),
  place('Use it on your phone and computer', 'start.html#guide-sync', 'sync devices account laptop iphone android', 'Guide'),
  place('Put it on your Home Screen', 'start.html#guide-install', 'install app download icon iphone android', 'Guide'),
  place('Common questions', 'start.html#guide-faq', 'faq problem missed a day lost', 'Guide'),

  place('Change your Daily Three', 'settings.html#track-options', 'pick areas faith fitness focus study habits', 'Settings'),
  place('Rest day', 'settings.html#rest-day', 'day off sunday sabbath streak', 'Settings'),
  place('Hide pages you don’t use', 'settings.html#section-options', 'sections turn off remove menu show', 'Settings'),
  place('Home screen layout', 'settings.html#home-order', 'arrange order cards pin today', 'Settings'),
  place('Profiles', 'settings.html#profile-list', 'share computer family switch person', 'Settings'),
  place('Your name', 'settings.html#name', 'display name nickname', 'Settings'),
  place('Training level and equipment', 'settings.html#experience', 'beginner intermediate advanced dumbbells gym bodyweight', 'Settings'),
  place('Pounds or kilograms', 'settings.html#weight-unit', 'weight unit lb lbs kg miles kilometers km distance units', 'Settings'),
  place('Light or dark mode', 'settings.html#mode-options', 'theme night day brightness appearance', 'Settings'),
  place('Accent color', 'settings.html#theme-options', 'colour theme gold blue green rose', 'Settings'),
  place('Text size', 'settings.html#text-options', 'font bigger larger letters read zoom', 'Settings'),
  place('App sounds', 'settings.html#sound-theme', 'mute volume noise', 'Settings'),
  place('Private mode', 'settings.html#private-mode', 'blur hide privacy', 'Settings'),
  place('App lock PIN', 'settings.html#app-lock', 'passcode lock security', 'Settings'),
  place('Reduce motion', 'settings.html#reduce-motion', 'animations movement effects', 'Settings'),
  place('Bible translation', 'settings.html#bible-version', 'kjv niv esv nlt web version', 'Settings'),
  place('Grace mode', 'settings.html#grace-mode', 'hide streak counts pressure', 'Settings'),
  place('Reminders and notifications', 'settings.html#notifications', 'reminder alerts notify daily time push', 'Settings'),
  place('Go easy on a joint', 'settings.html#avoid-joints', 'injury knee shoulder back wrist pain', 'Settings'),
  place('Focus and break length', 'settings.html#focus-minutes', 'timer minutes pomodoro', 'Settings'),
  place('Meridian settings', 'settings.html#meridian-mentor', 'ai memory remembers personal reply style chat coach', 'Settings'),
  place('Install as an app', 'settings.html#install-row', 'home screen download', 'Settings'),
  place('Back up or export your data', 'settings.html#export', 'backup save download file copy', 'Settings'),
  place('Restore a backup', 'settings.html#import-file', 'import load file', 'Settings'),
  place('Delete all data', 'settings.html#clear', 'erase reset start over wipe', 'Settings'),
  place('Account: password, sign in, sign out', 'settings.html#account', 'log in log out email sync login logout delete my account remove close cancel', 'Settings'),
  place('Family controls', 'settings.html#family-controls', 'parents kids turn off ai social pin', 'Settings')
];
