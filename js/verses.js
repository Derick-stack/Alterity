// Verses by topic for Meridian, in the King James Version (public domain). Each was copied from a KJV text by a
// script that checked it letter by letter against a second copy, so add new ones the same way, not from memory.
export const VERSES = [
  ['Philippians 4:6–7', 'Be careful for nothing; but in every thing by prayer and supplication with thanksgiving let your requests be made known unto God. And the peace of God, which passeth all understanding, shall keep your hearts and minds through Christ Jesus.'],
  ['1 Peter 5:7', 'Casting all your care upon him; for he careth for you.'],
  ['Joshua 1:9', 'Have not I commanded thee? Be strong and of a good courage; be not afraid, neither be thou dismayed: for the LORD thy God is with thee whithersoever thou goest.'],
  ['Isaiah 41:10', 'Fear thou not; for I am with thee: be not dismayed; for I am thy God: I will strengthen thee; yea, I will help thee; yea, I will uphold thee with the right hand of my righteousness.'],
  ['Philippians 4:13', 'I can do all things through Christ which strengtheneth me.'],
  ['Isaiah 40:31', 'But they that wait upon the LORD shall renew their strength; they shall mount up with wings as eagles; they shall run, and not be weary; and they shall walk, and not faint.'],
  ['Psalm 34:18', 'The LORD is nigh unto them that are of a broken heart; and saveth such as be of a contrite spirit.'],
  ['Matthew 5:4', 'Blessed are they that mourn: for they shall be comforted.'],
  ['Deuteronomy 31:6', 'Be strong and of a good courage, fear not, nor be afraid of them: for the LORD thy God, he it is that doth go with thee; he will not fail thee, nor forsake thee.'],
  ['Matthew 28:20', 'Teaching them to observe all things whatsoever I have commanded you: and, lo, I am with you alway, even unto the end of the world. Amen.'],
  ['James 1:19', 'Wherefore, my beloved brethren, let every man be swift to hear, slow to speak, slow to wrath:'],
  ['Proverbs 15:1', 'A soft answer turneth away wrath: but grievous words stir up anger.'],
  ['Romans 12:12', 'Rejoicing in hope; patient in tribulation; continuing instant in prayer;'],
  ['Psalm 27:14', 'Wait on the LORD: be of good courage, and he shall strengthen thine heart: wait, I say, on the LORD.'],
  ['James 1:5', 'If any of you lack wisdom, let him ask of God, that giveth to all men liberally, and upbraideth not; and it shall be given him.'],
  ['Proverbs 3:5–6', 'Trust in the LORD with all thine heart; and lean not unto thine own understanding. In all thy ways acknowledge him, and he shall direct thy paths.'],
  ['Jeremiah 29:11', 'For I know the thoughts that I think toward you, saith the LORD, thoughts of peace, and not of evil, to give you an expected end.'],
  ['Romans 15:13', 'Now the God of hope fill you with all joy and peace in believing, that ye may abound in hope, through the power of the Holy Ghost.'],
  ['1 John 1:9', 'If we confess our sins, he is faithful and just to forgive us our sins, and to cleanse us from all unrighteousness.'],
  ['Ephesians 4:32', 'And be ye kind one to another, tenderhearted, forgiving one another, even as God for Christ\'s sake hath forgiven you.'],
  ['1 John 4:19', 'We love him, because he first loved us.'],
  ['John 3:16', 'For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life.'],
  ['Proverbs 17:17', 'A friend loveth at all times, and a brother is born for adversity.'],
  ['Proverbs 27:17', 'Iron sharpeneth iron; so a man sharpeneth the countenance of his friend.'],
  ['1 Thessalonians 5:18', 'In every thing give thanks: for this is the will of God in Christ Jesus concerning you.'],
  ['Psalm 107:1', 'O give thanks unto the LORD, for he is good: for his mercy endureth for ever.'],
  ['1 Corinthians 10:13', 'There hath no temptation taken you but such as is common to man: but God is faithful, who will not suffer you to be tempted above that ye are able; but will with the temptation also make a way to escape, that ye may be able to bear it.'],
  ['James 4:7', 'Submit yourselves therefore to God. Resist the devil, and he will flee from you.'],
  ['Matthew 11:28', 'Come unto me, all ye that labour and are heavy laden, and I will give you rest.'],
  ['Psalm 4:8', 'I will both lay me down in peace, and sleep: for thou, LORD, only makest me dwell in safety.'],
  ['Colossians 3:23', 'And whatsoever ye do, do it heartily, as to the Lord, and not unto men;'],
  ['Galatians 6:9', 'And let us not be weary in well doing: for in due season we shall reap, if we faint not.'],
  ['Psalm 139:14', 'I will praise thee; for I am fearfully and wonderfully made: marvellous are thy works; and that my soul knoweth right well.'],
  ['Ephesians 2:10', 'For we are his workmanship, created in Christ Jesus unto good works, which God hath before ordained that we should walk in them.'],
  ['John 14:27', 'Peace I leave with you, my peace I give unto you: not as the world giveth, give I unto you. Let not your heart be troubled, neither let it be afraid.'],
  ['Isaiah 26:3', 'Thou wilt keep him in perfect peace, whose mind is stayed on thee: because he trusteth in thee.'],
  ['Psalm 118:24', 'This is the day which the LORD hath made; we will rejoice and be glad in it.'],
  ['Philippians 4:4', 'Rejoice in the Lord alway: and again I say, Rejoice.'],
  ['Psalm 133:1', 'Behold, how good and how pleasant it is for brethren to dwell together in unity!'],
  ['Colossians 3:20', 'Children, obey your parents in all things: for this is well pleasing unto the Lord.'],
  ['Hebrews 13:5', 'Let your conversation be without covetousness; and be content with such things as ye have: for he hath said, I will never leave thee, nor forsake thee.'],
  ['Matthew 6:33', 'But seek ye first the kingdom of God, and his righteousness; and all these things shall be added unto you.'],
  ['Hebrews 11:1', 'Now faith is the substance of things hoped for, the evidence of things not seen.'],
  ['Mark 9:23', 'Jesus said unto him, If thou canst believe, all things are possible to him that believeth.'],
  ['Psalm 147:3', 'He healeth the broken in heart, and bindeth up their wounds.'],
  ['Jeremiah 17:14', 'Heal me, O LORD, and I shall be healed; save me, and I shall be saved: for thou art my praise.']
];
// The words people use for a topic, and which verses above are about it.
const TOPICS = [
  [/\b(?:anxi\w*|worr\w*|stress\w*|nervous|overwhelm\w*|panic\w*)\b/i, [0,1]],
  [/\b(?:fear\w*|afraid|scared|brave\w*|courage\w*|bold\w*)\b/i, [2,3]],
  [/\b(?:strength\w*|strong\w*|weak\w*|gym|work ?outs?)\b/i, [4,5]],
  [/\b(?:sad(?:ness)?|grie\w*|loss|losing|cry(?:ing)?|cried|heartbr\w*|broken|depress\w*|hurt\w*|death|died|funeral)\b/i, [6,7]],
  [/\b(?:lonel\w*|alone|left out)\b/i, [8,9]],
  [/\b(?:ang(?:er|ry)\w*|mad|temper|argu\w*|fight\w*)\b/i, [10,11]],
  [/\b(?:patien\w*|wait\w*)\b/i, [12,13]],
  [/\b(?:wis(?:e|dom)\w*|school|tests?|exams?|quiz\w*|stud\w*|decisions?|guid\w*|direction|choices?|college)\b/i, [14,15]],
  [/\b(?:hope\w*|future|purpose|plans?)\b/i, [16,17]],
  [/\b(?:forgiv\w*|guilt\w*|asham\w*|shame|sins?|mistakes?|sorry)\b/i, [18,19]],
  [/\b(?:lov\w*)\b/i, [20,21]],
  [/\b(?:friend\w*)\b/i, [22,23]],
  [/\b(?:thank\w*|grat\w*|bless\w*)\b/i, [24,25]],
  [/\b(?:tempt\w*|addict\w*|lust\w*|bad habits?)\b/i, [26,27]],
  [/\b(?:rest(?:ing)?|tired|sleep\w*|wear(?:y|iness)|exhaust\w*|burn\w* ?out)\b/i, [28,29]],
  [/\b(?:work\w*|disciplin\w*|laz\w*|motivat\w*|diligen\w*|quit\w*|giv\w* up|persever\w*|failur\w*|fail\w*)\b/i, [30,31]],
  [/\b(?:confiden\w*|worth\w*|identity|insecur\w*|beaut\w*|self[- ]\w+|looks)\b/i, [32,33]],
  [/\b(?:peace\w*|calm\w*)\b/i, [34,35]],
  [/\b(?:joy\w*|happ(?:y|iness)|glad\w*|celebrat\w*|birthdays?)\b/i, [36,37]],
  [/\b(?:famil\w*|parents?|mom|mother|dad|father|brothers?|sisters?|siblings?)\b/i, [38,39]],
  [/\b(?:money|greed\w*|rich(?:es)?|poor|content\w*|enough)\b/i, [40,41]],
  [/\b(?:faith\w*|doubt\w*|believ\w*|trust\w*)\b/i, [42,43]],
  [/\b(?:heal\w*|sick\w*|ill(?:ness)?|injur\w*)\b/i, [44,45]]
];
const shown = new Map(); // asking again about the same thing gives the other verse
/** [reference, text] for "a verse about being scared", or null when no topic fits. */
export function verseFor(text) {
  const topic = TOPICS.find(([words]) => words.test(text));
  if (!topic) return null;
  const turn = shown.get(topic) || 0;
  shown.set(topic, turn + 1);
  return VERSES[topic[1][turn % topic[1].length]];
}
