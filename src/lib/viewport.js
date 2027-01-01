// After typing, an iPhone can leave the app as if the keyboard were still open: the
// page stays pushed up, or the screen height stays too small, and the menu floats
// far above the bottom. This starts with the app, notices when typing ends, and
// puts everything back.
const TEXT_FIELD = 'input:not([type="checkbox"]), textarea, select';
const SCROLLERS = '.swipe-viewport, .app-page, .sheet-body';
const SETTLE_MS = [60, 350, 700]; // The keyboard takes about a third of a second to close.
const SMALLEST_KEYBOARD = 120;

export function trackViewport() {
  const root = document.documentElement;
  const app = document.getElementById('root');
  const view = window.visualViewport;
  const isPhoneLayout = window.matchMedia('(max-width: 768px)');
  const isIphoneApp = /iPhone/.test(navigator.userAgent)
    && (navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches);

  const ruler = document.createElement('div');
  ruler.style.cssText = 'position:fixed;top:0;left:0;width:0;height:100dvh;visibility:hidden;pointer-events:none';
  document.body.append(ruler);

  let full = { width: 0, screen: 0, visible: 0 }; // The largest sizes seen without a keyboard.
  let repairsLeft = 0;
  let timers = [];
  let typingCheck = 0;

  const isTyping = () => Boolean(document.activeElement?.matches(TEXT_FIELD));
  const isZoomed = () => Math.abs((view?.scale ?? 1) - 1) > 0.01;
  const visibleHeight = () => view?.height ?? window.innerHeight;

  const measure = () => {
    const width = window.innerWidth;
    const last = width === full.width ? full : { screen: 0, visible: 0 };
    full = {
      width,
      screen: Math.max(last.screen, ruler.offsetHeight),
      visible: Math.max(last.visible, visibleHeight()),
    };
  };

  // Sheets use these to stay above the keyboard.
  const placeSheets = () => {
    const isResting = isIphoneApp && !isTyping() && !isZoomed();
    root.style.setProperty('--visual-viewport-height', `${Math.round(isResting ? full.visible : visibleHeight())}px`);
    root.style.setProperty('--visual-viewport-offset-top', `${Math.round(isResting ? 0 : view?.offsetTop ?? 0)}px`);
  };

  const isStuck = () => ruler.offsetHeight < full.screen - 4
    || visibleHeight() < full.visible - 4
    || (view?.offsetTop ?? 0) > 1;

  // Hiding and showing the app in one go, before anything is drawn, makes iOS
  // measure the screen again. That forgets every scroll position, so keep those.
  const remeasure = () => {
    const positions = [...app.querySelectorAll(SCROLLERS)].map((element) => [element, element.scrollLeft, element.scrollTop]);
    app.style.display = 'none';
    void app.offsetHeight;
    app.style.display = '';
    for (const [element, left, top] of positions) element.scrollTo({ left, top, behavior: 'instant' });
  };

  const settle = (canRepair) => {
    if (isTyping() || isZoomed()) return;
    measure();
    if (isPhoneLayout.matches && (window.scrollY || view?.offsetTop)) window.scrollTo(0, 0);
    if (isIphoneApp && canRepair) {
      if (isStuck() && repairsLeft > 0) {
        repairsLeft -= 1;
        remeasure();
      }
      // Still missing a whole keyboard: the space is there, iOS just reports it wrong.
      // A smaller gap can be real, and filling it would push the menu off the screen.
      if (ruler.offsetHeight < full.screen - SMALLEST_KEYBOARD) root.style.setProperty('--app-height', `${full.screen}px`);
      else root.style.removeProperty('--app-height');
    }
    placeSheets();
  };

  const settleSoon = () => {
    timers.forEach(clearTimeout);
    timers = SETTLE_MS.map((delay, index) => window.setTimeout(settle, delay, index > 0));
  };

  // A sheet that closes takes its text field along, and Safari then reports no
  // "blur". So look, but only while someone is typing.
  const onFocusIn = () => {
    if (!isTyping()) return;
    placeSheets();
    repairsLeft = 2;
    clearInterval(typingCheck);
    typingCheck = window.setInterval(() => {
      if (isTyping()) return;
      clearInterval(typingCheck);
      settleSoon();
    }, 150);
  };

  const onResize = () => {
    placeSheets();
    if (!isTyping()) settleSoon();
  };

  measure();
  placeSheets();
  document.addEventListener('focusin', onFocusIn);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    repairsLeft = 2;
    settleSoon();
  });
  window.addEventListener('resize', onResize);
  view?.addEventListener('resize', onResize);
  view?.addEventListener('scroll', placeSheets);
}
