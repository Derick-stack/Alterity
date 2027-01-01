// The ways to start a chat with Meridian, shown as chips. Their own small file, so Today can show them
// before Meridian itself (about a megabyte with everything it knows) has arrived.
export const STARTERS = [
  { label: '📅 Add an event', fill: 'Add to my calendar: ' },
  { label: '⏰ Remind me', fill: 'Remind me to ' },
  { label: '🎯 Add a goal', fill: 'Add to my goals: ' },
  { label: 'Plan my day', send: 'Plan my day' },
  { label: 'Today’s workout', send: 'What’s my workout today?' },
  { label: 'Quiz me', send: 'Quiz me', tutor: true },
  { label: 'How am I doing?', send: 'How am I doing?' },
  { label: 'What can you do?', send: 'help' }
];
