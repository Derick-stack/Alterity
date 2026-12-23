// Starts the app. A page the browser pre-rendered in the background (see motion.js) waits until it is
// actually shown, so it reads the latest saved data and never writes over what the visible page changed.

const start = () => import('./boot.js');
if (document.prerendering) document.addEventListener('prerenderingchange', start, { once: true });
else void start();
